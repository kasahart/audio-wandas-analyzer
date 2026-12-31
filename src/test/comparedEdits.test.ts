/** What is compared, changed outside the step bar, as one edit of its ↶ ↷ (#1487): when a gesture is over, and which are none. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createComparedEdits } from '../webview/runtime/compare/comparedEdits';
import { createComparisonState } from '../webview/state/comparison';
import type { WholeSnapshot } from '../webview/runtime/steps/stepBar';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { lineKeys } from './helpers/lineKeys';

const FIX = 'Fix: src/webview/runtime/compare/comparedEdits.ts';

function setup() {
    const comparison = createComparisonState(), window = new EventTarget(), noted: string[] = [];
    const page = { moving: false, time: 0, forgotten: 0 };
    let waiting: { run: () => void; at: number } | null = null;
    const edits = createComparedEdits({
        window: Object.assign(window, {
            setTimeout: (run: () => void, ms: number) => { waiting = { run, at: page.time + ms }; return 1; }, clearTimeout: () => { waiting = null; }, performance: { now: () => page.time },
        }),
        strings: { editRegion: 'region' }, comparison, moving: () => page.moving,
        changed: before => ((before as unknown as { slots: string }).slots === comparison.slots().join() ? null : { beside: before, what: ['recordings'] }),
        stage: () => ({ whole: {
            whole: () => undefined, wholeLast: () => false, undoWhole: () => undefined, forget: () => { page.forgotten += 1; },
            snapshot: () => ({ recipe: {} as RecipeDocument, region: comparison.region(), beside: { slots: comparison.slots().join() } }),
            noticed: (before: WholeSnapshot, what) => { noted.push(`${(before.beside as { slots: string }).slots} ${what}`); return () => { noted.pop(); return true; }; },
        } }),
    });
    const pass = (ms: number): void => {
        const end = page.time + ms;
        while (waiting && waiting.at <= end) { const { run, at } = waiting; waiting = null; page.time = at; run(); }
        page.time = end;
    };
    const press = (type: string, more: object): void => { window.dispatchEvent(Object.assign(new Event(type), more)); };
    return { comparison, edits, noted, page, pass, press, compare: (...slots: (string | null)[]) => comparison.setSlots(lineKeys(...slots)) };
}

test('what one gesture changes is one edit, from the page before its first change; the next gesture is another at once', () => {
    const { comparison, noted, pass, press, compare, edits } = setup();
    compare('/a', '/b');
    comparison.setRegion({ start: 0, end: 1 });
    assert.deepEqual([noted, edits.pending()], [[], true]);
    pass(300);
    assert.deepEqual([noted, edits.pending()], [[',,, region, recordings'], false], FIX);
    compare('/a', '/c');
    press('mousedown', { detail: 1 });
    compare('/a', '/d');
    press('keydown', { repeat: false });
    assert.deepEqual(noted.slice(1), ['/a,/b recordings', '/a,/c recordings'], FIX);
    // Changed and back within the gesture: nothing to undo.
    compare('/a', '/e');
    compare('/a', '/d');
    pass(300);
    assert.equal(noted.length, 3);
});

test('a drag is one edit once it is let go, however long it lasts, and a run of keys is one', () => {
    const { comparison, noted, pass, press, compare, page } = setup();
    compare('/b');
    comparison.changing(true);
    pass(2000);
    press('keydown', { repeat: false });
    assert.deepEqual(noted, [], 'not let go yet');
    comparison.changing();
    pass(300);
    assert.equal(noted.length, 1);
    page.moving = true;
    for (const end of [1, 2, 3]) { comparison.setRegion({ start: 0, end }); pass(400); }
    assert.equal(noted.length, 1);
    page.moving = false;
    pass(300);
    assert.equal(noted.length, 2, FIX);
});

test('what a double click takes back is no edit; the same done later is one', () => {
    const { noted, pass, press, compare } = setup();
    compare('/a');
    pass(300);
    compare('/a', '/b');
    press('mousedown', { detail: 2 });
    compare('/a');
    pass(300);
    assert.equal(noted.length, 1);
    // A slow one, whose first press was an edit by then.
    compare('/a', '/b');
    pass(300);
    assert.equal(noted.length, 2);
    compare('/a');
    pass(300);
    assert.equal(noted.length, 1, FIX);
    compare('/a', '/b');
    pass(1000);
    compare('/a');
    pass(300);
    assert.equal(noted.length, 3);
});

test('what the app changes by itself is no edit, and another folder leaves none to undo', () => {
    const { comparison, noted, pass, compare, edits, page } = setup();
    comparison.quietly(() => { compare('/a', '/b'); comparison.setRegion({ start: 0, end: 1 }); });
    pass(300);
    assert.deepEqual(noted, []);
    compare('/a', '/c');
    edits.forget();
    pass(300);
    assert.deepEqual([noted, page.forgotten], [[], 1]);
    edits.dispose();
});
