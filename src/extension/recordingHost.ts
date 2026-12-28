import * as path from 'path';
import type { AnalysisClient } from '../shared/analysis/analysisClient';
import { fillTemplate, type UiStrings } from '../shared/i18n/strings';
import type { RecordInputsResult, RecordStartResult } from '../shared/protocol/generated/backendProtocolSchema';
import type { RecordingRequestMessage, RecordingValues } from '../shared/protocol/recordingMessages';
import { clockText, maxFrames, recordingFileName } from '../shared/utils/recordingFile';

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
    /**
     * The machine the window is opened on when it is not this computer (`vscode.env.remoteName`: ssh-remote, wsl,
     * dev-container…). The extension and Python run there, so a take is recorded from that machine's microphone.
     */
    remote(): string | undefined;
    /** Says what the person must do outside VS Code (PortAudio on Ubuntu). */
    showWarning(message: string): void;
    /** The folder the panel lists, if it lists one. */
    folder(): string | undefined;
    /** Asks where to save `name` when no folder is open; undefined if the person cancelled. */
    saveAs(name: string): Promise<string | undefined>;
    /** Asks whether to drop a take of this length that is not saved: true to drop it, false to choose a place again. */
    dropUnsaved(time: string): Promise<boolean>;
    exists(filePath: string): Promise<boolean>;
    /** Says something to the person when the panel cannot (it is hidden). */
    notify(message: string): void;
    /** Adds the saved take to the panel like "＋ Add files", settling once it is listed and analysed. */
    addFile(filePath: string): Promise<void>;
}

/**
 * The one backend process serves every panel and records one take at a time: the panel recording holds it, and
 * another panel's Record is refused until that take is kept or dropped (never taking the microphone from it).
 */
export class RecordingClaim {
    private holder: object | undefined;
    /** `owner`: a panel's host for its own take, or one saving of left takes, which no take of any panel may interrupt. */
    take(owner: object): boolean {
        if (this.holder && this.holder !== owner) return false;
        this.holder = owner;
        return true;
    }
    release(owner: object): void {
        if (this.holder === owner) this.holder = undefined;
    }
}

/** Where a kept take went, and its gaps. */
function savedText(text: UiStrings, name: string, kept: RecordingValues['keep']): string {
    return (kept.cut ? fillTemplate(text.recordingCut, { reason: kept.cut }) : '')
        + fillTemplate(text.recordingSaved, { name, time: clockText(kept.seconds), path: kept.path ?? name })
        + (kept.gaps ? fillTemplate(text.recordingGaps, { count: kept.gaps }) : '');
}

export class RecordingHost {
    /** The open take (its id names it in every later step, its rate times it), from `open` until kept or dropped. */
    private take: { id: string; rate: number; channels: number; started: Date } | undefined;
    /** Set by `cancel` while `open` waits for the input: the take it opens is dropped as soon as it exists. */
    private dropOnOpen = false;
    private opening = false;
    /** The takes left by an ended window being saved, while they are. */
    private savingLeft: Promise<void> | undefined;

    constructor(private readonly deps: RecordingHostDeps, private readonly claim: RecordingClaim = new RecordingClaim()) {}

    async handle(message: RecordingRequestMessage): Promise<RecordingValues[RecordingRequestMessage['op']]> {
        const { backend } = this.deps;
        switch (message.op) {
            case 'budget': return this.budget();
            case 'inputs': return { inputs: (await backend.record('record-inputs', {})).inputs };
            case 'open': return this.open(message.inputId);
            case 'status': return backend.record('record-status', { takeId: this.current().id });
            case 'live': return backend.record('record-live', { takeId: this.current().id });
            case 'keep': return this.keep(message.name ?? '', message.maxFrames ?? 0);
            case 'discard': await this.cancel(); return {};
        }
    }

    /**
     * The panel's page goes away with the take running: VS Code discards a hidden webview's page, and opening another
     * folder or file replaces it. The bar, its clock and the limit go with the page, so the take is ended and kept as on
     * Stop (where the panel's folder is now), and the person is told where it went.
     */
    async endPage(why: 'hidden' | 'replaced'): Promise<void> {
        const take = this.take;
        if (!take) { if (this.opening) this.dropOnOpen = true; return; }
        const text = this.deps.strings();
        const said = why === 'hidden' ? text.recordingStoppedHidden : text.recordingStoppedReplaced;
        const name = recordingFileName(take.started);
        try {
            const kept = await this.keep(name, maxFrames(RECORDING_MAX_BYTES, take.channels));
            if (kept.seconds > 0) {
                this.deps.notify(said + savedText(text, name, kept));
            }
        } catch (error) {
            this.deps.notify(said + (error instanceof Error ? error.message : String(error)));
        }
    }

    /** Stops a take still open, or still opening (the panel closed): the input is released, nothing is kept. */
    async cancel(): Promise<void> {
        const take = this.take;
        this.take = undefined;
        if (!take) {
            // Still opening: `open` drops the take once the backend has it (and releases the claim then).
            if (this.opening) this.dropOnOpen = true;
            return;
        }
        this.claim.release(this);
        await this.deps.backend.record('record-cancel', { takeId: take.id });
    }

    private async open(inputId: string | undefined): Promise<RecordingValues['open']> {
        if (!this.claim.take(this)) throw new Error(this.deps.strings().recordingElsewhere);
        this.dropOnOpen = false;
        this.opening = true;
        let opened: RecordStartResult;
        try {
            opened = await this.deps.backend.record('record-start', inputId ? { inputId } : {});
        } catch (error) {
            this.claim.release(this);
            throw error;
        } finally {
            this.opening = false;
        }
        if (this.dropOnOpen) {
            this.dropOnOpen = false;
            this.claim.release(this);
            await this.deps.backend.record('record-cancel', { takeId: opened.takeId });
            throw new Error(this.deps.strings().recordingCancelled);
        }
        this.take = { id: opened.takeId, rate: opened.rate, channels: opened.channels, started: new Date() };
        return { rate: opened.rate, channels: opened.channels, inputId: opened.inputId };
    }

    private current(): { id: string; rate: number; channels: number; started: Date } {
        if (!this.take) throw new Error('no recording is running');
        return this.take;
    }

    private async budget(): Promise<RecordingValues['budget']> {
        // (Pressed again, after a cancel, while the takes left are still being saved: the new one begins after them.)
        await this.savingLeft;
        const { inputs, missing, left } = await this.deps.backend.record('record-inputs', {});
        if (left) await (this.savingLeft = this.saveLeft(left).finally(() => { this.savingLeft = undefined; }));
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
        const remote = this.deps.remote();
        if (!inputs.length) {
            return { maxBytes: RECORDING_MAX_BYTES, refused: remote ? fillTemplate(text.recordingRemoteNoDevice, { remote }) : text.recordingNoDevice };
        }
        // Remote-SSH, WSL, a container: the microphone is the connected machine's, not the one in front of the person.
        if (remote) this.deps.showWarning(fillTemplate(text.recordingRemoteInput, { remote }));
        return { maxBytes: RECORDING_MAX_BYTES };
    }

    private async keep(name: string, maxFrames: number): Promise<RecordingValues['keep']> {
        const take = this.current();
        this.take = undefined;
        try {
            return await this.save(take, name, maxFrames);
        } finally {
            this.claim.release(this);
        }
    }

    /** Takes whose Python process and window both ended before they were saved (VS Code crashed): saved before the next one begins. */
    private async saveLeft(left: NonNullable<RecordInputsResult['left']>): Promise<void> {
        // While it is saved it is the backend's one take: a Record, of this panel too, would drop it (the save dialog can
        // wait minutes). The claim is this saving's own, so its end never releases a take's.
        const saving = {};
        if (!this.claim.take(saving)) return;
        const text = this.deps.strings();
        try {
            for (const take of left) {
                const name = recordingFileName(new Date(take.startedMs));
                try {
                    const kept = await this.save({ id: take.takeId, rate: take.rate }, name, maxFrames(RECORDING_MAX_BYTES, take.channels));
                    if (kept.seconds > 0) this.deps.notify(text.recordingLeft + savedText(text, name, kept));
                } catch (error) {
                    this.deps.notify(text.recordingLeft + (error instanceof Error ? error.message : String(error)));
                }
            }
        } finally {
            this.claim.release(saving);
        }
    }

    /**
     * Python saves the take, also one its own process left when it ended (services/recorder.py stop). It is the only
     * copy: a place that cannot be written is told and another one asked for, until it is saved or the person drops it.
     */
    private async save(take: { id: string; rate: number }, name: string, maxFrames: number): Promise<RecordingValues['keep']> {
        const { backend } = this.deps;
        // The input stops at Stop: a save dialog may wait minutes, and nothing heard then belongs to the take.
        const stopped = await backend.record('record-stop', { takeId: take.id, maxFrames });
        if (!stopped.frames) {
            const dropped = backend.record('record-cancel', { takeId: take.id });
            // Sound came, and not one block of it could be written: that is no silent microphone. (The person reads
            // this reason also when dropping the empty take fails.)
            await (stopped.cut ? dropped.catch(() => undefined) : dropped);
            if (stopped.cut) throw new Error(fillTemplate(this.deps.strings().recordingNoRoom, { reason: stopped.cut }));
            return { seconds: 0 };
        }
        let target = await this.freeName(name);
        for (;;) {
            const chosen = target === undefined;
            target ??= await this.chosenPlace(name, stopped.frames / take.rate);
            if (target === undefined) {
                await backend.record('record-cancel', { takeId: take.id });
                throw new Error(this.deps.strings().recordingNotSaved);
            }
            // A file chosen in the save dialog may be one the person agreed there to replace; in the folder never.
            const { frames, overflows, cut, notWritten } = await backend.record('record-stop', {
                takeId: take.id, path: target, maxFrames, ...(chosen ? { overwrite: true } : {}),
            });
            if (notWritten === undefined) {
                await this.deps.addFile(target);
                return { seconds: frames / take.rate, path: target, ...(overflows ? { gaps: overflows } : {}), ...(cut ? { cut } : {}) };
            }
            this.deps.showWarning(fillTemplate(this.deps.strings().recordingNotWritten, { path: target, reason: notWritten }));
            target = undefined;
        }
    }

    /** A path in the opened folder under a name no file there has yet; undefined with no folder open. */
    private async freeName(name: string): Promise<string | undefined> {
        const folder = this.deps.folder();
        if (!folder) return undefined;
        const stem = name.replace(/\.wav$/u, '');
        for (let n = 1; n < 100; n++) {
            const candidate = path.join(folder, n === 1 ? name : `${stem}-${n}.wav`);
            if (!await this.deps.exists(candidate)) return candidate;
        }
        return undefined;
    }

    /** Where the person says in the save dialog; undefined once they agreed to drop the take instead. */
    private async chosenPlace(name: string, seconds: number): Promise<string | undefined> {
        for (;;) {
            const chosen = await this.deps.saveAs(name);
            if (chosen || await this.deps.dropUnsaved(clockText(seconds))) return chosen;
        }
    }
}
