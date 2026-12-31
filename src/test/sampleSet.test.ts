import assert from 'node:assert/strict';
import test from 'node:test';
import { channelsFromHeader } from '../shared/analysis/audioHeader';
import { conditionKey, conditionRows, makesConditions } from '../shared/dataset/conditions';
import { datasetRows, readDatasetCsv } from '../shared/dataset/datasetTable';
import { DESIGNS, MONITOR_FIRST_DAY, monitorWear, SAMPLE_RATE_HZ, SAMPLE_SET_IDS, START_SET, SAMPLE_SETS, sampleSet, TAKE_LEVELS_DB, type SampleFile } from '../shared/samples/sampleSet';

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

const built = new Map(SAMPLE_SETS.map(set => [set.id, set.files()]));
const all: Array<SampleFile & { set: string }> = [...built].flatMap(([id, files]) => files.map(file => ({ ...file, set: id })));
const wav = (id: string, path: string): Int16Array => pcm(built.get(id as never)!.find(sample => sample.path === path)!.bytes);

test('every sample is a mono 16-bit WAV the header reader accepts, loud enough to see and never clipped', () => {
    const audio = all.filter(sample => sample.path.endsWith('.wav'));
    assert.equal(audio.length, 2 + 12 + 9 + 1 + 2 + 80);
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
});

test('the sets are offered in order, the one to start with first; each browser set is small and starts with tracks it holds', () => {
    assert.deepEqual(SAMPLE_SETS.map(set => set.id), [...SAMPLE_SET_IDS]);
    assert.equal(SAMPLE_SETS[0].id, START_SET);
    assert.equal(START_SET, 'inspect', 'the set that leads through the app comes first (#1398)');
    for (const set of SAMPLE_SETS) {
        const files = built.get(set.id)!;
        assert.equal(new Set(files.map(file => file.path)).size, files.length, `${set.id}: no two files share a path`);
        for (const path of set.firstTracks) assert.ok(files.some(sample => sample.path === path), `${set.id}: ${path}`);
        if (!set.browser) continue;
        assert.ok(set.firstTracks.length > 0 && set.firstTracks.length <= 3, set.id);
        // Small enough to build on the page at once.
        assert.ok(files.reduce((sum, sample) => sum + sample.bytes.byteLength, 0) < 2 * 1024 ** 2, set.id);
    }
    // The least to take in: two recordings, nothing else.
    assert.deepEqual(built.get('start')!.map(file => file.path), ['fan-plain.wav', 'fan-whine.wav']);
    assert.equal(sampleSet('monitor').browser, false);
});

test('the inspection set\'s scores CSV reads as an attribute CSV with a score for every fan', () => {
    const files = built.get('inspect')!;
    const read = readDatasetCsv(files.find(sample => sample.path === 'scores.csv')!.bytes, 'scores.csv');
    assert.equal(read.audioColumn, 'filename');
    assert.ok(read.numeric.score);
    assert.deepEqual(read.rows.map(row => row.filename).sort(), files.filter(sample => sample.path.endsWith('.wav')).map(sample => sample.path).sort());
    for (const row of read.rows) assert.notEqual(row.score, '', String(row.filename));
});

test('the starting set\'s two fans are the inspection set\'s sound fan and its whining one', () => {
    assert.deepEqual(wav('start', 'fan-plain.wav'), wav('inspect', 'fan-01.wav'));
    assert.deepEqual(wav('start', 'fan-whine.wav'), wav('inspect', 'fan-04.wav'));
});

test('each faulty fan stands out of a sound one where its fault is, and the high scores are the faulty fans', () => {
    const sound = wav('inspect', 'fan-01.wav');
    // A whine at 2.8 kHz, ticks ringing at 3.5 kHz, a rub around 3 kHz, an imbalance at the turning rate (about 24 Hz).
    const louder = (path: string, low: number, high: number): number => bandLevel(wav('inspect', path), low, high) - bandLevel(sound, low, high);
    assert.ok(louder('fan-04.wav', 2780, 2820) > 10, 'whine');
    assert.ok(louder('fan-09.wav', 3400, 3600) > 10, 'ticks');
    assert.ok(louder('fan-11.wav', 2500, 3500) > 6, 'rub');
    assert.ok(louder('fan-07.wav', 20, 30) > 10, 'imbalance');
    // A sound fan differs from another sound one by little there.
    assert.ok(Math.abs(louder('fan-02.wav', 2780, 2820)) < 6);
    const csv = readDatasetCsv(built.get('inspect')!.find(sample => sample.path === 'scores.csv')!.bytes, 'scores.csv');
    const highest = [...csv.rows].sort((a, b) => Number(b.score) - Number(a.score)).slice(0, 4).map(row => row.filename).sort();
    assert.deepEqual(highest, ['fan-04.wav', 'fan-07.wav', 'fan-09.wav', 'fan-11.wav']);
});

test('the designs are three groups of three takes by the beginning of their names, as the set opens on (#1460)', () => {
    const rows = datasetRows(built.get('designs')!.map(file => `/s/${file.path}`), '/s', new Map());
    const { groups } = sampleSet('designs').opening!;
    assert.ok(makesConditions(rows, 'prefix'));
    assert.deepEqual([groups!.base, ...groups!.compared], ['design-A', 'design-B', 'design-C']);
    for (const name of [groups!.base, ...groups!.compared]) assert.equal(conditionRows(conditionKey('prefix', name), rows).length, TAKE_LEVELS_DB.length, name);
});

/** The averaged level (dB) of `samples` in the third of an octave around `centreHz`: Hann windows of 1024 points, end to end. */
function averagedLevel(samples: Int16Array, centreHz: number): number {
    const size = 1024, first = Math.ceil(centreHz / 2 ** (1 / 6) * size / SAMPLE_RATE_HZ), last = Math.floor(centreHz * 2 ** (1 / 6) * size / SAMPLE_RATE_HZ);
    let power = 0;
    for (let bin = first; bin <= last; bin++) {
        for (let start = 0; start + size <= samples.length; start += size) {
            let re = 0, im = 0;
            for (let n = 0; n < size; n++) {
                const angle = 2 * Math.PI * bin * n / size, value = samples[start + n] * (1 - Math.cos(2 * Math.PI * n / size));
                re += value * Math.cos(angle); im += value * Math.sin(angle);
            }
            power += re * re + im * im;
        }
    }
    return 10 * Math.log10(power);
}

test('B and C differ from A by what they were made with, their 95 % interval off 0 there and over 0 elsewhere (#1460)', () => {
    const takes = (design: string, hz: number): number[] => TAKE_LEVELS_DB.map((_, take) => averagedLevel(wav('designs', `design-${design}_${take + 1}.wav`), hz));
    const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = (values: number[]): number => values.reduce((sum, value) => sum + (value - mean(values)) ** 2, 0) / (values.length - 1);
    for (const hz of [250, 500, 1000, 2000, 6000]) {
        const base = takes('A', hz);
        assert.ok(Math.max(...base) - Math.min(...base) > 1, `the takes of one design differ too, at ${hz} Hz`);
        for (const design of ['B', 'C'] as const) {
            const { centreHz, gainDb } = DESIGNS[design]!, own = takes(design, hz), difference = mean(own) - mean(base);
            // (Student's t, 4 degrees of freedom: three takes a side.)
            const reach = 2.776 * Math.sqrt((variance(own) + variance(base)) / 3), said = `${design} at ${hz} Hz: ${difference.toFixed(2)} ± ${reach.toFixed(2)} dB`;
            if (hz === centreHz) assert.ok(Math.abs(difference - gainDb) < 0.7 && Math.abs(difference) > reach, `${said}, made with ${gainDb}`);
            // (An octave away the raised range still reaches a little; two octaves away nothing is left of it.)
            else if (Math.abs(Math.log2(hz / centreHz)) > 1.5) assert.ok(Math.abs(difference) < 0.5 && Math.abs(difference) < reach, `${said}, made the same`);
        }
    }
});

test('the shaker response rings at the structure\'s two resonances', () => {
    const response = wav('shaker', 'response.wav');
    const at = (hz: number): number => bandLevel(response, hz - 20, hz + 20);
    assert.ok(at(800) - at(1600) > 10);
    assert.ok(at(2600) - at(1600) > 10);
});

test('every visitor gets the same files', () => {
    for (const set of SAMPLE_SETS) assert.deepEqual(set.files().map(sample => sample.bytes), built.get(set.id)!.map(sample => sample.bytes), set.id);
});

test('the monitor records every working morning, with the weekends and the shutdown left out, and wears out before the bearing is replaced', () => {
    const vscodeSet = built.get('monitor')!;
    const monitor = vscodeSet.filter(sample => sample.path.startsWith('fan-A_'));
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
    const pcmOf = (day: string): Int16Array => pcm(vscodeSet.find(sample => sample.path === `fan-A_${day}_0900.wav`)!.bytes);
    assert.ok(bandLevel(pcmOf('20261023'), 2780, 2820) - bandLevel(pcmOf('20260901'), 2780, 2820) > 20);
    assert.ok(Math.abs(bandLevel(pcmOf('20261102'), 2780, 2820) - bandLevel(pcmOf('20260901'), 2780, 2820)) < 6);
});
