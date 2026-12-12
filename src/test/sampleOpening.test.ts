/**
 * A sample set the user just opened shows what it was made to show, once (runtime/sampleOpening.ts, issue #1015):
 * step by step as what it needs arrives, never after the user's own input, another folder, a failed track or a minute.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSampleOpening, SAMPLE_OPENING_GIVE_UP_MS, type SampleOpeningDeps } from '../webview/runtime/sampleOpening';
import { sampleOpeningMessage, isSampleOpeningMessage, type SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';
import { SAMPLE_SETS, sampleSet } from '../shared/samples/sampleSet';

function harness() {
    const calls: string[] = [];
    const tracks = new Map<string, { id: string; channels: number } | 'failed'>();
    const listeners = new Map<string, (event: Event) => void>();
    let picture: 'drawn' | 'waiting' | 'none' = 'waiting';
    let tableReady = false;
    let short = 0;
    let now = 0;
    /** Tracks still shown from before that the page no longer asks for (they leave when the host's answer comes). */
    const before: string[] = [];
    const deps: SampleOpeningDeps = {
        showFiles: paths => calls.push(`show ${paths.join(',')}`),
        track: path => tracks.get(path),
        oldTracksShown: () => before.length > 0,
        openSpectrum: () => calls.push('spectrum'),
        setReference: id => calls.push(`reference ${id}`),
        moveCursor: seconds => calls.push(`cursor ${seconds}`),
        harmonicsNear: (id, hz) => { if (picture !== 'waiting') calls.push(`harmonics ${id} ${hz} ${picture}`); return picture; },
        tableReady: () => tableReady,
        sortByValue: () => calls.push('sort'),
        compare: (base, compared, operation) => calls.push(`compare ${base} ${compared} ${operation}`),
        events: {
            addEventListener: (type: string, listener: (event: Event) => void) => { listeners.set(type, listener); },
            removeEventListener: (type: string) => { listeners.delete(type); },
        },
        now: () => now,
        fellShort: () => { short += 1; },
    };
    return {
        opening: createSampleOpening(deps), calls, tracks, listeners, before,
        setPicture: (next: typeof picture) => { picture = next; },
        setTableReady: (next: boolean) => { tableReady = next; },
        /** How many times it ended short of what it set out to show (the set's note then goes). */
        short: () => short,
        later: (ms: number) => { now += ms; },
        press: (isTrusted: boolean) => listeners.get('pointerdown')?.({ isTrusted } as Event),
    };
}

const RUN_UP: SampleOpeningMessage = { type: 'sample-opening', set: 'run-up', tracks: ['/s/run-up.wav'], spectrum: true, cursorSeconds: 4.6, harmonics: { filePath: '/s/run-up.wav', nearHz: 500 } };

test('the tracks are asked for at once; the view is set when their analyses are in, the harmonic lines when the picture at the cursor is', () => {
    const h = harness();
    h.opening.begin(RUN_UP);
    assert.deepEqual(h.calls, ['show /s/run-up.wav'], 'nothing but the tracks before their analyses are in');
    h.opening.progress();
    assert.deepEqual(h.calls, ['show /s/run-up.wav']);
    h.tracks.set('/s/run-up.wav', { id: 't1', channels: 1 });
    h.opening.progress();
    assert.deepEqual(h.calls, ['show /s/run-up.wav', 'spectrum', 'cursor 4.6']);
    assert.equal(h.opening.pending(), true, 'it waits for the cursor spectrum\'s picture');
    h.setPicture('drawn');
    h.opening.progress();
    assert.deepEqual(h.calls.at(-1), 'harmonics t1 500 drawn');
    assert.equal(h.opening.pending(), false);
    assert.equal(h.listeners.size, 0, 'done, it stops listening for the user\'s input');
    assert.equal(h.short(), 0, 'done: the set\'s note holds');
    h.opening.progress();
    assert.equal(h.calls.length, 4, 'once: nothing is set again after it is done');
});

test('the user\'s own press ends what is left of an opening; the page\'s own events do not', () => {
    const h = harness();
    h.opening.begin(RUN_UP);
    h.press(false);
    assert.equal(h.opening.pending(), true);
    h.press(true);
    assert.equal(h.opening.pending(), false);
    assert.equal(h.short(), 1, 'ended short: the set\'s note, which says what it shows, goes');
    h.tracks.set('/s/run-up.wav', { id: 't1', channels: 1 });
    h.opening.progress();
    assert.deepEqual(h.calls, ['show /s/run-up.wav'], 'after the user\'s press, the view stays theirs');
});

test('a failed track, another folder, or a minute without getting there leaves the view as it is', () => {
    const failed = harness();
    failed.opening.begin({ type: 'sample-opening', set: 'shaker', tracks: ['/s/input.wav', '/s/response.wav'], spectrum: true, reference: '/s/input.wav' });
    failed.tracks.set('/s/input.wav', { id: 'a', channels: 1 });
    failed.tracks.set('/s/response.wav', 'failed');
    failed.opening.progress();
    assert.equal(failed.opening.pending(), false);
    assert.equal(failed.short(), 1, 'a failed track: the note goes');
    assert.deepEqual(failed.calls, ['show /s/input.wav,/s/response.wav']);

    const other = harness();
    other.opening.begin(RUN_UP);
    other.opening.cancel();
    other.tracks.set('/s/run-up.wav', { id: 't1', channels: 1 });
    other.opening.progress();
    assert.deepEqual(other.calls, ['show /s/run-up.wav']);

    const slow = harness();
    slow.opening.begin(RUN_UP);
    slow.tracks.set('/s/run-up.wav', { id: 't1', channels: 1 });
    slow.opening.progress();
    slow.later(SAMPLE_OPENING_GIVE_UP_MS + 1);
    slow.setPicture('drawn');
    slow.opening.progress();
    assert.deepEqual(slow.calls, ['show /s/run-up.wav', 'spectrum', 'cursor 4.6'], 'a picture that took over a minute must not change the view long after');
    assert.equal(slow.short(), 1, 'a minute without the picture: the note goes');
    assert.equal(slow.opening.pending(), false);
});

test('a newer set taking the place of an opening on its way does not take the newer set\'s note off', () => {
    const h = harness();
    h.opening.begin(RUN_UP);
    h.opening.begin({ type: 'sample-opening', set: 'shaker', tracks: ['/s/input.wav'], spectrum: true, reference: '/s/input.wav' });
    assert.equal(h.short(), 0);
    assert.equal(h.opening.pending(), true);
});

test('waiting for the tracks is not cut short (Python may still be loading on a first visit), and the tracks shown before must have left', () => {
    const h = harness();
    h.before.push('/s/longer.wav');
    h.opening.begin(RUN_UP);
    h.later(3 * SAMPLE_OPENING_GIVE_UP_MS);
    h.tracks.set('/s/run-up.wav', { id: 't1', channels: 1 });
    h.opening.progress();
    assert.deepEqual(h.calls, ['show /s/run-up.wav'], 'the cursor waits until the longer recording shown before has left: its time is measured on the tracks shown');
    h.before.length = 0;
    h.opening.progress();
    assert.deepEqual(h.calls, ['show /s/run-up.wav', 'spectrum', 'cursor 4.6']);
    assert.equal(h.opening.pending(), true);
});

test('the reference is set on its track; no peak near the frequency draws no harmonic lines and ends the opening', () => {
    const shaker = harness();
    shaker.opening.begin({ type: 'sample-opening', set: 'shaker', tracks: ['/s/input.wav', '/s/response.wav'], spectrum: true, reference: '/s/input.wav' });
    shaker.tracks.set('/s/input.wav', { id: 'a', channels: 1 });
    shaker.tracks.set('/s/response.wav', { id: 'b', channels: 1 });
    shaker.opening.progress();
    assert.deepEqual(shaker.calls, ['show /s/input.wav,/s/response.wav', 'spectrum', 'reference a']);
    assert.equal(shaker.opening.pending(), false);

    const none = harness();
    none.opening.begin(RUN_UP);
    none.tracks.set('/s/run-up.wav', { id: 't1', channels: 1 });
    none.opening.progress();
    none.setPicture('none');
    none.opening.progress();
    assert.equal(none.opening.pending(), false);
    assert.equal(none.short(), 1, 'no harmonic lines drawn: the note that names them goes');
    assert.equal(shaker.short(), 0, 'the shaker set is done once its reference is set');
});

test('the table is sorted and the comparison opened only once the table settled on the folder (its stored session would overwrite them)', () => {
    const h = harness();
    h.opening.begin({ type: 'sample-opening', set: 'inspect', tracks: ['/s/fan-01.wav'], sortByValue: 'descending', compare: { basePath: '/s/fan-01.wav', comparedPath: '/s/fan-09.wav', operation: 'wandas.audio.welch' } });
    h.tracks.set('/s/fan-01.wav', { id: 'a', channels: 1 });
    h.opening.progress();
    assert.deepEqual(h.calls, ['show /s/fan-01.wav'], 'nothing is set in the table before its session came back');
    assert.equal(h.opening.pending(), true);
    h.setTableReady(true);
    h.opening.progress();
    assert.deepEqual(h.calls, ['show /s/fan-01.wav', 'sort', 'compare /s/fan-01.wav /s/fan-09.wav wandas.audio.welch']);
    assert.equal(h.opening.pending(), false);
    assert.equal(h.short(), 0);
    h.opening.progress();
    assert.equal(h.calls.length, 3, 'once');
});

test('the inspection opens on the fan its scores flag most, against a sound fan (its CSV\'s first column of numbers is the score)', () => {
    const set = sampleSet('inspect');
    const csv = new TextDecoder().decode(set.files().find(file => file.path === 'scores.csv')!.bytes).trim().split('\n');
    assert.equal(csv[0].split(',').slice(1).find(column => column !== 'line' && column !== 'built'), 'score');
    const scores = csv.slice(1).map(line => line.split(',')).map(([file, score]) => ({ file, score: Number(score) }));
    const top = scores.reduce((best, row) => (row.score > best.score ? row : best));
    const compare = set.opening!.compare!;
    assert.equal(compare.compared, top.file, 'Fix: compare the fan with the highest score in SAMPLE_SETS (samples/sampleSet.ts)');
    assert.ok(scores.find(row => row.file === compare.base)!.score < 0.2, 'the base is a fan the scores call sound');
});

test('each set\'s opening names only its own recordings, and the message a host sends from it reads as one', () => {
    for (const set of SAMPLE_SETS) {
        const names = new Set(set.files().map(file => file.path));
        const opening = set.opening;
        for (const file of opening?.compare ? [opening.compare.base, opening.compare.compared] : []) {
            assert.ok(names.has(file), `${set.id}: ${file} is not one of its recordings. Fix: name a file of the set in SAMPLE_SETS (samples/sampleSet.ts)`);
        }
        for (const file of [...set.firstTracks, ...(opening?.reference ? [opening.reference] : []), ...(opening?.harmonics ? [opening.harmonics.file] : [])]) {
            assert.ok(names.has(file), `${set.id}: ${file} is not one of its recordings. Fix: name a file of the set in SAMPLE_SETS (samples/sampleSet.ts)`);
            assert.ok(set.firstTracks.includes(file), `${set.id}: ${file} must be one of its first tracks to be set as it opens`);
        }
        const message = sampleOpeningMessage(set, file => `/x/${file}`);
        assert.equal(message.set, set.id);
        assert.ok(isSampleOpeningMessage(message), set.id);
    }
    // The run-up opens its harmonic lines on the gear's first order at the cursor (23 teeth at about 21.7 turns a second there).
    const runUp = sampleSet('run-up').opening!;
    assert.ok(Math.abs(runUp.harmonics!.nearHz - 498.7) < 1, String(runUp.harmonics!.nearHz));
    assert.equal(isSampleOpeningMessage({ type: 'sample-opening', set: 'start', tracks: [1] }), false);
    assert.equal(isSampleOpeningMessage({ type: 'sample-opening', set: 'other', tracks: [] }), false, 'a set the page has no words for');
    assert.equal(isSampleOpeningMessage({ type: 'sample-opening', set: 'start', tracks: [], cursorSeconds: Number.NaN }), false);
    assert.equal(isSampleOpeningMessage({ type: 'sample-opening', set: 'start', tracks: [], compare: { basePath: '/a' } }), false);
    assert.equal(isSampleOpeningMessage({ type: 'sample-opening', set: 'start', tracks: [], sortByValue: 'ascending' }), false);
});
