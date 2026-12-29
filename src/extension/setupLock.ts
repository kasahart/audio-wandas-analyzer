import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';

/** Longer than a setup may take (creating the environment, then two installs); a lock older than this was left behind. */
const LEFT_BEHIND_MS = 60 * 60 * 1000;

type LockState = { state: 'free' | 'held' } | { state: 'left'; id: string };

function readLock(lock: string): string | undefined {
    try {
        return fs.readFileSync(lock, 'utf8');
    } catch {
        return undefined;
    }
}

/**
 * What tells one lock file from another at the same place: its text, and when it was written. The text alone does not do:
 * a window that ended just as it made its file left an empty one, and so looks one that is being made right now.
 */
const idOf = (text: string, mtimeMs: number): string => `${mtimeMs}\n${text}`;

/** Whether the file at `lock` is still the one with this id. */
function isStill(lock: string, id: string): boolean {
    try {
        return idOf(fs.readFileSync(lock, 'utf8'), fs.statSync(lock).mtimeMs) === id;
    } catch {
        return false;
    }
}

/** Whether `lock` is there and its process still works on it: it runs, or (on another computer of a shared home) wrote it not long ago. */
function stateOf(lock: string, now: number): LockState {
    let text: string, written: number;
    try {
        text = fs.readFileSync(lock, 'utf8');
        written = fs.statSync(lock).mtimeMs;
    } catch {
        return { state: 'free' };
    }
    const left: LockState = { state: 'left', id: idOf(text, written) };
    if (now - written > LEFT_BEHIND_MS) { return left; }
    const [host, pid] = text.split('\n');
    if (host !== os.hostname()) { return { state: 'held' }; }
    try {
        process.kill(Number(pid), 0);
        return { state: 'held' };
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM' ? { state: 'held' } : left;
    }
}

/** For a file that nobody waits for: on Windows a scanner may have it open. */
function removeIfPossible(file: string): void {
    try {
        fs.rmSync(file, { force: true });
    } catch { /* It stays, and blocks nobody for good. */ }
}

/** Writes `file` unless it is there. If the text cannot be written (a full disk), the empty file goes again. */
function create(file: string, text: string): boolean {
    let opened: number;
    try {
        opened = fs.openSync(file, 'wx');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') { throw error; }
        return false;
    }
    let written = false;
    try {
        fs.writeFileSync(opened, text);
        written = true;
    } finally {
        fs.closeSync(opened);
        if (!written) { removeIfPossible(file); }
    }
    return true;
}

/**
 * The file that stands for the right to remove `file`, which a window that ended left with this id. Its name comes from
 * both: a window that ended may have left its text in the lock and in a claim, and with one claim for two files a window
 * that is late for one of them would remove the claim another holds on the other.
 */
const claimOn = (lock: string, file: string, id: string): string => `${lock}.${createHash('sha256').update(`${file}\0${id}`).digest('hex').slice(0, 16)}`;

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
    // The work is done by now, so a lock that another program has open for a moment is no failure: it is tried again.
    const giveBack = (wait = 200): void => {
        if (readLock(lock) === mine) { removeIfPossible(lock); }
        const text = readLock(lock);
        // One that is there and cannot be read now may still be this window's.
        const stays = text === mine || (text === undefined && fs.existsSync(lock));
        // It keeps every window waiting, so this one tries for as long as it is open, ever more seldom.
        if (stays) { setTimeout(() => { giveBack(Math.min(wait * 2, 10_000)); }, wait).unref(); }
    };
    if (create(lock, mine)) { return giveBack; }
    const left = stateOf(lock, now);
    if (left.state !== 'left') { return undefined; }
    const claims: string[] = [];
    for (let claim = claimOn(lock, lock, left.id); ;) {
        claims.push(claim);
        if (create(claim, mine)) { break; }
        const claimed = stateOf(claim, now);
        if (claimed.state !== 'left') { return undefined; }
        claim = claimOn(lock, claim, claimed.id);
    }
    try {
        if (isStill(lock, left.id)) { fs.rmSync(lock, { force: true }); }
    } catch (error) {
        // The left lock stays (on Windows a scanner may have it open): so do the claims of the windows that ended.
        removeIfPossible(claims[claims.length - 1]);
        throw error;
    }
    try {
        return create(lock, mine) ? giveBack : undefined;
    } finally {
        // The lock they were for is gone, so one that stays does no harm; an error here would lose giveBack.
        claims.forEach(removeIfPossible);
    }
}

/** Whether a window works on what `lock` stands for, or is taking it over. */
function isBusy(lock: string, file = lock): boolean {
    const found = stateOf(file, Date.now());
    return found.state === 'left' ? isBusy(lock, claimOn(lock, file, found.id)) : found.state === 'held';
}

/** Resolves when nobody holds `lock` any more: given back, or left behind. */
export async function setupLockFree(lock: string): Promise<void> {
    // unref: a window that closes does not wait.
    while (isBusy(lock)) { await new Promise(resolve => setTimeout(resolve, 500).unref()); }
}
