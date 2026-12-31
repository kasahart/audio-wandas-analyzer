/**
 * The curve of the filter whose settings are open (#1435): its values are the backend's (python-backend/test_filter_response.py
 * holds them to what the filter does to a sound); here, what is asked for and what a handle's place makes of a cutoff.
 * The handles on the page: src/test/uiSmoke/filterCurve.spec.ts.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FilterResponseRequest } from '../shared/utils/audioTarget';
import { UNANSWERED_RETRY_MS } from '../webview/runtime/common/answerStore';
import { createFilterResponses } from '../webview/runtime/common/filterResponses';
import { curveFrequencies } from '../webview/runtime/compare/filterCurve';
import { cutoffAt, type OpenFilter } from '../webview/runtime/steps/filterStep';

const highpass = (cutoff: number) => ({ operation: 'wandas.audio.highpass_filter' as const, params: { cutoff, order: 4 }, sampleRate: 16000 });
const band = (low: number, high: number): OpenFilter => ({ of: { operation: 'wandas.audio.bandpass_filter', params: { low_cutoff: low, high_cutoff: high }, sampleRate: 16000 }, cutoffs: [{ name: 'low_cutoff', hz: low }, { name: 'high_cutoff', hz: high }] });

test('a handle dragged has one curve on its way at a time, and the newest one goes next', () => {
    const posted: FilterResponseRequest[] = [];
    let came = 0, clock = 0;
    const responses = createFilterResponses(message => { posted.push(message); }, () => { came += 1; }, () => clock);
    const answer = (at: number, gainDb: number[]): boolean => responses.handle({ type: 'filter-response-result', requestId: posted[at].requestId, gainDb } as { type: string; requestId: string });
    assert.equal(responses.gains(highpass(20), [10, 20]), undefined);
    for (const cutoff of [21, 22, 23]) assert.equal(responses.gains(highpass(cutoff), [10, cutoff]), undefined);
    assert.equal(posted.length, 1, 'the moves meanwhile are not asked for one after another');
    assert.equal(answer(0, [-24, -6]), true);
    assert.equal(came, 1);
    assert.deepEqual([posted.length, posted[1].params.cutoff], [2, 23], 'the newest goes next');
    assert.deepEqual(responses.gains(highpass(20), [10, 20]), [-24, -6], 'the backend\'s numbers as sent');
    assert.equal(responses.handle({ type: 'region-peak-result', requestId: 'read-peak-1' }), false);
    // An answer that never comes does not stop the curve for good.
    clock += UNANSWERED_RETRY_MS;
    responses.gains(highpass(30), [10, 30]);
    assert.equal(posted.at(-1)?.params.cutoff, 30);
    // Settings the filter refuses have no curve.
    responses.handle({ type: 'filter-response-error', requestId: posted[2].requestId });
    assert.equal(responses.gains(highpass(30), [10, 30]), null);
});

test('the curve is asked for across the plot up to half the sampling rate, and at the cutoffs themselves', () => {
    const plot = { frame: { left: 40, top: 0, width: 100, height: 50 }, at: (px: number) => (px - 40) * 100 };
    const { across, all } = curveFrequencies(plot, 16000, [1234]);
    assert.deepEqual([across[0], across.at(-1), all.at(-1)], [0, 8000, 1234]);
    assert.ok(across.every(hz => hz <= 8000));
});

test('a handle\'s place is a cutoff the filter can have: three digits, within the axis, the lower one below the upper', () => {
    const one: OpenFilter = { of: highpass(20), cutoffs: [{ name: 'cutoff', hz: 20 }] };
    assert.equal(cutoffAt(one, 'cutoff', 1234.56), 1230);
    assert.equal(cutoffAt(one, 'cutoff', -3), 1);
    assert.equal(cutoffAt(one, 'cutoff', 9000), 7992);
    const low = cutoffAt(band(100, 1000), 'low_cutoff', 5000), high = cutoffAt(band(100, 1000), 'high_cutoff', 3);
    assert.ok(low > 980 && low < 1000, `${low}`);
    assert.ok(high > 100 && high < 103, `${high}`);
});

test('a cutoff typed so close to its neighbour or to an end that a handle has no room stays where it is, and the filter stays one', () => {
    assert.equal(cutoffAt(band(7990, 7995), 'high_cutoff', 7900), 7995);
    assert.equal(cutoffAt(band(0.1, 0.5), 'low_cutoff', 0.2), 0.1);
    assert.equal(cutoffAt(band(7990, 7995), 'low_cutoff', 5000), 5000, 'the other one has room');
});
