import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/**
 * Sounds Python makes for the panel are files, not text in its answer: a line of base64 longer than the longest string
 * Node holds (about 536 million characters, 17 minutes of 32-bit stereo at 48 kHz) could never be read (#1224).
 *
 * The folder is this extension host's own, under a name nobody can know before it is there, and only this user may
 * open it; the panels may load what it holds (ComparisonPanel's localResourceRoots).
 */
const FOLDER = path.join(os.tmpdir(), `wavegaze-sound-${randomUUID()}`);

export const soundFolder = (): string => FOLDER;

/** A path nothing is at yet, for Python to write a WAV to. */
export function newSoundFile(): string {
    if (!fs.existsSync(FOLDER)) fs.mkdirSync(FOLDER, { mode: 0o700 });
    return path.join(FOLDER, `${randomUUID()}.wav`);
}

/** (A file still open on Windows stays until the folder goes.) */
export function dropSoundFile(filePath: string): void {
    fs.rm(filePath, { force: true }, () => undefined);
}

export function dropSoundFolder(): void {
    try { fs.rmSync(FOLDER, { recursive: true, force: true }); } catch { /* still open: the system clears its temporary files */ }
}

/** The sounds made for one panel's page to play, by the request they answered: each stays until the page is done with it. */
export class PanelSounds {
    private readonly files = new Map<string, string>();

    async make<Made>(requestId: string, ask: (wavPath: string) => Promise<Made>): Promise<Made> {
        const wavPath = newSoundFile();
        try {
            const made = await ask(wavPath);
            this.drop(requestId);
            this.files.set(requestId, wavPath);
            return made;
        } catch (error) {
            dropSoundFile(wavPath);
            throw error;
        }
    }

    drop(requestId: string): void {
        const filePath = this.files.get(requestId);
        this.files.delete(requestId);
        if (filePath !== undefined) dropSoundFile(filePath);
    }

    /** The page that asked is gone. */
    clear(): void {
        for (const requestId of [...this.files.keys()]) this.drop(requestId);
    }
}
