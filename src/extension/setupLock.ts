import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';

/** Longer than a setup may take (creating the environment, then two installs); a lock older than this was left behind. */
const LEFT_BEHIND_MS = 60 * 60 * 1000;

function readLock(lock: string): string | undefined {
    try {
        return fs.readFileSync(lock, 'utf8');
    } catch {
        return undefined;
    }
}

/** Whether the process that wrote `lock` still works on it: it runs, or (on another computer of a shared home) wrote it not long ago. */
function isHeld(lock: string, now: number): boolean {
    let text: string, age: number;
    try {
        text = fs.readFileSync(lock, 'utf8');
        age = now - fs.statSync(lock).mtimeMs;
    } catch {
        return false;
    }
    if (age > LEFT_BEHIND_MS) { return false; }
    const [host, pid] = text.split('\n');
    if (host !== os.hostname()) { return true; }
    try {
        process.kill(Number(pid), 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

/**
 * Takes the lock file `lock`, so that one window at a time works on what it stands for; the function returned gives it
 * back. Undefined while another window (or this one) holds it. A lock whose window closed is taken over.
 */
export function takeSetupLock(lock: string, now = Date.now()): (() => void) | undefined {
    const id = randomUUID(), mine = `${os.hostname()}\n${process.pid}\n${id}`;
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            fs.writeFileSync(lock, mine, { flag: 'wx' });
            return () => { if (readLock(lock) === mine) { fs.rmSync(lock, { force: true }); } };
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') { throw error; }
            if (isHeld(lock, now)) { return undefined; }
            // Two windows may find the same lock left behind: only one can move it away, and what it moved is looked
            // at again, since by then it may be the lock the other window has just written.
            const aside = `${lock}.${id}`;
            try {
                fs.renameSync(lock, aside);
            } catch (moved) {
                if ((moved as NodeJS.ErrnoException).code === 'ENOENT') { continue; }
                throw moved;
            }
            if (isHeld(aside, now)) {
                fs.renameSync(aside, lock);
                return undefined;
            }
            fs.rmSync(aside, { force: true });
        }
    }
    return undefined;
}

/** Resolves when nobody holds `lock` any more: given back, or left behind. */
export async function setupLockFree(lock: string): Promise<void> {
    // unref: a window that closes does not wait.
    while (isHeld(lock, Date.now())) { await new Promise(resolve => setTimeout(resolve, 500).unref()); }
}
