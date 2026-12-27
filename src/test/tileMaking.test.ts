import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { TileBuildStatus, TilePlanResult } from '../shared/protocol/generated/backendProtocolSchema';
import type { TileBuildRequestMessage } from '../shared/protocol/tileMessages';
import { createTileMaking, tilePlanText } from '../webview/runtime/tiles/tileMaking';

const FIX = 'Fix: src/webview/runtime/tiles/tileMaking.ts';
const STR = getStrings('en');
const plan = (more: Partial<TilePlanResult> = {}): TilePlanResult => ({ kept: 2, todo: 3, absent: 0, secondsPerTile: null, jobs: 2, ...more });
const status = (more: Partial<TileBuildStatus> = {}): TileBuildStatus => ({ buildId: 'b', total: 3, done: 0, failed: 0, running: true, stopped: false, failure: '', ...more });

test('the count says what is made, what is left and, once timed, about how long it takes', () => {
    assert.equal(tilePlanText(STR, plan()), 'Pictures made: 2 of 5 · 3 to make', FIX);
    // 3 pictures over min(2 processes, 3) at 40 s each: 60 s.
    assert.equal(tilePlanText(STR, plan({ secondsPerTile: 40 })), 'Pictures made: 2 of 5 · 3 to make · about 60 s', FIX);
    assert.equal(tilePlanText(STR, plan({ todo: 0, kept: 5, absent: 1 })), 'Every tile\'s picture is made (5) · 1 files not found', FIX);
});

/** The line over a stand-in host: what it asks, and the timers it sets, run by hand. */
function line(tiles = [{ filePath: '/f/a.wav', channel: 0 }, { filePath: '/f/b.wav', channel: 1 }]) {
    const dom = new JSDOM('<!doctype html><body><div data-tiles-make hidden><span data-tiles-make-state></span><button data-action="entry-tiles-make" hidden></button><button data-action="entry-tiles-make-stop" hidden></button></div></body>');
    const box = dom.window.document.querySelector<HTMLElement>('[data-tiles-make]')!;
    const posted: TileBuildRequestMessage[] = [];
    const timers = new Map<number, () => void>();
    let next = 0;
    const making = createTileMaking({
        box, strings: STR, post: message => posted.push(message), tiles: () => tiles, scale: () => 'log',
        setTimeout: (run) => { timers.set(++next, run); return next; }, clearTimeout: id => { timers.delete(id); },
    });
    const answer = (value: unknown): Promise<void> => {
        const asked = posted[posted.length - 1];
        making.receive({ type: 'tile-build-result', requestId: asked.requestId, value: value as never });
        return new Promise(resolve => setTimeout(resolve, 0));
    };
    const tick = (): void => { const due = [...timers.values()]; timers.clear(); for (const run of due) run(); };
    const click = (action: string): void => { box.querySelector<HTMLElement>(`[data-action="${action}"]`)!.click(); };
    /** Opened with no making of this panel running: the host's status says none, then the tiles are counted. */
    const opened = async (): Promise<void> => { making.open(); await answer({}); };
    return { making, posted, answer, tick, click, box, timers, opened };
}

test('opened, the line counts the view\'s tiles; Make the rest starts, counts on, and the count is asked again at the end', async () => {
    const l = line();
    await l.opened();
    assert.equal(l.box.hidden, false, FIX);
    assert.deepEqual(l.posted.slice(1).map(message => [message.op, message.tiles, message.scale]), [['plan', [{ file: '/f/a.wav', channel: 0 }, { file: '/f/b.wav', channel: 1 }], 'log']], FIX);
    await l.answer(plan());
    assert.deepEqual(l.making.inspect(), { shown: true, state: 'Pictures made: 2 of 5 · 3 to make', canMake: true, making: false }, FIX);

    l.click('entry-tiles-make');
    assert.equal(l.posted[l.posted.length - 1].op, 'start', FIX);
    await l.answer(status());
    assert.deepEqual(l.making.inspect(), { shown: true, state: 'Making pictures 0 / 3', canMake: false, making: true }, `${FIX}: while it runs, the count and Stop`);
    assert.equal(l.box.querySelector<HTMLElement>('[data-action="entry-tiles-make-stop"]')!.hidden, false, FIX);
    l.tick();
    assert.equal(l.posted[l.posted.length - 1].op, 'status', FIX);
    await l.answer({ build: status({ done: 3, failed: 1, running: false }) });
    assert.equal(l.posted[l.posted.length - 1].op, 'plan', `${FIX}: counted again when it ends`);
    await l.answer(plan({ kept: 4, todo: 1 }));
    assert.deepEqual(l.making.inspect(), { shown: true, state: '1 could not be made · Pictures made: 4 of 5 · 1 to make', canMake: true, making: false }, FIX);
});

test('Stop ends the making and says how far it got; closing the tiles stops it too', async () => {
    const l = line();
    await l.opened();
    await l.answer(plan());
    l.click('entry-tiles-make');
    await l.answer(status({ done: 1 }));
    l.click('entry-tiles-make-stop');
    assert.equal(l.posted[l.posted.length - 1].op, 'stop', FIX);
    await l.answer({ build: status({ done: 2, running: false, stopped: true }) });
    await l.answer(plan({ kept: 4, todo: 1 }));
    assert.equal(l.making.inspect().state, 'Stopped at 2 / 3. The pictures made are kept. · Pictures made: 4 of 5 · 1 to make', FIX);

    l.click('entry-tiles-make');
    await l.answer(status());
    const before = l.posted.length;
    l.making.close();
    assert.deepEqual(l.posted.slice(before).map(message => message.op), ['stop'], `${FIX}: the tiles closed stop the making`);
    assert.equal(l.box.hidden, true, FIX);
    assert.equal(l.timers.size, 0, `${FIX}: nothing is followed once closed`);
});

test('the count is asked again only when the tiles may be others, once for several redraws; other settings stop a making', async () => {
    const tiles = [{ filePath: '/f/a.wav', channel: 0 }];
    const l = line(tiles);
    await l.opened();
    await l.answer(plan());
    l.making.tilesChanged();
    assert.equal(l.timers.size, 0, `${FIX}: the same tiles are not counted again`);
    tiles.push({ filePath: '/f/b.wav', channel: 0 });
    l.making.tilesChanged();
    l.making.tilesChanged();
    const before = l.posted.length;
    l.tick();
    assert.deepEqual(l.posted.slice(before).map(message => message.op), ['plan'], FIX);
    await l.answer(plan());
    l.click('entry-tiles-make');
    await l.answer(status());
    const started = l.posted.length;
    l.making.settingsChanged();
    assert.deepEqual(l.posted.slice(started).map(message => message.op), ['stop'], `${FIX}: pictures of the old settings are not made on`);
});

test('the pictures of the tiles on screen, made as they are shown, are in the count: it is asked again once they have come', async () => {
    const hint = `Rule: the line says how many tiles have a picture now, also when the count was asked before the screen's pictures were made. ${FIX} picturesCame()`;
    const l = line();
    await l.opened();
    await l.answer(plan({ kept: 0, todo: 5 }));
    assert.equal(l.making.inspect().state, 'Pictures made: 0 of 5 · 5 to make', FIX);
    l.making.picturesCame();
    l.making.picturesCame();
    const before = l.posted.length;
    l.tick();
    assert.deepEqual(l.posted.slice(before).map(message => message.op), ['plan'], hint);
    // Pictures that come while the count is on its way may not be in it.
    l.making.picturesCame();
    await l.answer(plan({ kept: 4, todo: 1 }));
    l.tick();
    assert.equal(l.posted.length, before + 2, hint);
    await l.answer(plan({ kept: 5, todo: 0 }));
    assert.deepEqual(l.making.inspect(), { shown: true, state: 'Every tile\'s picture is made (5)', canMake: false, making: false }, hint);

    // Every tile has its picture: one shown again after a scroll is no reason to count a whole folder.
    l.making.picturesCame();
    assert.equal(l.timers.size, 0, FIX);
    l.making.close();
    l.making.picturesCame();
    assert.equal(l.timers.size, 0, `${FIX}: closed, nothing is counted`);
});

test('a count that fails says why and offers nothing to make', async () => {
    const l = line();
    await l.opened();
    const asked = l.posted[1];
    l.making.receive({ type: 'tile-build-result', requestId: asked.requestId, error: STR.tilesNoStore });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(l.making.inspect(), { shown: true, state: STR.tilesNoStore, canMake: false, making: false }, FIX);
});

test('a change in the middle of the list is counted again; a Stop answered after the tiles closed follows nothing', async () => {
    const tiles = [{ filePath: '/f/a.wav', channel: 0 }, { filePath: '/f/b.wav', channel: 0 }, { filePath: '/f/c.wav', channel: 0 }];
    const l = line(tiles);
    await l.opened();
    await l.answer(plan());
    tiles[1] = { filePath: '/f/d.wav', channel: 0 };
    l.making.tilesChanged();
    assert.equal(l.timers.size, 1, `${FIX}: signature() names every tile, not only the length and both ends`);
    l.tick();
    await l.answer(plan());

    l.click('entry-tiles-make');
    await l.answer(status());
    l.click('entry-tiles-make-stop');
    l.making.close();
    const after = l.posted.length;
    await l.answer({ build: status({ done: 1, running: true }) });
    assert.equal(l.timers.size, 0, `${FIX}: a stop's answer after the view closed starts no following`);
    assert.equal(l.posted.length, after, FIX);
    assert.equal(l.making.inspect().making, false, FIX);
});

test('a start refused keeps Make the rest to press again; a host that knows no making any more is counted afresh', async () => {
    const l = line();
    await l.opened();
    await l.answer(plan());
    l.click('entry-tiles-make');
    const asked = l.posted[l.posted.length - 1];
    l.making.receive({ type: 'tile-build-result', requestId: asked.requestId, error: 'The rest of the tiles are already being made' });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(l.making.inspect(), { shown: true, state: 'The rest of the tiles are already being made', canMake: true, making: false }, FIX);

    l.click('entry-tiles-make');
    await l.answer(status());
    l.tick();
    await l.answer({});
    assert.equal(l.posted[l.posted.length - 1].op, 'plan', `${FIX}: a status with no making ends the following and counts again`);
    assert.equal(l.making.inspect().making, false, FIX);
});

test('opened while this panel\'s making still runs (the page made afresh), the line follows it: its count and Stop, and other settings stop it', async () => {
    const l = line();
    l.making.open();
    assert.equal(l.posted[0].op, 'status', `${FIX}: open() asks first whether a making of this panel runs`);
    await l.answer({ build: status({ done: 1 }) });
    assert.deepEqual(l.making.inspect(), { shown: true, state: 'Making pictures 1 / 3', canMake: false, making: true }, FIX);
    const before = l.posted.length;
    l.making.settingsChanged();
    assert.deepEqual(l.posted.slice(before).map(message => message.op), ['stop'], `${FIX}: the followed making is this page's to stop`);
});

test('closed or given other settings while asking whether a making runs, the line stops it and follows nothing', async () => {
    for (const leave of ['close', 'settings'] as const) {
        const l = line();
        l.making.open();
        if (leave === 'close') l.making.close(); else l.making.settingsChanged();
        assert.deepEqual(l.posted.map(message => message.op), ['status', 'stop'], `${FIX}: a making found later is stopped (${leave})`);
        l.making.receive({ type: 'tile-build-result', requestId: l.posted[0].requestId, value: { build: status({ done: 1 }) } as never });
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.equal(l.making.inspect().making, false, `${FIX}: the old making's status is not followed (${leave})`);
    }
});

test('tiles drawn while the line asks whether a making runs do not drop its answer: a running making is still followed', async () => {
    const tiles = [{ filePath: '/f/a.wav', channel: 0 }];
    const l = line(tiles);
    l.making.open();
    tiles.push({ filePath: '/f/b.wav', channel: 0 });
    l.making.tilesChanged();
    l.tick();
    assert.deepEqual(l.posted.map(message => message.op), ['status'], `${FIX}: no count while the opening status is asked`);
    await l.answer({ build: status({ done: 1 }) });
    assert.equal(l.making.inspect().making, true, FIX);
    l.making.close();
    assert.equal(l.posted[l.posted.length - 1].op, 'stop', `${FIX}: the followed making is stopped on close`);
});
