import { wavExportCommands, wavLoopName } from '../../../shared/utils/exportArtifact';
import type { ExportWavLoopMessage } from '../../../shared/utils/audioTarget';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import type { WavExportPlan } from '../../../shared/session/comparisonSessionController';
import { crc32, entryHead, joinedCrc32, zipEnd, type StoredEntry } from './zipStore';
import type { ExportPart } from './workerProtocol';

/** A file the user picked to write to (File System Access). `remove`: Chromium only. */
export interface PickedFile {
    readonly name: string;
    createWritable(): Promise<FileWriter>;
    getFile(): Promise<{ readonly size: number }>;
    remove?(): Promise<void>;
}
/** What is written stays apart from the file until `close`; `abort` drops it. */
export interface FileWriter {
    write(data: { type: 'write'; position: number; data: Uint8Array<ArrayBuffer> }): Promise<void>;
    truncate(size: number): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
}
type ShowSaveFilePicker = (options: { suggestedName: string; types: Array<{ accept: Record<string, string[]> }> }) => Promise<PickedFile>;

const savePicker = (window: Window): ShowSaveFilePicker | undefined =>
    'showSaveFilePicker' in window && typeof window.showSaveFilePicker === 'function' ? window.showSaveFilePicker as ShowSaveFilePicker : undefined;
/** Whether this browser writes to a file the user picks (Chrome and Edge on a computer do). */
export const writesToFiles = (window: Window): boolean => savePicker(window) !== undefined;

/**
 * Asks for the file to write to: `null` where the user picked none, `undefined` where this browser or page does not let
 * one be picked (then the export is a download, within its limit).
 */
export async function pickFile(window: Window, suggestedName: string): Promise<PickedFile | null | undefined> {
    const show = savePicker(window);
    if (!show) return undefined;
    const zip = suggestedName.endsWith('.zip');
    try {
        return await show.call(window, { suggestedName, types: [{ accept: zip ? { 'application/zip': ['.zip'] } : { 'audio/wav': ['.wav'] } }] });
    } catch (error) {
        return (error as { name?: unknown } | null)?.name === 'AbortError' ? null : undefined;
    }
}

/** A ZIP's sizes and places are 32-bit numbers, as a WAV's are. */
const MAX_ZIP_BYTES = 2 ** 32 - 1;
/** How much of a WAV's start is kept until its end: its header, written again once all the samples are. */
const HEAD_BYTES = 4096;

/** Regions written to one picked file as they are made: one region as its WAV, several as a ZIP of theirs. */
export interface WavFile {
    /** Writes one region's WAV, part after part. A part that fails leaves nothing of the region. */
    add(name: string, parts: AsyncIterable<ExportPart>): Promise<void>;
    /** Ends the file; false, and no file, when nothing was written. */
    complete(): Promise<boolean>;
    /** Gives the file up: nothing is left that looks finished. */
    abandon(): Promise<void>;
}

/** `tooLarge`: what is said of a ZIP past 4 GiB. */
export async function openWavFile(file: PickedFile, zipped: boolean, tooLarge: string): Promise<WavFile> {
    const writer = await file.createWritable();
    const entries: StoredEntry[] = [];
    /** Where the next region starts; what a failed one wrote after it is written over, or cut off at the end. */
    let end = 0, added = 0, closed = false;
    const put = (position: number, data: Uint8Array<ArrayBuffer>): Promise<void> => writer.write({ type: 'write', position, data });

    async function abandon(): Promise<void> {
        if (closed) return;
        closed = true;
        await writer.abort().catch(() => undefined);
        // Picking a new name makes an empty file at once. A file with something in it is not this export's.
        try { if ((await file.getFile()).size === 0) await file.remove?.(); } catch { /* Gone already, or this browser keeps it: it is empty. */ }
    }
    return {
        abandon,
        async add(name, parts) {
            const entry = { name: new TextEncoder().encode(name), crc: 0, size: 0, offset: end };
            const from = zipped ? end + entryHead(entry).length : 0;
            // The list at the ZIP's end, this region in it, has to fit too.
            const room = MAX_ZIP_BYTES - zipEnd([...entries, entry], 0).length;
            if (zipped) await put(end, entryHead(entry));
            const head = new Uint8Array(HEAD_BYTES);
            let rest = 0;
            for await (const { writes, bytes } of parts) {
                let taken = 0;
                for (const { position, length } of writes) {
                    const data = bytes.subarray(taken, taken += length);
                    if (zipped) {
                        if (from + position + length > room) throw new Error(tooLarge);
                        const inHead = data.subarray(0, Math.max(0, HEAD_BYTES - position));
                        if (inHead.length) head.set(inHead, position);
                        const after = data.subarray(inHead.length);
                        if (after.length) {
                            if (position + inHead.length !== Math.max(entry.size, HEAD_BYTES)) throw new Error('The samples of a WAV are written in order');
                            rest = crc32(after, rest);
                        }
                    }
                    entry.size = Math.max(entry.size, position + length);
                    await put(from + position, data);
                }
            }
            if (zipped) {
                entry.crc = joinedCrc32(crc32(head.subarray(0, Math.min(HEAD_BYTES, entry.size))), rest, Math.max(0, entry.size - HEAD_BYTES));
                await put(end, entryHead(entry));
                entries.push(entry);
            }
            end = from + entry.size; added++;
        },
        async complete() {
            if (!added) { await abandon(); return false; }
            let size = end;
            if (zipped) { const list = zipEnd(entries, end); await put(end, list); size += list.length; }
            await writer.truncate(size);
            await writer.close();
            closed = true;
            return true;
        },
    };
}

/** A recording a region of which is exported, and what the page knows of its length. */
export interface ExportedRecording { filePath: string; fileName: string; sampleRate: number; durationSeconds: number }
export interface WavFileExportDeps {
    window: Window;
    strings: Pick<UiStrings, 'browserExported' | 'browserExportWriting' | 'browserExportTooLarge'>;
    isCurrent(): boolean;
    isSelected(filePath: string): boolean;
    /** The next part of the export `owner` names; `region` with its first. */
    part(owner: string, region?: ReturnType<typeof wavExportCommands>[number]): Promise<ExportPart>;
    /** Python lets go of an export not asked to its end. */
    end(owner: string): void;
    /** Keeps the Worker that makes the parts, however long the disk takes between two, until the returned function is called. */
    hold(): () => void;
    announce(text: string): void;
}
let exportsAsked = 0;

/** As python-backend/services/analyzer.py sample_range: where the region's samples lie (the name offered says it; the file is written of what Python answers). */
function regionName({ fileName, sampleRate, durationSeconds }: ExportedRecording, { startNorm, endNorm }: { startNorm: number; endNorm: number }): Promise<string> {
    const count = Math.round(durationSeconds * sampleRate);
    const start = Math.max(0, Math.trunc(startNorm * count)), after = Math.min(count, Math.trunc(endNorm * count));
    return wavLoopName(fileName, { startSeconds: start / sampleRate, durationSeconds: (after - start) / sampleRate }, new Set());
}

/**
 * The export written to a file the user picks, a part at a time, so a region may be of any length: `null` where the
 * user picked none, `undefined` where no file can be picked here (pickFile).
 */
export async function wavFileExport(message: ExportWavLoopMessage, recordings: ExportedRecording[], deps: WavFileExportDeps): Promise<WavExportPlan | null | undefined> {
    const regions = wavExportCommands(message, recordings.map(recording => recording.filePath)), zipped = recordings.length > 1;
    // Asked for first: a browser shows its picker only right after the press.
    const picked = await pickFile(deps.window, zipped ? 'selected-regions.zip' : await regionName(recordings[0], regions[0]));
    if (!picked) return picked;
    const file = await openWavFile(picked, zipped, deps.strings.browserExportTooLarge);
    const release = deps.hold();
    const open = new Set<string>(), first = new Map<string, { owner: string; part: ExportPart }>();
    let said = -1;
    const say = (share: number): void => {
        const percent = Math.floor(share * 10) * 10;
        if (percent > said && percent < 100) { said = percent; deps.announce(fillTemplate(deps.strings.browserExportWriting, { name: picked.name, percent })); }
    };
    const letGo = (): void => { open.forEach(owner => deps.end(owner)); open.clear(); release(); };
    async function next(owner: string, region?: (typeof regions)[number]): Promise<ExportPart> {
        open.add(owner);
        const part = await deps.part(owner, region);
        if (part.ended) open.delete(owner);
        return part;
    }
    async function* parts(filePath: string, done: number): AsyncGenerator<ExportPart> {
        const begun = first.get(filePath);
        if (!begun) return;
        first.delete(filePath);
        for (let part = begun.part; ; part = await next(begun.owner)) {
            yield part;
            say((done + part.share) / recordings.length);
            if (part.ended) return;
            // Cleared, or the recording taken off, while it was written.
            if (!deps.isCurrent() || !deps.isSelected(filePath)) throw new Error('Export cancelled');
        }
    }
    say(0);
    return {
        sources: recordings,
        sink: {
            isCurrent: () => deps.isCurrent(),
            isSelected: source => deps.isSelected(source.filePath),
            async exportWavLoop(filePath, startNorm, endNorm) {
                const owner = `export-${++exportsAsked}`;
                const part = await next(owner, { cmd: 'export-wav-loop', filePath, startNorm, endNorm });
                first.set(filePath, { owner, part });
                return { sampleRate: part.sampleRate, startSeconds: part.startSeconds, durationSeconds: part.durationSeconds };
            },
            write: ({ filePath }, name) => file.add(name, parts(filePath, recordings.findIndex(recording => recording.filePath === filePath))),
        },
        async complete() {
            letGo();
            if (await file.complete()) deps.announce(deps.strings.browserExported);
        },
        async abandon() { letGo(); await file.abandon(); },
    };
}
