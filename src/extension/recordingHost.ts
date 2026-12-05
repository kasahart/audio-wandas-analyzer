import * as path from 'path';
import type { AnalysisClient } from '../shared/analysis/analysisClient';
import { fillTemplate, type UiStrings } from '../shared/i18n/strings';
import type { RecordingRequestMessage, RecordingValues } from '../shared/protocol/recordingMessages';

/**
 * The VS Code version's side of recording: VS Code gives its webview no microphone, so the panel's recording
 * session (recordingSession.ts, through panelCapture.ts) asks here for each step, and this records through the
 * Python backend (python-backend/services/recorder.py). A kept take is saved into the opened folder (or where the
 * person says, when none is open) and added like a file from "＋ Add files".
 *
 * The bar, the clock, the limit and every rule of a take are the shared session's; this only opens, reports,
 * saves or drops.
 */

/** A WAV file's RIFF size field is 32 bits: a take stops before it would not fit. */
export const RECORDING_MAX_BYTES = 0xFFFF_FFFF;

export interface RecordingHostDeps {
    backend: Pick<AnalysisClient, 'record'>;
    strings(): UiStrings;
    /** The interpreter in use as shown to the person (`.venv`, `py -3`). */
    pythonLabel(): string;
    /** Offers to install sounddevice; resolves when the person answered (and any install finished). */
    offerInstall(message: string, install: string): Promise<void>;
    /** Says what the person must do outside VS Code (PortAudio on Ubuntu). */
    showWarning(message: string): void;
    /** The folder the panel lists, if it lists one. */
    folder(): string | undefined;
    /** Asks where to save `name` when no folder is open; undefined if the person cancelled. */
    saveAs(name: string): Promise<string | undefined>;
    exists(filePath: string): Promise<boolean>;
    /** Adds the saved take to the panel like "＋ Add files", settling once it is listed and analysed. */
    addFile(filePath: string): Promise<void>;
}

export class RecordingHost {
    /** The open take's sample rate, known from `open` until it is kept or dropped. */
    private rate: number | undefined;

    constructor(private readonly deps: RecordingHostDeps) {}

    async handle(message: RecordingRequestMessage): Promise<RecordingValues[RecordingRequestMessage['op']]> {
        const { backend } = this.deps;
        switch (message.op) {
            case 'budget': return this.budget();
            case 'inputs': return { inputs: (await backend.record('record-inputs', {})).inputs };
            case 'open': {
                const opened = await backend.record('record-start', message.inputId ? { inputId: message.inputId } : {});
                this.rate = opened.rate;
                return opened;
            }
            case 'status': return backend.record('record-status', {});
            case 'keep': return this.keep(message.name ?? '', message.maxFrames ?? 0);
            case 'discard': await this.cancel(); return {};
        }
    }

    /** Stops a take still open (the panel closed): the input is released, nothing is kept. */
    async cancel(): Promise<void> {
        if (this.rate === undefined) return;
        this.rate = undefined;
        await this.deps.backend.record('record-cancel', {});
    }

    private async budget(): Promise<RecordingValues['budget']> {
        const { inputs, missing } = await this.deps.backend.record('record-inputs', {});
        const text = this.deps.strings();
        if (missing === 'sounddevice') {
            const refused = fillTemplate(text.recordingNeedsSounddevice, { command: this.deps.pythonLabel() });
            void this.deps.offerInstall(refused, text.recordingInstall);
            return { maxBytes: RECORDING_MAX_BYTES, refused };
        }
        if (missing === 'portaudio') {
            this.deps.showWarning(text.recordingNeedsPortAudio);
            return { maxBytes: RECORDING_MAX_BYTES, refused: text.recordingNeedsPortAudio };
        }
        if (!inputs.length) return { maxBytes: RECORDING_MAX_BYTES, refused: text.recordingNoDevice };
        return { maxBytes: RECORDING_MAX_BYTES };
    }

    private async keep(name: string, maxFrames: number): Promise<RecordingValues['keep']> {
        const rate = this.rate;
        if (rate === undefined) throw new Error('no recording is running');
        const target = await this.target(name);
        if (!target) {
            await this.cancel();
            throw new Error(this.deps.strings().recordingNotSaved);
        }
        this.rate = undefined;
        // A file chosen in the save dialog may be one the person agreed there to replace; in the folder never.
        const { frames } = await this.deps.backend.record('record-stop', {
            path: target.path, maxFrames, ...(target.chosen ? { overwrite: true } : {}),
        });
        if (!frames) return { seconds: 0 };
        await this.deps.addFile(target.path);
        return { seconds: frames / rate, path: target.path };
    }

    /**
     * Where the take goes: the opened folder, under a name no file there has yet; else where the person says
     * (`chosen`: the save dialog has already asked them about replacing a file there).
     */
    private async target(name: string): Promise<{ path: string; chosen: boolean } | undefined> {
        const folder = this.deps.folder();
        if (folder) {
            const stem = name.replace(/\.wav$/u, '');
            for (let n = 1; n < 100; n++) {
                const candidate = path.join(folder, n === 1 ? name : `${stem}-${n}.wav`);
                if (!await this.deps.exists(candidate)) return { path: candidate, chosen: false };
            }
        }
        const chosen = await this.deps.saveAs(name);
        return chosen ? { path: chosen, chosen: true } : undefined;
    }
}
