import { promises as fs } from 'fs';
import * as path from 'path';
import { SAMPLE_SET_IDS, type SampleFile } from '../shared/samples/sampleSet';

/** The folder the samples are written into, inside the folder the user picked. */
export const SAMPLE_FOLDER_NAME = 'audio-analyzer-samples';

/** The file system calls the writer makes, so a test can see them. */
export interface SampleFolderFs {
    mkdir(target: string, options: { recursive: true }): Promise<unknown>;
    readFile(target: string): Promise<Uint8Array>;
    writeFile(target: string, bytes: Uint8Array): Promise<void>;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.byteLength === b.byteLength && a.every((value, at) => value === b[at]);

/**
 * Writes the samples into `<parent>/audio-analyzer-samples` and returns that folder. Asked again, it writes into the
 * same folder: a sample already there with the same bytes is left untouched (its calibration and the trend's summary
 * stay valid), a missing or changed one is written again, and any other file there is left as it is. Picking that
 * sample folder itself, or one set's folder in it (likely when it is the open workspace), reuses it instead of
 * nesting a second copy inside it.
 */
export async function writeSampleFolder(parent: string, files: readonly SampleFile[], io: SampleFolderFs = fs): Promise<{ folder: string; written: number }> {
    const folder = path.basename(parent) === SAMPLE_FOLDER_NAME ? parent
        // A set's own folder (`audio-analyzer-samples/<set>`, the one opened last) is inside the samples folder too.
        : path.basename(path.dirname(parent)) === SAMPLE_FOLDER_NAME && (SAMPLE_SET_IDS as readonly string[]).includes(path.basename(parent)) ? path.dirname(parent)
        : path.join(parent, SAMPLE_FOLDER_NAME);
    let written = 0;
    for (const file of files) {
        const target = path.join(folder, ...file.path.split('/'));
        const kept = await io.readFile(target).catch(() => undefined);
        if (kept && sameBytes(kept, file.bytes)) continue;
        await io.mkdir(path.dirname(target), { recursive: true });
        await io.writeFile(target, file.bytes);
        written++;
    }
    return { folder, written };
}
