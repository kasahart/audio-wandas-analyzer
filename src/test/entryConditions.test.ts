import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { conditionLines, conditionsToMove, createEntryConditions, folderStopOf, ONE_LINE_FROM_PX, TWO_LINES_FROM_PX, type FolderStop } from '../webview/runtime/entry/entryConditions';
import { entryScreenHtml, sortOptionsHtml } from '../webview/runtime/entry/entryTableHtml';

const RULE = 'Rule: the folder screen\'s conditions are one row of what applies to the arrangement on screen; what has no room is in its "…" menu, never out of reach.';
const FIX = 'Fix: src/webview/runtime/entry/entryConditions.ts and the row\'s markup in src/webview/runtime/entry/entryTableHtml.ts (entryScreenHtml)';
const STOPS: readonly FolderStop[] = ['trend', 'distribution', 'table', 'tiles'];

function screenOf(language: 'en' | 'ja' = 'en') {
    const dom = new JSDOM(`<!doctype html><body>${entryScreenHtml(getStrings(language))}</body>`);
    const screen = dom.window.document.querySelector<HTMLElement>('#entry-screen')!;
    return { dom, document: dom.window.document, screen };
}

test('the arrangement of the folder screen is the trend, the distribution alone, the tiles, else the table', () => {
    assert.equal(folderStopOf({ trend: false, distributionOnly: false, tiles: false }), 'table');
    assert.equal(folderStopOf({ trend: false, distributionOnly: false, tiles: true }), 'tiles');
    assert.equal(folderStopOf({ trend: false, distributionOnly: true, tiles: true }), 'distribution', 'the distribution alone covers the tiles under it');
    assert.equal(folderStopOf({ trend: true, distributionOnly: true, tiles: true }), 'trend', 'the trend covers the table\'s place whatever it showed');
});

test('a wide row is one line, a narrower one two at most, a narrow side panel three', () => {
    assert.equal(conditionLines(1400), 1);
    assert.equal(conditionLines(ONE_LINE_FROM_PX), 1);
    assert.equal(conditionLines(1280), 2);
    assert.equal(conditionLines(900), 2);
    assert.equal(conditionLines(TWO_LINES_FROM_PX), 2);
    assert.equal(conditionLines(340), 3);
});

test('the conditions that leave a row too narrow are the least kept; one that still fits afterwards comes back; one without a rank never leaves', () => {
    const items = [{ name: 'filters', keep: 45 }, { name: 'value', keep: 80 }, { name: 'base', keep: 40 }, { name: 'chain', keep: 30 }, { name: 'brief', keep: NaN }];
    const widths: Record<string, number> = { filters: 300, value: 100, base: 220, chain: 120, brief: 0 };
    // A row of 500 px, one line: the lines are how many times the widths left fill it.
    const lines = (gone: readonly string[]): number => Math.ceil(items.filter(item => !gone.includes(item.name)).reduce((sum, item) => sum + widths[item.name], 0) / 500);
    assert.deepEqual(conditionsToMove(items, 2, lines), [], 'a row that fits keeps everything');
    // 740 px in 500: chain (30) goes, 620 still too wide; base (40) goes, 400 fits; chain is tried again: 520, no.
    assert.deepEqual(conditionsToMove(items, 1, lines), ['chain', 'base'], `${RULE} ${FIX} conditionsToMove`);
    // With a narrow last item the first to go comes back once a wide one went.
    widths.chain = 90;
    assert.deepEqual(conditionsToMove(items, 1, lines), ['base'], `a wide condition going leaves room for a narrow one that went before it. ${FIX} conditionsToMove`);
    assert.ok(!conditionsToMove(items, 0, lines).includes('brief'), 'a condition without a rank stays');
    // The row is left as the answer says: the last layout asked for is the answer's.
    const asked: string[][] = [];
    const answer = conditionsToMove(items, 1, gone => { asked.push([...gone]); return lines(gone); });
    assert.deepEqual(asked.at(-1), answer);
});

test('every condition says which arrangements it applies to, and each arrangement has its own', () => {
    for (const language of ['en', 'ja'] as const) {
        const { screen } = screenOf(language);
        const items = [...screen.querySelectorAll<HTMLElement>('[data-entry-cond-items] > [data-cond]')];
        assert.ok(items.length >= 12, 'the row holds the conditions');
        const names = items.map(item => item.dataset.cond);
        assert.equal(new Set(names).size, names.length, 'each condition is in the row once');
        for (const item of items) {
            const stops = (item.dataset.for ?? '').split(' ').filter(Boolean);
            assert.ok(stops.length > 0 && stops.every(stop => (STOPS as readonly string[]).includes(stop)), `${item.dataset.cond} names the arrangements it applies to (data-for): ${item.dataset.for}. ${FIX}`);
        }
        const of = (stop: FolderStop): string[] => items.filter(item => (item.dataset.for ?? '').split(' ').includes(stop)).map(item => item.dataset.cond ?? '');
        assert.deepEqual(of('trend'), ['trend-state', 'trend-bands', 'unmatched'], `the trend's row is the summary's state with its Update, the band picture's switch, and what could not be read (${language})`);
        assert.deepEqual(of('distribution'), ['count', 'value', 'group', 'base', 'pictures', 'unmatched', 'excluded', 'filters-brief', 'filters']);
        assert.deepEqual(of('table'), ['value', 'sort', 'group', 'base', 'dist-beside', 'pictures', 'unmatched', 'excluded', 'filters-brief', 'filters']);
        assert.deepEqual(of('tiles'), ['count', 'value', 'sort', 'group', 'base', 'tile-size', 'tile-ranges', 'frequency', 'tile-groups', 'dist-beside', 'unmatched', 'excluded', 'filters-brief', 'filters']);
    }
});

test('nothing the bar held is gone: every control is in the row or in its "…" menu, once', () => {
    const { screen } = screenOf();
    const bar = screen.querySelector<HTMLElement>('[data-entry-conds]')!;
    const actions = [...bar.querySelectorAll('[data-action]')].map(element => element.getAttribute('data-action') ?? '');
    const once = ['entry-value', 'entry-sort', 'entry-group', 'entry-base', 'frequency-scale', 'entry-tiles-groups', 'entry-dist-beside', 'entry-pictures', 'entry-view-unmatched', 'entry-view-excluded', 'entry-filters-brief',
        'trend-update', 'trend-stop', 'trend-bands-level', 'trend-bands-spread', 'entry-open',
        'entry-calibrate-all'];
    for (const action of once) assert.equal(actions.filter(found => found === action).length, 1, `${RULE} ${action} is there once. ${FIX}`);
    assert.equal(actions.filter(found => found === 'entry-tiles-size').length, 3);
    assert.equal(actions.filter(found => found === 'entry-tiles-range').length, 2);
    // The number CSV is opened, and the table written out, from the top row's two menus (selectionLayoutHtml.ts).
    for (const action of ['entry-pick-csv', 'entry-batch', 'entry-export-csv', 'entry-export-notes']) assert.equal(screen.querySelector(`[data-action="${action}"]`), null, `Rule: what brings recordings or numbers in is in Add, every export in Export, and nowhere else. ${action} is in the table's bar too. ${FIX}`);
    // The older switches of arrangement are gone: the switch at the top goes between the arrangements.
    for (const action of ['entry-view-table', 'entry-view-tiles', 'entry-trend', 'entry-maximize']) assert.equal(screen.querySelector(`[data-action="${action}"]`), null, `${action} is gone: its arrangement is a stop of the switch`);
    assert.ok(screen.querySelector('[data-entry-chips][data-cond="filters"]'), 'the filters\' chips are a condition of the row');
});

test('the order of the rows is a choice of the row: each column up and down, the one in effect chosen', () => {
    const html = sortOptionsHtml([{ id: 'name', label: 'File' }, { id: 'value', label: 'score' }], { column: 'value', descending: true });
    const dom = new JSDOM(`<select>${html}</select>`);
    const options = [...dom.window.document.querySelectorAll('option')];
    assert.deepEqual(options.map(option => [option.value, option.textContent]), [['name:up', 'File ↑'], ['name:down', 'File ↓'], ['value:up', 'score ↑'], ['value:down', 'score ↓']]);
    assert.deepEqual(options.filter(option => option.selected).map(option => option.value), ['value:down']);
});

test('the row says the arrangement on the screen, and its menu opens and closes', () => {
    const { document, screen } = screenOf();
    let stop: FolderStop = 'table';
    const conditions = createEntryConditions({ document, screen, stop: () => stop, filtersBrief: () => 'Filters 2' });
    assert.equal(screen.dataset.stop, 'table');
    stop = 'tiles';
    conditions.layout();
    assert.equal(screen.dataset.stop, 'tiles', `${RULE} ${FIX} layout`);
    assert.equal(conditions.closeMore(), false, 'a closed menu has nothing to close');
    conditions.openMore();
    assert.ok(conditions.moreOpen());
    assert.equal(conditions.closeMore(), true);
    assert.ok(!conditions.moreOpen());
    conditions.dispose();
});
