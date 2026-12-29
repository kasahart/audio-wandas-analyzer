import assert from 'node:assert/strict';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import { dropSoundFolder, newSoundFile, PanelSounds, soundFolder } from '../extension/soundFiles';

const gone = async (filePath: string): Promise<void> => {
    for (let n = 0; n < 200 && existsSync(filePath); n++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(existsSync(filePath), false, `${filePath} is removed`);
};

test('a panel\'s sound stays until the page lets it go, and none outlives a failure, the page or the extension', async () => {
    const sounds = new PanelSounds();
    const make = (requestId: string): Promise<string> => sounds.make(requestId, async (wavPath) => { writeFileSync(wavPath, 'WAV'); return wavPath; });

    const first = await make('one'), second = await make('two'), third = await make('three');
    assert.equal(path.dirname(first), soundFolder());
    if (process.platform !== 'win32') assert.equal(statSync(soundFolder()).mode & 0o777, 0o700, 'only this user may open it');
    sounds.drop('one');
    sounds.drop('never made');
    await gone(first);
    assert.ok(existsSync(second) && existsSync(third));

    let left = '';
    await assert.rejects(sounds.make('four', async (wavPath) => { left = wavPath; writeFileSync(wavPath, 'half'); throw new Error('disk full'); }), /disk full/u);
    await gone(left);

    sounds.clear();
    await gone(second);
    await gone(third);
    writeFileSync(newSoundFile(), 'WAV');
    dropSoundFolder();
    assert.equal(existsSync(soundFolder()), false);
});
