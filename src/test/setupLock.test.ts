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
    const original = { writeFileSync: fs.writeFileSync, openSync: fs.openSync, renameSync: fs.renameSync, rmSync: fs.rmSync };
    t.after(() => { Object.assign(fs, original); rmSync(folder, { recursive: true, force: true }); });
    const lock = path.join(folder, 'python-env.lock');
    writeFileSync(lock, `${os.hostname()}\n${spawnSync(process.execPath, ['-e', '']).pid}`);
    return { folder, lock };
}

test('several windows that find the same lock left behind: one takes it over, and its lock is never away', (t) => {
    const { folder, lock } = leftLock(t);
    const { openSync: open, renameSync: move } = fs;
    let other: (() => void) | undefined, third: (() => void) | undefined;
    // The other window takes it over between this one's look at the lock and its first step to take it over.
    const takeFirst = (): void => {
        Object.assign(fs, { openSync: open, renameSync: move });
        other = takeSetupLock(lock);
    };
    fs.openSync = (...args) => {
        if (args[0] !== lock) { takeFirst(); }
        return open(...args);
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

/** Makes a window end in the middle of taking `lock` over; the file it leaves beside the lock is returned. */
function endWhileTakingOver(folder: string, lock: string): string {
    const { rmSync: remove } = fs;
    fs.rmSync = () => { throw new Error('ended'); };
    assert.throws(() => takeSetupLock(lock), /ended/u);
    fs.rmSync = remove;
    const claim = readdirSync(folder).find(name => name !== path.basename(lock));
    assert.ok(claim);
    return path.join(folder, claim);
}

test('while one window takes a left lock over, others wait; if it ends in the middle, the next takes over from it', async (t) => {
    const { folder, lock } = leftLock(t);
    const left = fs.readFileSync(lock);
    const claim = endWhileTakingOver(folder, lock);
    assert.equal(takeSetupLock(lock), undefined, 'the process of the claim still runs');
    let free = false;
    const waiting = setupLockFree(lock).then(() => { free = true; });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(free, false);

    writeFileSync(claim, `${left.toString()}\nended too`);
    const release = takeSetupLock(lock);
    assert.ok(release);
    assert.deepEqual(readdirSync(folder), ['python-env.lock']);
    release();
    // setupLockFree lets the process end while it waits, so the test keeps it running.
    const running = setInterval(() => undefined, 100);
    await waiting;
    clearInterval(running);
});

test('two windows that find the same takeover left in the middle: one takes the lock', (t) => {
    const { folder, lock } = leftLock(t);
    const left = fs.readFileSync(lock);
    writeFileSync(endWhileTakingOver(folder, lock), `${left.toString()}\nended too`);
    const files = readdirSync(folder).map(name => path.join(folder, name));
    const { openSync: open } = fs;
    let other: (() => void) | undefined;
    // The other window does all of it between this one's look at the left takeover and its own claim.
    fs.openSync = (...args) => {
        if (!files.includes(String(args[0]))) {
            fs.openSync = open;
            other = takeSetupLock(lock);
        }
        return open(...args);
    };
    assert.equal(takeSetupLock(lock), undefined);
    assert.ok(other);
    assert.deepEqual(readdirSync(folder), ['python-env.lock'], 'the other window still holds it');
    other();
    assert.deepEqual(readdirSync(folder), []);
});

test('empty files that a full disk left behind do not keep the lock for good', async (t) => {
    const { folder, lock } = leftLock(t);
    writeFileSync(lock, '');
    const later = Date.now() + 2 * 60 * 60 * 1000, longAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(lock, longAgo, longAgo);
    const claim = endWhileTakingOver(folder, lock);
    writeFileSync(claim, '');
    utimesSync(claim, longAgo, longAgo);
    await setupLockFree(lock);
    const release = takeSetupLock(lock, later);
    assert.ok(release);
    release();
    assert.deepEqual(readdirSync(folder), []);
});

test('an empty lock left behind is not mistaken for the lock that another window is just making', (t) => {
    const { folder, lock } = leftLock(t);
    const { openSync: open } = fs;
    writeFileSync(lock, '');
    const longAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(lock, longAgo, longAgo);
    let making = -1;
    // Between this window's look at the empty lock and its claim, the lock is taken over, given back and made anew.
    fs.openSync = (...args) => {
        if (args[0] !== lock) {
            fs.openSync = open;
            fs.rmSync(lock);
            making = open(lock, 'wx');
        }
        return open(...args);
    };
    assert.equal(takeSetupLock(lock), undefined);
    fs.writeFileSync(making, 'the other window');
    fs.closeSync(making);
    assert.equal(fs.readFileSync(lock, 'utf8'), 'the other window');
    assert.deepEqual(readdirSync(folder), ['python-env.lock']);
});

test('a lock that cannot be written or removed right now leaves nothing that blocks the next try', (t) => {
    const { folder, lock } = leftLock(t);
    const { rmSync: remove, writeFileSync: write } = fs;
    fs.rmSync = (...args) => {
        if (args[0] === lock) { throw new Error('open in a scanner'); }
        remove(...args);
    };
    assert.throws(() => takeSetupLock(lock), /open in a scanner/u);
    fs.rmSync = remove;
    assert.deepEqual(readdirSync(folder), ['python-env.lock']);

    fs.rmSync = (...args) => {
        if (args[0] !== lock) { throw new Error('open in a scanner'); }
        remove(...args);
    };
    const release = takeSetupLock(lock);
    fs.rmSync = remove;
    assert.ok(release, 'a claim that cannot be removed does not cost the lock');
    release();
    assert.equal(existsSync(lock), false);
    for (const claim of readdirSync(folder)) { fs.rmSync(path.join(folder, claim)); }

    fs.writeFileSync = () => { throw new Error('disk full'); };
    assert.throws(() => takeSetupLock(lock), /disk full/u);
    fs.writeFileSync = write;
    assert.deepEqual(readdirSync(folder), []);
});

test('a lock given back while another program has the file open is no failure, and goes a moment later', async (t) => {
    const { folder, lock } = leftLock(t);
    const { rmSync: remove, readFileSync: read } = fs;
    const refuse = (): never => { throw new Error('open in a scanner'); };
    // The other program may refuse the removal only, or reading too.
    for (const refused of [{ rmSync: refuse }, { rmSync: refuse, readFileSync: refuse }]) {
        const release = takeSetupLock(lock);
        assert.ok(release);
        Object.assign(fs, refused);
        release();
        Object.assign(fs, { rmSync: remove, readFileSync: read });
        assert.deepEqual(readdirSync(folder), ['python-env.lock']);
        // The next try is unref'd, so the test keeps the process running.
        for (let waited = 0; existsSync(lock) && waited < 5000; waited += 50) { await new Promise(resolve => setTimeout(resolve, 50)); }
        assert.deepEqual(readdirSync(folder), []);
    }
});
