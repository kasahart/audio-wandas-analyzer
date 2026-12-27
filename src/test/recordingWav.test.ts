import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { clockText, maxFrames, recordingFileName, WAV_HEADER_BYTES } from '../shared/utils/recordingFile';
import { blockPeakDbfs, floatWavBytes } from '../webview/runtime/recording/recordingWav';

test('a recording becomes a 32-bit float WAV with its channels interleaved, the samples unchanged', () => {
    const left = Float32Array.from([0.5, -0.25, 1e-7]);
    const right = Float32Array.from([-1, 0, 0.125]);
    const bytes = floatWavBytes([left, right], 48000);
    const view = new DataView(bytes.buffer);
    const ascii = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
    assert.equal(ascii(0) + ascii(8) + ascii(12) + ascii(36), 'RIFFWAVEfmt data');
    assert.equal(view.getUint32(4, true), bytes.length - 8, 'RIFF size');
    assert.equal(view.getUint16(20, true), 3, 'WAVE_FORMAT_IEEE_FLOAT');
    assert.equal(view.getUint16(22, true), 2);
    assert.equal(view.getUint32(24, true), 48000);
    assert.equal(view.getUint32(28, true), 48000 * 2 * 4, 'byte rate');
    assert.equal(view.getUint16(32, true), 8, 'block align');
    assert.equal(view.getUint16(34, true), 32);
    assert.equal(view.getUint32(40, true), 3 * 2 * 4);
    const samples = Array.from({ length: 6 }, (_, i) => view.getFloat32(WAV_HEADER_BYTES + i * 4, true));
    // Float32 values pass through exactly: nothing is rounded to 16 bits before wandas reads them.
    assert.deepEqual(samples, [left[0], right[0], left[1], right[1], left[2], right[2]]);
});

test('a recording with channels of different lengths or none is refused', () => {
    assert.throws(() => floatWavBytes([], 48000));
    assert.throws(() => floatWavBytes([new Float32Array(2), new Float32Array(3)], 48000));
});

test('the longest recording fits the browser version\'s file limit with its header', () => {
    const limit = 80 * 1024 * 1024;
    const frames = maxFrames(limit, 2);
    assert.ok(WAV_HEADER_BYTES + frames * 2 * 4 <= limit);
    assert.ok(WAV_HEADER_BYTES + (frames + 1) * 2 * 4 > limit);
    assert.equal(maxFrames(10, 1), 0);
});

test('names, clock and meter text', () => {
    assert.equal(recordingFileName(new Date(2026, 11, 5, 9, 4, 1)), 'rec-2026-12-05-090401.wav');
    assert.equal(clockText(0), '0:00');
    assert.equal(clockText(61.9), '1:01');
    assert.equal(clockText(-1), '0:00');
    assert.equal(blockPeakDbfs([Float32Array.from([0.5, -1])]), 0);
    assert.equal(Math.round(blockPeakDbfs([Float32Array.from([0.1])])), -20);
    assert.equal(blockPeakDbfs([new Float32Array(4)]), -Infinity);
});

test('the browser writer makes the same bytes as the VS Code version\'s Python writer (recording-wav-parity.json)', () => {
    const fixture = JSON.parse(readFileSync(path.resolve(process.cwd(), 'src/test/fixtures/recording-wav-parity.json'), 'utf8')) as {
        sampleRate: number; frames: number[][]; bytes: number; sha256: string;
    };
    const channels = [0, 1].map(c => Float32Array.from(fixture.frames.map(frame => frame[c])));
    const bytes = floatWavBytes(channels, fixture.sampleRate);
    assert.equal(bytes.length, fixture.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), fixture.sha256,
        'Rule: both versions record the same 32-bit float WAV (see docs/architecture.md). '
        + 'Fix: src/webview/runtime/recording/recordingWav.ts must write what python-backend/services/recording_wav.py writes');
});
