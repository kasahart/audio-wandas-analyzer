import * as fs from 'fs';
import * as os from 'os';

/** Longer than a setup may take (creating the environment, then two installs); a lock older than this was left behind. */
const LEFT_BEHIND_MS = 60 * 60 * 1000;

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
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            fs.writeFileSync(lock, `${os.hostname()}\n${process.pid}`, { flag: 'wx' });
            return () => { fs.rmSync(lock, { force: true }); };
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') { throw error; }
            if (isHeld(lock, now)) { return undefined; }
            fs.rmSync(lock, { force: true });
        }
    }
    return undefined;
}
