import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { calibratedCount, channelChoices, fileCalibratedCount, latestCalibrated, planBulkCalibration, compareRecordingTimes, recordingTime, recordingTimeText, type BulkSurvey } from '../shared/analysis/bulkCalibration';
import type { CalibrationProfile } from '../shared/analysis/analysisTypes';
import { getStrings } from '../shared/i18n/strings';
import type { CalibrationDialogs } from '../shared/calibration/calibrationDialogs';

// Calibrate all (#900): which recordings get one channel's calibration, the one save, and the undo.

const channel = (label: string, peak = 0.5) => ({ label, peak, factorMin: 1e-30, factorMax: 1e34 / peak });
const surveyed = (name: string, mtimeMs: number, labels = ['ch0', 'ch1'], contentId = `sha256:${name}`): BulkSurvey => ({
    filePath: path.resolve(`/tmp/bulk/${name}.wav`), contentId, channels: labels.map(label => channel(label)), version: `v-${name}`, time: { wallSeconds: mtimeMs },
});
const calibrated = (factor: number, contentId?: string, labels = ['ch0', 'ch1']): CalibrationProfile => ({
    schemaVersion: 1,
    channels: labels.map((label, channelIndex) => channelIndex === 0
        ? { channelIndex, expectedLabel: label, status: 'calibrated' as const, source: 'manual' as const, factor, unit: 'Pa', referenceValue: 2e-5, ...(contentId ? { sourceContentId: contentId } : {}) }
        : { channelIndex, expectedLabel: label, status: 'uncalibrated' as const, source: 'default' as const, factor: 1, unit: '', referenceValue: 1 }),
});
const VALUES = { factor: 40, unit: 'Pa', referenceValue: 2e-5 };

test('by default only recordings whose channel is not calibrated (or calibrated for other content) are written', () => {
    const a = surveyed('a', 1); const b = surveyed('b', 2); const c = surveyed('c', 3); const mono = surveyed('mono', 4, ['ch0']);
    const other = surveyed('other', 5, ['x', 'y']);
    const stored = new Map<string, CalibrationProfile>([
        [b.filePath, calibrated(10, 'sha256:b')],
        [c.filePath, calibrated(10, 'sha256:replaced')],
    ]);
    const plan = planBulkCalibration([a, b, c, mono, other, { filePath: '/tmp/bulk/bad.wav', error: 'unreadable' }], file => stored.get(file), { channelIndex: 0, label: 'ch0' }, VALUES, false);
    assert.deepEqual(plan.writes.map(write => path.basename(write.filePath)), ['a.wav', 'c.wav', 'mono.wav'],
        'Rule: Calibrate all writes the uncalibrated (and those calibrated for other content, #895) unless told to overwrite (#900). Fix: planBulkCalibration');
    assert.deepEqual(plan.keptCalibrated.map(file => path.basename(file)), ['b.wav']);
    assert.deepEqual(plan.withoutChannel.map(file => path.basename(file)), ['other.wav']);
    assert.equal(plan.unreadable.length, 1);
    assert.deepEqual(plan.span, { from: { wallSeconds: 1 }, to: { wallSeconds: 4 } });
    const written = plan.writes[0].next.channels;
    assert.equal(written[0].sourceContentId, 'sha256:a', 'Rule: each written channel names its file\'s content (#896). Fix: bulkProfile');
    assert.equal(written[1].status, 'uncalibrated', 'Rule: the other channels are left as they are. Fix: bulkProfile');

    const overwrite = planBulkCalibration([a, b], file => stored.get(file), { channelIndex: 0, label: 'ch0' }, VALUES, true);
    assert.deepEqual(overwrite.writes.map(write => [path.basename(write.filePath), write.overwrites]), [['a.wav', false], ['b.wav', true]]);
});

test('a factor outside the range the backend gives for the channel\'s peak is left out, not written', () => {
    const loud = { ...surveyed('loud', 1), channels: [{ label: 'ch0', peak: 1, factorMin: 1e-38, factorMax: 39 }] } as BulkSurvey;
    const plan = planBulkCalibration([loud, surveyed('ok', 2)], () => undefined, { channelIndex: 0, label: 'ch0' }, VALUES, false);
    assert.deepEqual(plan.outOfRange.map(file => path.basename(file)), ['loud.wav'],
        'Rule: Calibrate all holds each recording to the factor range of its peak (calibration_survey.py). Fix: planBulkCalibration');
    assert.equal(plan.writes.length, 1);
});

test('a channel the file itself calibrates (a .wdf) is left as it is, overwriting or not; one entered over it can be overwritten', () => {
    const wav = surveyed('a', 1);
    const wdf = { ...surveyed('saved', 2), channels: [{ ...channel('ch0', 5), embedded: true }, channel('ch1')] } as BulkSurvey;
    const target = { channelIndex: 0, label: 'ch0' };
    for (const overwrite of [false, true]) {
        const plan = planBulkCalibration([wav, wdf], () => undefined, target, VALUES, overwrite);
        assert.deepEqual(plan.writes.map(write => path.basename(write.filePath)), ['a.wav'],
            'Rule: one calibration for all is never written over a file\'s own: its factor would be of values in the physical unit (5 Pa x 40), not of the input. Fix: verdictOf keeps a channel the survey marks embedded');
        assert.deepEqual(plan.keptCalibrated.map(file => path.basename(file)), ['saved.wav']);
    }
    // Counted apart: neither one of the uncalibrated the first choice offers nor one the second would overwrite.
    assert.deepEqual([fileCalibratedCount([wav, wdf], () => undefined, target), calibratedCount([wav, wdf], () => undefined, target)], [1, 0],
        'Rule: the choice counts only the recordings it would write. Fix: fileCalibratedCount, taken from the uncalibrated count in src/shared/calibration/calibrateAll.ts');
    // Its other channel has no calibration of its own: written as any other.
    assert.equal(planBulkCalibration([wdf], () => undefined, { channelIndex: 1, label: 'ch1' }, VALUES, false).writes.length, 1);
    // A calibration entered over the file's own is the person's: overwritten when told to.
    const entered = new Map<string, CalibrationProfile>([[wdf.filePath, calibrated(1.05, 'sha256:saved')]]);
    assert.equal(planBulkCalibration([wdf], file => entered.get(file), target, VALUES, false).writes.length, 0);
    assert.deepEqual([fileCalibratedCount([wdf], file => entered.get(file), target), calibratedCount([wdf], file => entered.get(file), target)], [0, 1]);
    assert.deepEqual(planBulkCalibration([wdf], file => entered.get(file), target, VALUES, true).writes.map(write => write.overwrites), [true]);
});

test('the channels offered and the starting values come from the list itself', () => {
    const a = surveyed('a', 1); const b = surveyed('b', 9); const c = surveyed('c', 5);
    assert.deepEqual(channelChoices([a, b, surveyed('m', 2, ['ch0'])]).map(choice => [choice.channelIndex, choice.label, choice.files]), [[0, 'ch0', 3], [1, 'ch1', 2]]);
    const stored = new Map<string, CalibrationProfile>([[a.filePath, calibrated(10, 'sha256:a')], [c.filePath, calibrated(20, 'sha256:c')], [b.filePath, calibrated(30, 'sha256:other')]]);
    const latest = latestCalibrated([a, b, c], file => stored.get(file), { channelIndex: 0, label: 'ch0' });
    assert.equal(latest?.values.factor, 20,
        'Rule: the values start from the newest recording whose calibration applies (b\'s was for other content). Fix: latestCalibrated');
    assert.equal(path.basename(latest?.filePath ?? ''), 'c.wav');
});

function loadStore(): typeof import('../extension/calibrationStore') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        if (request === 'vscode') { return {}; }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require('../extension/calibrationStore') as typeof import('../extension/calibrationStore');
    } finally {
        NodeModule._load = originalLoad;
    }
}

function memoryStore() {
    const { CalibrationStore } = loadStore();
    const stored: Record<string, unknown> = {};
    let saves = 0;
    const store = new CalibrationStore({
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown): Promise<void> => { saves += 1; stored[key] = value; },
        },
    } as unknown as import('vscode').ExtensionContext);
    const events: string[] = [];
    store.onDidChange(event => { events.push(path.basename(event.filePath)); });
    return { store, events, saves: () => saves };
}

test('a bulk write is one save; a recording changed since the plan is left out; the undo puts back only what it wrote, once', async () => {
    const { store, events, saves } = memoryStore();
    const a = path.resolve('/tmp/bulk/a.wav'); const b = path.resolve('/tmp/bulk/b.wav');
    const first = await store.writeBulk([
        { filePath: a, expected: undefined, next: calibrated(40, 'sha256:a') },
        { filePath: b, expected: calibrated(1), next: calibrated(40, 'sha256:b') },
    ]);
    assert.deepEqual(first.written, [a]);
    assert.deepEqual(first.changed, [b], 'Rule: a recording whose calibration changed after the confirmation is not written (#900). Fix: CalibrationStore.writeBulk');
    assert.equal(saves(), 1, 'Rule: Calibrate all saves once. Fix: CalibrationStore.writeBulk');
    assert.deepEqual(events, ['a.wav']);

    const second = await store.writeBulk([{ filePath: b, expected: undefined, next: calibrated(50, 'sha256:b') }]);
    assert.deepEqual((await store.undoBulk(first.bulkId ?? -1)).written, [],
        'Rule: only the last bulk write can be undone. Fix: CalibrationStore.undoBulk checks the bulk id');
    assert.equal(store.profile(a)?.channels[0].factor, 40);

    const undone = await store.undoBulk(second.bulkId ?? -1);
    assert.deepEqual(undone.written, [calibrationKey(b)]);
    assert.equal(store.profile(b), undefined, 'Fix: CalibrationStore.undoBulk puts back what the write replaced');
    assert.deepEqual((await store.undoBulk(second.bulkId ?? -1)).written, [], 'Rule: undone once. Fix: CalibrationStore.undoBulk');
});

test('a bulk write is still undone after a scan bound an older channel it kept to the content read (#901, Codex on #919)', async () => {
    const { store } = memoryStore();
    const file = path.resolve('/tmp/bulk/kept.wav');
    // Channel 1 (legacy, no content) kept; channel 2 written by the bulk for content "c".
    const legacy = { channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated' as const, source: 'manual' as const, factor: 3, unit: 'Pa', referenceValue: 2e-5 };
    const written = { channelIndex: 1, expectedLabel: 'ch1', status: 'calibrated' as const, source: 'manual' as const, factor: 40, unit: 'Pa', referenceValue: 2e-5, sourceContentId: 'sha256:c' };
    const before: CalibrationProfile = { schemaVersion: 1, channels: [legacy] };
    await store.writeBulk([{ filePath: file, expected: undefined, next: before }]);
    const bulk = await store.writeBulk([{ filePath: file, expected: before, next: { schemaVersion: 1, channels: [legacy, written] }, contentRead: 'sha256:c' }]);
    // A scan of the file under that profile binds the kept channel: no value changes.
    await store.contentRead(file, store.profile(file), 'sha256:c');
    assert.equal(store.profile(file)?.channels[0].sourceContentId, 'sha256:c');
    const undone = await store.undoBulk(bulk.bulkId ?? -1);
    assert.deepEqual(undone.written, [calibrationKey(file)],
        'Rule: a bind changes no value, so the last bulk write is still undone (#901). Fix: CalibrationStore.undoBulk compares with sameExceptBinding');
    assert.deepEqual(store.profile(file), before);
});

function calibrationKey(filePath: string): string {
    return loadStore().calibrationFileKey(filePath);
}

function fakeUi(answers: { pick: unknown[]; input: string[]; confirm: boolean; undo: boolean }) {
    const told: string[] = [];
    const confirms: Array<{ message: string; detail: string }> = [];
    const inputs: string[] = [];
    const ui: CalibrationDialogs = {
        progress: async (_title, _total, work) => work(() => undefined, () => false),
        pick: async <T>() => answers.pick.shift() as T,
        input: async ({ value, prompt }) => { inputs.push(`${prompt}|${value}`); return answers.input.shift(); },
        confirm: async (message, detail) => { confirms.push({ message, detail }); return answers.confirm; },
        info: async (message, action) => { told.push(message); return !!action && answers.undo; },
    };
    return { ui, told, confirms, inputs };
}

test('Calibrate all asks the channel, the scope and the values, confirms with the counts, writes once and undoes once', async () => {
    const { calibrateAll } = await import('../shared/calibration/calibrateAll');
    const { store, saves } = memoryStore();
    const strings = getStrings('en');
    const files = ['a', 'b', 'c'].map(name => path.resolve(`/tmp/bulk/${name}.wav`));
    // b is calibrated (the newest): its values are offered first; a and c are not.
    await store.writeBulk([{ filePath: files[1], expected: undefined, next: calibrated(25, 'sha256:b') }]);
    const times: Record<string, number> = { [files[0]]: 1000, [files[1]]: 3000, [files[2]]: 2000 };
    const { ui, told, confirms, inputs } = fakeUi({ pick: [{ channelIndex: 0, label: 'ch0' }, false], input: ['25', 'Pa', '0.00002'], confirm: true, undo: true });
    await calibrateAll([...files, files[0]], {
        strings, ui, store,
        survey: async filePath => ({ contentId: `sha256:${path.basename(filePath, '.wav')}`, channels: [channel('ch0'), channel('ch1')] }),
        stat: async filePath => ({ version: `v-${path.basename(filePath)}`, mtimeMs: times[filePath] }),
        date: ms => `t${ms}`,
    });
    await new Promise(resolve => setImmediate(resolve));
    const wall = (ms: number) => recordingTime(undefined, ms).wallSeconds * 1000; // the local clock's digits, in any zone
    assert.match(inputs[0], new RegExp(`b\\.wav \\(t${wall(3000)}\\)\\.\\|25$`), 'Rule: the values start from the newest calibrated recording, named. Fix: bulkCalibration.ts askValues');
    assert.equal(confirms.length, 1, 'Rule: nothing is written before the confirmation. Fix: calibrateAll');
    assert.equal(confirms[0].message, 'Calibrate 2 recordings?');
    assert.ok(confirms[0].detail.includes(`Recordings from t${wall(1000)} to t${wall(2000)}.`));
    assert.match(confirms[0].detail, /1 already calibrated, left as they are\./);
    assert.equal(saves(), 1 + 1 + 1, 'Rule: one save for the bulk write and one for its undo (plus the setup). Fix: calibrateAll');
    assert.deepEqual(told, ['Calibrated 2 recordings (Channel 1: ch0).', 'Put back the calibration of 2 recordings.']);
    assert.equal(store.profile(files[0]), undefined);
    assert.equal(store.profile(files[1])?.channels[0].factor, 25, 'Fix: the undo leaves the recording it did not write');
});

test('a recording\'s time is the one its name says, written with the name\'s digits, else the local clock\'s digits of its file time (#944)', () => {
    // 2026-09-01 08:00:00 as the backend answers a name's time: seconds counted as if the digits were UTC.
    const nameSeconds = Date.UTC(2026, 8, 1, 8, 0, 0) / 1000;
    const utc = (ms: number) => new Date(ms).toISOString();
    assert.equal(recordingTimeText(recordingTime(nameSeconds, 5), utc), '2026-09-01T08:00:00.000Z',
        'Rule: a name\'s time is written in UTC, the digits of the name. Fix: recordingTimeText');
    const mtime = new Date(2026, 8, 1, 7, 30).getTime(); // 07:30 on the local clock
    assert.equal(recordingTimeText(recordingTime(undefined, mtime), utc), '2026-09-01T07:30:00.000Z',
        'Rule: a name without a time falls back to the digits the local clock showed at its file time. Fix: recordingTime');
});

test('names on the hour a daylight saving change skips keep their digits, and every mix of names and file times has one order (Claude review on #1008)', () => {
    const saved = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
        const name = (h: number, m: number) => recordingTime(Date.UTC(2026, 2, 8, h, m) / 1000, 0);
        const a = name(2, 30); // 02:30 does not exist in New York on 2026-03-08
        const b = name(3, 15);
        const c = recordingTime(undefined, new Date(2026, 2, 8, 3, 20).getTime()); // no time in the name, file at 03:20
        assert.equal(recordingTimeText(a, ms => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'UTC' })), '2:30:00 AM',
            'Rule: a name\'s time is written as the name says, even on a skipped hour. Fix: recordingTimeText');
        for (const order of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]) {
            assert.deepEqual([...order].sort(compareRecordingTimes), [a, b, c],
                'Rule: recording times sort the same whatever order they come in. Fix: compareRecordingTimes compares one key, wallSeconds');
        }
    } finally {
        if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved;
    }
});

test('Calibrate all shows the span and picks the starting values by the times in the names, not the copy time all files share (#944)', async () => {
    const { calibrateAll } = await import('../shared/calibration/calibrateAll');
    const { store } = memoryStore();
    const strings = getStrings('en');
    const names = ['L1_20260901_080000', 'L1_20261003_200000', 'L1_20260915_080000'];
    const files = names.map(name => path.resolve(`/tmp/bulk/${name}.wav`));
    // The oldest by name is calibrated; the files were all copied at the same moment.
    await store.writeBulk([{ filePath: files[0], expected: undefined, next: calibrated(25, `sha256:${names[0]}`) }]);
    const seconds = (name: string) => {
        const [, d, t] = name.split('_');
        return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)), Number(t.slice(0, 2)), Number(t.slice(2, 4))) / 1000;
    };
    const { ui, confirms, inputs } = fakeUi({ pick: [{ channelIndex: 0, label: 'ch0' }, false], input: ['25', 'Pa', '0.00002'], confirm: false, undo: false });
    const day = (ms: number) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`; };
    await calibrateAll(files, {
        strings, ui, store,
        survey: async filePath => {
            const name = path.basename(filePath, '.wav');
            return { contentId: `sha256:${name}`, timeInName: seconds(name), channels: [channel('ch0'), channel('ch1')] };
        },
        stat: async filePath => ({ version: `v-${path.basename(filePath)}`, mtimeMs: 7 }),
        date: day,
    });
    assert.match(inputs[0], /L1_20260901_080000\.wav \(2026-9-1\)/, 'Rule: the starting values name the recording\'s date from its name. Fix: surveyAll uses recordingTime');
    assert.match(confirms[0].detail, /Recordings from 2026-9-15 to 2026-10-3\./,
        'Rule: the span is of the times the names say, not of the files\' modification times (#944). Fix: planBulkCalibration span over each recording\'s time');
});

test('the factor prompt says the .wdf files carry their own calibration rather than that none is calibrated (#944)', async () => {
    const { calibrateAll } = await import('../shared/calibration/calibrateAll');
    const { store } = memoryStore();
    const files = ['plain', 'bundle'].map(name => path.resolve(`/tmp/bulk/${name}.wav`));
    const { ui, inputs } = fakeUi({ pick: [{ channelIndex: 0, label: 'ch0' }], input: [], confirm: false, undo: false });
    await calibrateAll(files, {
        strings: getStrings('en'), ui, store,
        survey: async filePath => ({ contentId: `sha256:${filePath}`, channels: [{ ...channel('ch0'), embedded: filePath.includes('bundle') }, channel('ch1')] }),
        stat: async filePath => ({ version: `v-${filePath}`, mtimeMs: 1 }),
    });
    assert.match(inputs[0], /Only \.wdf files of the list carry a calibration of this channel/,
        'Rule: the prompt does not say "none calibrated" when a .wdf holds a calibration of the channel. Fix: askValues uses bulkCalPrefillNoneEmbedded');
});

test('writing one channel keeps another channel\'s calibration of the same position and name, even when a third changed (Codex review on #908)', () => {
    const file = surveyed('renamed', 1, ['renamed', 'ch1']);
    const stored: CalibrationProfile = {
        schemaVersion: 1,
        channels: [
            { channelIndex: 0, expectedLabel: 'ch0', status: 'uncalibrated', source: 'default', factor: 1, unit: '', referenceValue: 1 },
            { channelIndex: 1, expectedLabel: 'ch1', status: 'calibrated', source: 'manual', factor: 7, unit: 'm/s^2', referenceValue: 1, sourceContentId: 'sha256:renamed' },
        ],
    };
    const plan = planBulkCalibration([file], () => stored, { channelIndex: 0, label: 'renamed' }, VALUES, false);
    assert.deepEqual(plan.writes[0].next.channels.map(entry => [entry.expectedLabel, entry.status, entry.factor]), [['renamed', 'calibrated', 40], ['ch1', 'calibrated', 7]],
        'Rule: Calibrate all writes only the chosen channel; a matching stored channel is kept. Fix: bulkProfile keeps stored entries by position and name');
});

test('a recording whose file changed after the confirmation is left out inside the write; undo keeps a calibration written since, even of the same values (Codex review on #908)', async () => {
    const { store } = memoryStore();
    const a = path.resolve('/tmp/bulk/a.wav'); const b = path.resolve('/tmp/bulk/b.wav');
    const outcome = await store.writeBulk([
        { filePath: a, expected: undefined, next: calibrated(40, 'sha256:a'), unchanged: async () => true },
        { filePath: b, expected: undefined, next: calibrated(40, 'sha256:b'), unchanged: async () => false },
    ]);
    assert.deepEqual(outcome.changed, [b], 'Rule: a file rewritten since it was read is not written (its content id would be of other sound). Fix: CalibrationStore.writeBulk asks entry.unchanged inside the queue');
    // The same values entered again on the track: a later write, so the undo leaves it.
    await store.writeBulk([{ filePath: a, expected: calibrated(40, 'sha256:a'), next: calibrated(40, 'sha256:a') }]);
    const first = outcome.bulkId ?? -1;
    assert.equal((await store.undoBulk(first)).gone, true);
    const again = await store.writeBulk([{ filePath: b, expected: undefined, next: calibrated(40, 'sha256:b') }]);
    // A track calibration of the same values after the bulk write moves the revision: undo keeps it.
    const ctx = store as unknown as { notify(keys: string[]): void };
    ctx.notify([calibrationKey(b)]);
    const undone = await store.undoBulk(again.bulkId ?? -1);
    assert.deepEqual(undone.written, [], 'Rule: undo never puts back over a calibration written since. Fix: CalibrationStore.undoBulk compares the revision too');
    assert.equal(store.profile(b)?.channels[0].factor, 40);
});

test('a calibration written after the confirmation is left as it is, even of the same values (Codex review on #908)', async () => {
    const { store } = memoryStore();
    const a = path.resolve('/tmp/bulk/rev.wav');
    await store.writeBulk([{ filePath: a, expected: undefined, next: calibrated(10, 'sha256:rev') }]);
    const confirmedAt = store.analysisRevision(a);
    // A track save of the same values after the confirmation, queued before the bulk write.
    await store.writeBulk([{ filePath: a, expected: calibrated(10, 'sha256:rev'), next: calibrated(10, 'sha256:rev') }]);
    const outcome = await store.writeBulk([{ filePath: a, expected: calibrated(10, 'sha256:rev'), next: calibrated(40, 'sha256:rev'), expectedRevision: confirmedAt }]);
    assert.deepEqual(outcome.changed, [a], 'Rule: Calibrate all never writes over a calibration written since the confirmation. Fix: CalibrationStore.writeBulk compares expectedRevision');
    assert.equal(store.profile(a)?.channels[0].factor, 10);
});
