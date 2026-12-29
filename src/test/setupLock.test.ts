import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { takeSetupLock } from '../extension/setupLock';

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

test('two windows that find the same lock left behind: one takes it over', (t) => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'awa-setup-lock-'));
    const { renameSync } = fs;
    t.after(() => { fs.renameSync = renameSync; rmSync(folder, { recursive: true, force: true }); });
    const lock = path.join(folder, 'python-env.lock');
    writeFileSync(lock, `${os.hostname()}\n${spawnSync(process.execPath, ['-e', '']).pid}`);

    // The other window takes it over between this one's look at the lock and its move.
    let other: (() => void) | undefined;
    fs.renameSync = (from, to) => {
        fs.renameSync = renameSync;
        other = takeSetupLock(lock);
        renameSync(from, to);
    };
    assert.equal(takeSetupLock(lock), undefined);
    assert.ok(other);
    assert.deepEqual(readdirSync(folder), ['python-env.lock'], 'the other window still holds it');
    other();
    assert.deepEqual(readdirSync(folder), []);
});
