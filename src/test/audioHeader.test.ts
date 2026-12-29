import assert from 'node:assert/strict';
import test from 'node:test';
import { channelsFromHeader } from '../shared/analysis/audioHeader';
import { runEntryProbe, type EntryProbePublication, type EntryScanPorts } from '../shared/analysis/entryScan';

const ascii = (text: string): number[] => [...text].map(char => char.charCodeAt(0));
const le32 = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff];
const le16 = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff];

function wav(channels: number, before: number[][] = []): Uint8Array {
    const chunks = before.flat();
    const fmt = [...ascii('fmt '), ...le32(16), ...le16(1), ...le16(channels), ...le32(48000), ...le32(48000 * 2 * channels), ...le16(2 * channels), ...le16(16)];
    return new Uint8Array([...ascii('RIFF'), ...le32(0), ...ascii('WAVE'), ...chunks, ...fmt, ...ascii('data'), ...le32(0)]);
}

test('a WAV header says its channels, a chunk before fmt (odd-sized, padded) skipped', () => {
    assert.deepEqual(channelsFromHeader(wav(2), 'a.wav'), { channels: 2, durationS: 0, sampleRate: 48000 });
    const list = [...ascii('LIST'), ...le32(3), 1, 2, 3, 0];
    assert.deepEqual(channelsFromHeader(wav(8, [list]), 'a.wav'), { channels: 8, durationS: 0, sampleRate: 48000 });
    // The length: the data chunk's size over the byte rate (10 minutes of 48 kHz 16-bit stereo).
    const long = wav(2);
    new DataView(long.buffer).setUint32(long.length - 4, 600 * 48000 * 2 * 2, true);
    assert.deepEqual(channelsFromHeader(long, 'long.wav', long.length + 600 * 48000 * 2 * 2), { channels: 2, durationS: 600, sampleRate: 48000 });
    assert.ok('error' in channelsFromHeader(wav(0), 'a.wav'));
    assert.ok('error' in channelsFromHeader(new Uint8Array(ascii('not a wav file')), 'b.wav'));
    assert.ok('error' in channelsFromHeader(new Uint8Array(), 'empty.wav'));
});

test('a WAV whose chunks before fmt reach past the bytes read is unknown, not broken', () => {
    const big = [...ascii('LIST'), ...le32(70 * 1024), ...new Array<number>(70 * 1024).fill(0)];
    assert.deepEqual(channelsFromHeader(wav(2, [big]).subarray(0, 64 * 1024), 'a.wav'), { unknown: true });
    // The whole file read and still no fmt chunk: broken.
    assert.ok('error' in channelsFromHeader(wav(2, [big]).subarray(0, 1000), 'a.wav'));
});

test('FLAC, Ogg and MP3 headers; a format without one here is unknown', () => {
    const flac = new Uint8Array(42);
    flac.set(ascii('fLaC'));
    flac[4] = 0x80; // the last metadata block, STREAMINFO
    flac[20] = (3 << 1); // 4 channels
    assert.deepEqual(channelsFromHeader(flac, 'a.flac'), { channels: 4 });
    // 48 kHz and 28,800,000 samples: 10 minutes.
    flac[18] = 0x0b; flac[19] = 0xb8; flac[20] = (0x0 << 4) | (3 << 1);
    const samples = 600 * 48000;
    flac[21] = Math.floor(samples / 2 ** 32) & 0x0f; flac[22] = (samples >>> 24) & 0xff; flac[23] = (samples >>> 16) & 0xff; flac[24] = (samples >>> 8) & 0xff; flac[25] = samples & 0xff;
    assert.deepEqual(channelsFromHeader(flac, 'a.flac'), { channels: 4, durationS: 600, sampleRate: 48000 });
    // An ID3 tag before the marker is stepped over (#1386); one longer than the bytes read leaves the file to the decoder.
    const tagged = (size: number, after: Uint8Array = flac): Uint8Array => new Uint8Array([...ascii('ID3'), 4, 0, 0, 0, size >> 14, (size >> 7) & 0x7f, size & 0x7f, ...new Array<number>(size).fill(0), ...after]);
    const FIX = 'Fix: tagEnd in src/shared/analysis/audioHeader.ts';
    assert.deepEqual(channelsFromHeader(tagged(300), 'a.flac'), { channels: 4, durationS: 600, sampleRate: 48000 }, FIX);
    assert.deepEqual(channelsFromHeader(tagged(300, tagged(20)), 'a.flac'), { channels: 4, durationS: 600, sampleRate: 48000 }, `two tags. ${FIX}`);
    for (const size of [64 * 1024 - 30, 70 * 1024]) { assert.deepEqual(channelsFromHeader(tagged(size).subarray(0, 64 * 1024), 'a.flac'), { unknown: true }, FIX); }
    assert.ok('error' in channelsFromHeader(tagged(300).subarray(0, 310), 'a.flac'), 'a whole file that ends with its tag');
    const ogg = new Uint8Array(60);
    ogg.set(ascii('OggS'));
    ogg[26] = 1;
    ogg.set([1, ...ascii('vorbis'), 0, 0, 0, 0, 2], 28);
    assert.deepEqual(channelsFromHeader(ogg, 'a.ogg'), { channels: 2 });
    const mono = new Uint8Array([...ascii('ID3'), 4, 0, 0, 0, 0, 0, 2, 9, 9, 0xff, 0xfb, 0x90, 0xc4]);
    assert.deepEqual(channelsFromHeader(mono, 'a.mp3'), { channels: 1 });
    assert.deepEqual(channelsFromHeader(new Uint8Array(64), 'a.m4a'), { unknown: true });
});

test('the probe reads only each header, says each file, then is done; a file it cannot read is an error', async () => {
    const reads: Array<[string, number]> = [];
    const ports = {
        readHead: async (filePath: string, length: number) => {
            reads.push([filePath, length]);
            if (filePath === '/gone.wav') throw new Error('gone');
            return { bytes: wav(2), size: wav(2).length };
        },
    } as unknown as EntryScanPorts;
    const published: EntryProbePublication[] = [];
    await runEntryProbe(ports, { type: 'entry-probe', requestId: 'p1', filePaths: ['/a.wav', '/gone.wav'] }, message => { published.push(message); }, () => true);
    assert.deepEqual(reads.map(([path]) => path), ['/a.wav', '/gone.wav']);
    assert.ok(reads.every(([, length]) => length === 64 * 1024));
    assert.deepEqual(published.map(item => item.type === 'entry-probe-result' ? [item.filePath, item.channels ?? item.error] : [item.type]),
        [['/a.wav', 2], ['/gone.wav', 'gone'], ['entry-probe-done']]);
    // Cancelled: nothing more is said.
    published.length = 0;
    await runEntryProbe(ports, { type: 'entry-probe', requestId: 'p2', filePaths: ['/a.wav'] }, message => { published.push(message); }, () => false);
    assert.deepEqual(published, []);
});

test('a WAV that ends before the length its header says has the length that is there, and says the other', () => {
    const rule = 'Rule: a file that ends early is not told as whole (#1240). Fix: wavLength in src/shared/analysis/audioHeader.ts.';
    const second = 48000 * 2 * 2;
    /** A stereo header whose data chunk says `size` bytes, of a file with `left` bytes after it (its first ones `next`). */
    const of = (size: number, left: number, next: number[] = [1, 0, 2, 0, 3, 0, 4, 0]) => {
        const head = new Uint8Array([...wav(2), ...next.slice(0, left)]);
        new DataView(head.buffer).setUint32(wav(2).length - 4, size, true);
        return channelsFromHeader(head, 'a.wav', wav(2).length + left);
    };
    const whole = { channels: 2, sampleRate: 48000 };
    assert.deepEqual(of(2 * second, 2 * second), { ...whole, durationS: 2 });
    assert.deepEqual(of(2 * second, second), { ...whole, durationS: 1, declaredS: 2 }, rule);
    assert.deepEqual(of(2 * second, second + 3), { ...whole, durationS: 1, declaredS: 2 }, 'whole frames alone');
    assert.deepEqual(of(2 * second, 0), { ...whole, durationS: 0, declaredS: 2 }, rule);
    for (const untold of [0x7fffffff, 0x7ffffffc, 0x7ffff000, 0xffffffff, 0xfffffffc]) assert.deepEqual(of(untold, 2 * second), { ...whole, durationS: 2 }, 'written to a pipe: the length was not known, and nothing is missing');
    assert.deepEqual(of(3 * 2 ** 30, second), { ...whole, durationS: 1, declaredS: 3 * 2 ** 30 / second }, `a real length over 2 GiB. ${rule}`);
    const unfinished = of(0, 2 * second);
    assert.ok('error' in unfinished && /0 s, and about 2\.00 s/.test(unfinished.error), rule);
    assert.deepEqual(of(0, 0), { ...whole, durationS: 0 });
    assert.deepEqual(of(0, 12, [...ascii('LIST'), ...le32(4)]), { ...whole, durationS: 0 }, 'empty, and another chunk after it');
});

test('an RF64 file says its length in its ds64 chunk', () => {
    for (const size of [6 * 2 ** 30, 3 * 2 ** 30]) {
        const ds64 = [...ascii('ds64'), ...le32(28), ...le32(0), ...le32(0), ...le32(size % 2 ** 32), ...le32(Math.floor(size / 2 ** 32)), ...new Array<number>(12).fill(0)];
        const head = wav(2, [ds64]);
        head.set(ascii('RF64'));
        new DataView(head.buffer).setUint32(head.length - 4, 0xffffffff, true);
        assert.deepEqual(channelsFromHeader(head, 'long.wav', head.length + size), { channels: 2, sampleRate: 48000, durationS: size / 192000 });
        assert.deepEqual(channelsFromHeader(head, 'long.wav', head.length + 192000), { channels: 2, sampleRate: 48000, durationS: 1, declaredS: size / 192000 });
    }
});
