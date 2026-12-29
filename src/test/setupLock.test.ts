import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test, { type TestContext } from 'node:test';
import { setupLockFree, takeSetupLock } from '../extension/setupLock';

test('a setup lock is held by one at a time, given back, and taken over from a process that ended', (t) => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'awa-setup-lock-'));
    t.after(() => { rmSync(folder, { recursive: true, force: true }); });
    const lock = path.join(folder, 'python-env.lock');

    const release = takeSetupLock(lock);
    assert.ok(release);
    assert.equal(takeSetupLock(lock), undefined, 'this process holds it');
    const releaseLater = takeSetupLock(lock, Date.now() + 2 * 60 * 60 * 1000);
    assert.ok(releaseLater, 'older than any setup takes: left behind');
    release();
    assert.equal(existsSync(lock), true, 'the one that lost its lock does not give back another\'s');
    releaseLater();
    assert.equal(existsSync(lock), false);

    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    writeFileSync(lock, `${os.hostname()}\n${ended}`);
    assert.ok(takeSetupLock(lock), 'its window closed');

    writeFileSync(lock, 'another-computer\n1');
    assert.equal(takeSetupLock(lock), undefined, 'on another computer of a shared home nobody can ask for the process');
});

/** A folder with a lock whose process ended. */
function leftLock(t: TestContext): { folder: string; lock: string } {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'awa-setup-lock-'));
    const original = { writeFileSync: fs.writeFileSync, renameSync: fs.renameSync };
    t.after(() => { Object.assign(fs, original); rmSync(folder, { recursive: true, force: true }); });
    const lock = path.join(folder, 'python-env.lock');
    writeFileSync(lock, `${os.hostname()}\n${spawnSync(process.execPath, ['-e', '']).pid}`);
    return { folder, lock };
}

test('several windows that find the same lock left behind: one takes it over, and its lock is never away', (t) => {
    const { folder, lock } = leftLock(t);
    const { writeFileSync: write, renameSync: move } = fs;
    let other: (() => void) | undefined, third: (() => void) | undefined;
    // The other window takes it over between this one's look at the lock and its first step to take it over.
    const takeFirst = (): void => {
        Object.assign(fs, { writeFileSync: write, renameSync: move });
        other = takeSetupLock(lock);
    };
    fs.writeFileSync = (...args) => {
        if (args[0] !== lock) { takeFirst(); }
        write(...args);
    };
    // A third window comes whenever a file has been moved.
    fs.renameSync = (from, to) => {
        takeFirst();
        move(from, to);
        third = takeSetupLock(lock);
    };
    assert.equal(takeSetupLock(lock), undefined);
    assert.ok(other);
    assert.equal(third, undefined, 'the lock of the other window was away for a moment');
    assert.deepEqual(readdirSync(folder), ['python-env.lock'], 'the other window still holds it');
    other();
    assert.deepEqual(readdirSync(folder), []);
});

test('while one window takes a left lock over, others wait; a guard left behind does not stop them for good', async (t) => {
    const { folder, lock } = leftLock(t);
    const guard = `${lock}.takeover`;
    writeFileSync(guard, 'another-computer\n1');
    assert.equal(takeSetupLock(lock), undefined);
    let free = false;
    const waiting = setupLockFree(lock).then(() => { free = true; });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(free, false);

    const longAgo = new Date(Date.now() - 2 * 60 * 1000);
    utimesSync(guard, longAgo, longAgo);
    const release = takeSetupLock(lock);
    assert.ok(release);
    assert.deepEqual(readdirSync(folder), ['python-env.lock']);
    release();
    // setupLockFree lets the process end while it waits, so the test keeps it running.
    const running = setInterval(() => undefined, 100);
    await waiting;
    clearInterval(running);
});
