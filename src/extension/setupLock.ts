import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';

/** Longer than a setup may take (creating the environment, then two installs); a lock older than this was left behind. */
const LEFT_BEHIND_MS = 60 * 60 * 1000;

/** Longer than taking over a left lock may take (a few file calls): a guard older than this was left behind too. */
const GUARD_LEFT_BEHIND_MS = 60 * 1000;

function readLock(lock: string): string | undefined {
    try {
        return fs.readFileSync(lock, 'utf8');
    } catch {
        return undefined;
    }
}

/** Whether `lock` is there and its process still works on it: it runs, or (on another computer of a shared home) wrote it not long ago. */
function stateOf(lock: string, now: number): 'free' | 'held' | 'left' {
    let text: string, age: number;
    try {
        text = fs.readFileSync(lock, 'utf8');
        age = now - fs.statSync(lock).mtimeMs;
    } catch {
        return 'free';
    }
    if (age > LEFT_BEHIND_MS) { return 'left'; }
    const [host, pid] = text.split('\n');
    if (host !== os.hostname()) { return 'held'; }
    try {
        process.kill(Number(pid), 0);
        return 'held';
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM' ? 'held' : 'left';
    }
}

/** Writes `file` unless it is there. */
function create(file: string, text: string): boolean {
    try {
        fs.writeFileSync(file, text, { flag: 'wx' });
        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') { throw error; }
        return false;
    }
}

const guardOf = (lock: string): string => `${lock}.takeover`;

/** Whether a window is taking over `lock` right now. */
function isGuarded(lock: string, now: number): boolean {
    try {
        return now - fs.statSync(guardOf(lock)).mtimeMs <= GUARD_LEFT_BEHIND_MS;
    } catch {
        return false;
    }
}

/**
 * Takes the lock file `lock`, so that one window at a time works on what it stands for; the function returned gives it
 * back. Undefined while another window (or this one) holds it. A lock whose window closed is taken over.
 *
 * Only the window that holds the guard file removes a left lock, and it looks at the lock again once it has the guard.
 * A held lock is never moved or removed, not even for a moment: a third window could take its place (PR 1332).
 */
export function takeSetupLock(lock: string, now = Date.now()): (() => void) | undefined {
    const mine = `${os.hostname()}\n${process.pid}\n${randomUUID()}`;
    const giveBack = (): void => { if (readLock(lock) === mine) { fs.rmSync(lock, { force: true }); } };
    if (create(lock, mine)) { return giveBack; }
    if (stateOf(lock, now) === 'held') { return undefined; }
    const guard = guardOf(lock);
    if (!create(guard, mine)) {
        if (isGuarded(lock, now)) { return undefined; }
        fs.rmSync(guard, { force: true });
        if (!create(guard, mine)) { return undefined; }
    }
    try {
        if (stateOf(lock, now) === 'left') { fs.rmSync(lock, { force: true }); }
        return create(lock, mine) ? giveBack : undefined;
    } finally {
        fs.rmSync(guard, { force: true });
    }
}

/** Resolves when nobody holds `lock` any more: given back, or left behind. */
export async function setupLockFree(lock: string): Promise<void> {
    // unref: a window that closes does not wait.
    while (isGuarded(lock, Date.now()) || stateOf(lock, Date.now()) === 'held') { await new Promise(resolve => setTimeout(resolve, 500).unref()); }
}
