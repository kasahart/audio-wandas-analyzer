import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SAMPLE_FOLDER_NAME, writeSampleFolder } from '../extension/sampleFolder';
import { sampleSet } from '../shared/samples/sampleSet';

const files = [
    { path: 'a.wav', bytes: new Uint8Array([1, 2, 3]) },
    { path: 'sub/b.wav', bytes: new Uint8Array([4, 5]) },
];

test('the samples are written into their own folder, sub-folders made; asked again, only a missing or changed one is written', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'awa-samples-'));
    try {
        const first = await writeSampleFolder(parent, files);
        assert.equal(first.folder, join(parent, SAMPLE_FOLDER_NAME));
        assert.equal(first.written, 2);
        assert.deepEqual([...readFileSync(join(first.folder, 'sub', 'b.wav'))], [4, 5]);
        // A file of the user's beside them is left alone; a sample changed or deleted is written again.
        writeFileSync(join(first.folder, 'notes.txt'), 'mine');
        writeFileSync(join(first.folder, 'a.wav'), new Uint8Array([9]));
        rmSync(join(first.folder, 'sub', 'b.wav'));
        const again = await writeSampleFolder(parent, files);
        assert.equal(again.written, 2);
        assert.deepEqual([...readFileSync(join(first.folder, 'a.wav'))], [1, 2, 3]);
        assert.equal(readFileSync(join(first.folder, 'notes.txt'), 'utf8'), 'mine');
        // Nothing changed: nothing is written (a calibration bound to a sample's content stays valid).
        assert.equal((await writeSampleFolder(parent, files)).written, 0);
        assert.deepEqual(readdirSync(first.folder).sort(), ['a.wav', 'notes.txt', 'sub']);
        // Picking the sample folder itself reuses it: no nested second copy.
        const inside = await writeSampleFolder(first.folder, files);
        assert.equal(inside.folder, first.folder);
        assert.equal(inside.written, 0);
        assert.deepEqual(readdirSync(first.folder).sort(), ['a.wav', 'notes.txt', 'sub']);
    } finally {
        rmSync(parent, { recursive: true, force: true });
    }
});

test('the monitor\'s set holds the calibrator and the months of one fan, which the browser does not offer', () => {
    const monitor = sampleSet('monitor');
    const paths = monitor.files().map(file => file.path);
    assert.ok(paths.includes('calibrator-1kHz-94dB.wav'));
    assert.ok(paths.filter(path => path.startsWith('fan-A_')).length > 50);
    assert.equal(monitor.browser, false);
});
