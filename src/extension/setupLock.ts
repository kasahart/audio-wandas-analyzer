import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';

/** Longer than a setup may take (creating the environment, then two installs); a lock older than this was left behind. */
const LEFT_BEHIND_MS = 60 * 60 * 1000;

type LockState = { state: 'free' | 'held' } | { state: 'left'; text: string };

function readLock(lock: string): string | undefined {
    try {
        return fs.readFileSync(lock, 'utf8');
    } catch {
        return undefined;
    }
}

/** Whether `lock` is there and its process still works on it: it runs, or (on another computer of a shared home) wrote it not long ago. */
function stateOf(lock: string, now: number): LockState {
    let text: string, age: number;
    try {
        text = fs.readFileSync(lock, 'utf8');
        age = now - fs.statSync(lock).mtimeMs;
    } catch {
        return { state: 'free' };
    }
    if (age > LEFT_BEHIND_MS) { return { state: 'left', text }; }
    const [host, pid] = text.split('\n');
    if (host !== os.hostname()) { return { state: 'held' }; }
    try {
        process.kill(Number(pid), 0);
        return { state: 'held' };
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM' ? { state: 'held' } : { state: 'left', text };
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

/** The file that stands for the right to remove what a window that ended left with this text (each writes a text of its own). */
const claimOn = (lock: string, text: string): string => `${lock}.${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;

/**
 * Takes the lock file `lock`, so that one window at a time works on what it stands for; the function returned gives it
 * back. Undefined while another window (or this one) holds it. A lock whose window closed is taken over.
 *
 * Several windows may find the same left lock. The one that writes the claim on it may remove it; if that window ends
 * too, its claim is claimed in turn. The claims go only after the lock they were for, and a claim that comes later finds
 * another lock and gives up. So a held lock is never moved or removed, not even for a moment, in which a third window
 * could take its place.
 */
export function takeSetupLock(lock: string, now = Date.now()): (() => void) | undefined {
    const mine = `${os.hostname()}\n${process.pid}\n${randomUUID()}`;
    const giveBack = (): void => { if (readLock(lock) === mine) { fs.rmSync(lock, { force: true }); } };
    if (create(lock, mine)) { return giveBack; }
    const left = stateOf(lock, now);
    if (left.state !== 'left') { return undefined; }
    const claims: string[] = [];
    for (let claim = claimOn(lock, left.text); ;) {
        claims.push(claim);
        if (create(claim, mine)) { break; }
        const claimed = stateOf(claim, now);
        if (claimed.state !== 'left') { return undefined; }
        claim = claimOn(lock, claimed.text);
    }
    if (readLock(lock) === left.text) { fs.rmSync(lock, { force: true }); }
    const taken = create(lock, mine);
    for (const claim of claims) { fs.rmSync(claim, { force: true }); }
    return taken ? giveBack : undefined;
}

/** Whether a window works on what `lock` stands for, or is taking it over. */
function isBusy(lock: string, file = lock): boolean {
    const found = stateOf(file, Date.now());
    return found.state === 'left' ? isBusy(lock, claimOn(lock, found.text)) : found.state === 'held';
}

/** Resolves when nobody holds `lock` any more: given back, or left behind. */
export async function setupLockFree(lock: string): Promise<void> {
    // unref: a window that closes does not wait.
    while (isBusy(lock)) { await new Promise(resolve => setTimeout(resolve, 500).unref()); }
}
