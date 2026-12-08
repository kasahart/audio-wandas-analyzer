import assert from 'node:assert/strict';
import test from 'node:test';
import { channelsFromHeader } from '../shared/analysis/audioHeader';
import { readDatasetCsv } from '../shared/dataset/datasetTable';
import { MONITOR_FIRST_DAY, monitorWear, SAMPLE_FIRST_TRACKS, SAMPLE_RATE_HZ, sampleSet } from '../shared/samples/sampleSet';

function pcm(bytes: Uint8Array): Int16Array {
    return new Int16Array(bytes.buffer.slice(bytes.byteOffset + 44, bytes.byteOffset + bytes.byteLength));
}

/** The level (dB re full scale) of `samples` in a band, by correlating with a tone at each bin of a plain DFT. */
function bandLevel(samples: Int16Array, lowHz: number, highHz: number): number {
    const step = Math.max(1 / 3, (highHz - lowHz) / 60);
    let power = 0;
    for (let hz = lowHz; hz <= highHz; hz += step) {
        let re = 0, im = 0;
        for (let n = 0; n < samples.length; n++) {
            const angle = 2 * Math.PI * hz * n / SAMPLE_RATE_HZ;
            re += samples[n] * Math.cos(angle); im += samples[n] * Math.sin(angle);
        }
        power += (re * re + im * im) / samples.length ** 2;
    }
    return 10 * Math.log10(power / 32767 ** 2);
}

const set = sampleSet();
const wav = (path: string): Int16Array => pcm(set.find(sample => sample.path === path)!.bytes);

test('every sample is a mono 16-bit WAV the header reader accepts, loud enough to see and never clipped', () => {
    const audio = set.filter(sample => sample.path.endsWith('.wav'));
    assert.equal(audio.length, 15);
    for (const sample of audio) {
        const view = new DataView(sample.bytes.buffer, sample.bytes.byteOffset);
        assert.equal(String.fromCharCode(...sample.bytes.slice(0, 4)), 'RIFF', sample.path);
        assert.equal(view.getUint32(24, true), SAMPLE_RATE_HZ);
        assert.equal(view.getUint16(34, true), 16);
        const header = channelsFromHeader(sample.bytes, sample.path);
        assert.ok('channels' in header && header.channels === 1, sample.path);
        const peak = pcm(sample.bytes).reduce((max, value) => Math.max(max, Math.abs(value)), 0);
        assert.ok(peak > 3000 && peak < 32000, `${sample.path}: peak ${peak}`);
    }
    // Small enough to build on the page at once: under 2 MB in all.
    assert.ok(set.reduce((sum, sample) => sum + sample.bytes.byteLength, 0) < 2 * 1024 ** 2);
});

for (const kind of ['browser', 'vscode'] as const) {
    test(`the ${kind} set's scores CSV reads as an attribute CSV with a row for every recording, a score for every fan`, () => {
        const files = kind === 'browser' ? set : sampleSet('vscode');
        const csv = files.find(sample => sample.path === 'fans/scores.csv')!;
        const read = readDatasetCsv(csv.bytes, 'scores.csv');
        assert.equal(read.audioColumn, 'filename');
        assert.ok(read.numeric.score);
        const wavs = files.filter(sample => sample.path.endsWith('.wav'));
        const fans = new Set(wavs.filter(sample => sample.path.startsWith('fans/')).map(sample => sample.path.split('/').pop()));
        assert.deepEqual(read.rows.map(row => row.filename).sort(), wavs.map(sample => sample.path.split('/').pop()).sort());
        for (const row of read.rows) assert.equal(row.score !== '', fans.has(String(row.filename)), String(row.filename));
        for (const path of SAMPLE_FIRST_TRACKS) assert.ok(files.some(sample => sample.path === path), path);
    });
}

test('each faulty fan stands out of a sound one where its fault is, and the high scores are the faulty fans', () => {
    const sound = wav('fans/fan-01.wav');
    // A whine at 2.8 kHz, ticks ringing at 3.5 kHz, a rub around 3 kHz, an imbalance at the turning rate (about 24 Hz).
    const louder = (path: string, low: number, high: number): number => bandLevel(wav(path), low, high) - bandLevel(sound, low, high);
    assert.ok(louder('fans/fan-04.wav', 2780, 2820) > 10, 'whine');
    assert.ok(louder('fans/fan-09.wav', 3400, 3600) > 10, 'ticks');
    assert.ok(louder('fans/fan-11.wav', 2500, 3500) > 6, 'rub');
    assert.ok(louder('fans/fan-07.wav', 20, 30) > 10, 'imbalance');
    // A sound fan differs from another sound one by little there.
    assert.ok(Math.abs(louder('fans/fan-02.wav', 2780, 2820)) < 6);
    const csv = readDatasetCsv(set.find(sample => sample.path === 'fans/scores.csv')!.bytes, 'scores.csv');
    const highest = [...csv.rows].sort((a, b) => Number(b.score) - Number(a.score)).slice(0, 4).map(row => row.filename).sort();
    assert.deepEqual(highest, ['fan-04.wav', 'fan-07.wav', 'fan-09.wav', 'fan-11.wav']);
});

test('the shaker response rings at the structure\'s two resonances', () => {
    const response = wav('shaker/response.wav');
    const at = (hz: number): number => bandLevel(response, hz - 20, hz + 20);
    assert.ok(at(800) - at(1600) > 10);
    assert.ok(at(2600) - at(1600) > 10);
});

test('every visitor gets the same files', () => {
    assert.deepEqual(sampleSet().map(sample => sample.bytes), set.map(sample => sample.bytes));
});

test('the monitor records every working morning, with the weekends and the shutdown left out, and wears out before the bearing is replaced', () => {
    const vscodeSet = sampleSet('vscode');
    const monitor = vscodeSet.filter(sample => sample.path.startsWith('monitor/'));
    const days = monitor.map(sample => /_(\d{8})_0900\.wav$/.exec(sample.path)?.[1]);
    assert.ok(days.every(Boolean), 'every name carries its date and 09:00');
    assert.equal(days[0], '20260803');
    assert.equal(days.at(-1), '20261127');
    for (const day of days) {
        const date = new Date(`${day!.slice(0, 4)}-${day!.slice(4, 6)}-${day!.slice(6)}T00:00:00Z`);
        assert.ok(date.getUTCDay() !== 0 && date.getUTCDay() !== 6, `${day} is a weekday`);
    }
    assert.ok(!days.some(day => day! >= '20260810' && day! <= '20260814'), 'the shutdown week has no recording');
    assert.ok(!days.includes('20261012'));
    assert.equal(monitor.length, 79);
    // Worn most just before the replacement, new again after it; the whine grows with the wear.
    assert.equal(monitorWear(MONITOR_FIRST_DAY), 0);
    assert.ok(monitorWear(Date.UTC(2026, 9, 23)) > 0.9);
    assert.equal(monitorWear(Date.UTC(2026, 9, 26)), 0);
    const pcmOf = (day: string): Int16Array => pcm(vscodeSet.find(sample => sample.path === `monitor/fan-A_${day}_0900.wav`)!.bytes);
    assert.ok(bandLevel(pcmOf('20261023'), 2780, 2820) - bandLevel(pcmOf('20260901'), 2780, 2820) > 20);
    assert.ok(Math.abs(bandLevel(pcmOf('20261102'), 2780, 2820) - bandLevel(pcmOf('20260901'), 2780, 2820)) < 6);
});
