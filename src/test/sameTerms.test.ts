import assert from 'node:assert/strict';
import test from 'node:test';
import { CHANNEL_NODE } from '../shared/recipe/channelSelection';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { onSameTerms, type ScreenTerms } from '../webview/runtime/findings/sameTerms';

const RULE = 'Rule: a finding\'s number is judged only beside a number of the same steps, range and sound (#1413). Fix: src/webview/runtime/findings/sameTerms.ts';

/** Steps on one channel (from 1), or on whatever there is: a high-pass and the spectrum of it. */
const steps = (channel: number | null, cutoff = 100): RecipeDocument => {
    const picked = channel === null ? [] : [{ id: CHANNEL_NODE, operation: 'wandas.frame.get_channel', version: 1, inputs: ['input-0'], params: { type: 'mapping', entries: [['channel_idx', channel - 1]] } }];
    const filter = { id: 'filter', operation: 'wandas.audio.highpass_filter', version: 1, inputs: [picked[0]?.id ?? 'input-0'], params: { type: 'mapping', entries: [['cutoff', cutoff]] } };
    const spectrum = { id: 'spectrum', operation: 'wandas.audio.welch', version: 1, inputs: ['filter'], params: { type: 'mapping', entries: [] } };
    return { inputs: [{ id: 'input-0' }], nodes: [...picked, filter, spectrum], output: 'spectrum' } as unknown as RecipeDocument;
};

/** Every value a state of the page can take beside the finding's own, and whether the numbers are still of the same thing. */
type Choices<T> = ReadonlyArray<readonly [value: T, same: boolean]>;
type Recording = ScreenTerms['recordings'][number];

function every(channel: number | null, region: ScreenTerms['region']): { finding: Parameters<typeof onSameTerms>[0]; states: Array<{ now: ScreenTerms; same: boolean }> } {
    const other = channel === 1 ? 2 : 1;
    const recipes: Choices<RecipeDocument | null> = [[steps(channel), true], [steps(channel, 200), false], [steps(other), false], [null, false]];
    const regions: Choices<ScreenTerms['region']> = region
        ? [[{ ...region }, true], [{ ...region, start: region.start + 0.5 }, false], [{ ...region, end: region.end + 0.5 }, false], [null, false]]
        : [[null, true], [{ start: 0, end: 1 }, false]];
    const stages: Choices<string | undefined> = [['spectrum', true], ['filter', false], [undefined, false]];
    const helds: Choices<boolean> = [[false, true], [true, false]];
    const recordings: Choices<Recording> = [0, 0.25, -0.25].flatMap(offset => [
        [{ offset, channel: null }, offset === 0] as const,
        [{ offset, channel: other }, false] as const,
        ...(channel === null ? [] : [[{ offset, channel }, offset === 0] as const]),
    ]);
    const states = recipes.flatMap(([recipe, a]) => regions.flatMap(([at, b]) => stages.flatMap(([stage, c]) => helds.flatMap(([held, d]) =>
        recordings.flatMap(([base, e]) => recordings.map(([compared, f]) => ({ now: { recipe, region: at, stage, held, recordings: [base, compared] }, same: a && b && c && d && e && f })))))));
    return { finding: { recipe: steps(channel), region }, states };
}

test('a finding\'s number is judged in the states of the page that change nothing of it, and in no other', () => {
    let judged = 0;
    for (const channel of [null, 1, 2]) for (const region of [null, { start: 1, end: 3 }, { start: 0, end: 3 }]) {
        const { finding, states } = every(channel, region);
        for (const { now, same } of states) {
            assert.equal(onSameTerms(finding, now), same, `${JSON.stringify({ channel, region, now })}\n${RULE}`);
            judged += Number(same);
        }
    }
    // (One recording's channel, picked or the only one: 1 pair without a channel picked, 4 with one.)
    assert.equal(judged, 3 * (1 + 4 + 4), 'the states where it is judged');
});
