import { AUDIO_HEAD_BYTES, channelsFromHeader } from './audioHeader';
import { isMetadataCandidate } from './entryMetadata';

/** The recordings among listed files, as the folder's table lists them: a CSV of values beside them is not one of them. */
export interface ListedRecordings {
    of(files: readonly string[]): Promise<string[]>;
    /** The folder was listed anew: each CSV is judged by its first rows as they are now. */
    relisted(): void;
}

export function createListedRecordings(readHead: (filePath: string, length: number) => Promise<Uint8Array>): ListedRecordings {
    /** Whether each CSV is a recording, by its first rows as they were when it was last asked after a listing. */
    let csvs = new Map<string, boolean>();
    /** One that cannot be read is no recording here; the folder's table says why. */
    async function isRecording(csv: string): Promise<boolean> {
        try {
            const probe = channelsFromHeader(await readHead(csv, AUDIO_HEAD_BYTES), csv);
            return !('table' in probe || 'error' in probe);
        } catch { return false; }
    }
    return {
        async of(files) {
            const judged = csvs;
            for (const filePath of files) {
                if (isMetadataCandidate(filePath) && !judged.has(filePath)) judged.set(filePath, await isRecording(filePath));
            }
            return files.filter(filePath => judged.get(filePath) ?? true);
        },
        // (A new one: a request still reading for the listing before it goes on with its own.)
        relisted: () => { csvs = new Map(); },
    };
}
