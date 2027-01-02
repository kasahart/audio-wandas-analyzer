import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { isNewPath } from './helpers/newPath';
import test from 'node:test';

/**
 * R7, R13: every plot answers the pointer and the keys from one place, the shared plot gestures: the listeners in
 * trackPointerEvents.ts, which plotInteraction.ts builds every plot's hover, ← / → step, + / − / R zoom, box zoom, Alt+ and
 * Shift+drag, wheel, double-click and click (a press that stayed put: the `tap` option) on. No other webview module
 * listens for pointer, click or key events of its own for a plot, and none attaches those listeners but
 * plotInteraction.ts: a plot that needs another gesture gets an option there, for every plot.
 *
 * A module that listens for those events for something that is not a plot (a resize edge, a popover, a chip, a button) is in
 * NOT_PLOTS with each event it listens to and why. The list only shrinks: an event a module no longer listens to fails
 * until it is taken off, and a new one fails until it is put on with its reason.
 */
const webview = path.resolve(__dirname, '..', '..', 'src', 'webview');

/** The shared plot gestures themselves. */
const SHARED: Record<string, string> = {
    'runtime/common/trackPointerEvents.ts': 'the plots\' pointer listeners and their ← / → key context',
    // Moved to shell/ so the old plots and the Figure share it.
    'shell/keyRouter.ts': 'the one window key listener every key context goes through',
    'runtime/common/plotInteraction.ts': 'the click a drag (a box zoom) ends with is not passed on: a plot\'s own click is its `tap`',
};

/**
 * Each listener of a module that is not a plot, as `receiver:event` (the expression it is added on, and the event), one
 * entry per listener: a new listener fails until it is put on with its reason, even for an event the module already
 * listens to on something else, so a plot's own click or double-click cannot hide behind another element's.
 * `*:event` is an event named in a loop over names (`for (const type of [...]) view.addEventListener(type, ...)`).
 */
const NOT_PLOTS: Record<string, { sites: readonly string[]; why: string }> = {
    'runtime/entry/distributionRow.ts': { sites: ['tray:pointerdown', 'tray:pointermove', 'tray:pointerup', 'tray:pointercancel', 'tray:wheel', 'button:mousedown'], why: 'the row of recordings under the distribution (#1536): a flick, a press on a picture and the wheel go along it; its pictures have no axis and no readout, and the distribution over it keeps its own gestures (figure.ts scrubs)' },
    'runtime/common/sampleTour.ts': { sites: ['document:click'], why: 'the button for the frequency axis\'s scale pressed: the sample\'s line says what is next (#1586); no plot' },
    'runtime/playback/bandMissed.ts': { sites: ['note.querySelector(\'button\')?:click'], why: 'Band off, beside the words on a frequency the band leaves out (#1580): a button in the readout\'s row, no plot' },
    'runtime/common/pressedSettings.ts': { sites: ['document.querySelector(\'[data-entry-conds][data-action="frequency-scale"]\')?:click'], why: 'a press on the tiles\' button for the frequency axis\'s scale (a button, no plot)' },
    'runtime/common/globalKeyboardEvents.ts': { sites: ['view:pointerdown', 'view:pointerup'], why: 'a press or a release anywhere with Alt held only sends a key that does nothing, so VS Code does not take Alt for its menu bar (#1206); it takes no event from a plot' },
    'shell/rangePopover.ts': { sites: ['element:click', 'element:click', 'applyButton:click', 'autoButton:click', 'closeButton:click', 'doc:mousedown'], why: 'a press outside the axis range popover closes it; its scale buttons (Shared / Log / Linear, #882), its choice buttons (the tiles\' time fit, #962), Apply, Auto and close buttons' },
    'runtime/findings/pageFindings.ts': { sites: ['panel.button:click', 'panel.strip:click', 'document:click'], why: 'the buttons of the folder\'s findings (#1412): a strip of words over the page, no plot; and Write a finding in Compare\'s first line (a button, #1531)' },
    'runtime/findings/findingsPanel.ts': { sites: ["part('[data-finding-form]'):keydown"], why: 'the field a finding is written in (#1531): text, no plot' },
    'runtime/comparisonRuntime.ts': { sites: ['document.getElementById(\'spectrum-section-header\')?:click'], why: 'the folded spectrum header' },
    'runtime/tracks/trackRowsBox.ts': { sites: ['btn:click'], why: 'the Python setup button over a row that could not be analysed' },
    'runtime/common/panelEdges.ts': { sites: ['document:dblclick', 'rows:pointerdown', 'document:pointermove', 'document:pointerup', 'document:pointercancel'], why: 'a panel edge double-clicked to fold it (target.closest of the edge), the waveform/spectrogram split (.track-split) dragged' },
    'runtime/tracks/trackRowEvents.ts': { sites: ['rows:focusin', 'rows:pointerdown'], why: 'a track pressed or focused being the recording chosen (its row is picked in the table; no gesture of a plot is taken)' },
    'runtime/compare/comparedEdits.ts': { sites: ['window:mousedown', 'window:keydown'], why: 'another gesture begun anywhere ends the edit before it for ↶ (#1487); it takes no event from a plot' },
    'runtime/arrange/arrangeTravel.ts': { sites: ['window:pointerdown', '*:wheel'], why: 'the recordings on their way between two arrangements: a press or the wheel ends the motion at once and goes on to what it was meant for, and a press on a button is remembered as what may have changed the arrangement (no plot: the layer takes no input)' },
    'runtime/compare/aheadPictures.ts': { sites: ['*:pointerdown', '*:pointerup', '*:wheel'], why: 'the small pictures drawn while the page is at rest: a press, a key or the wheel anywhere only puts that off; it acts on nothing and takes no event from a plot' },
    'runtime/compare/filterCurve.ts': { sites: ['made:pointerdown', 'made:pointermove', 'made:pointerup', 'made:pointercancel', 'made:blur'], why: 'the handles at a filter\'s cutoffs (#1435): controls that lie over the plot, each taking the pointer pressed on itself; the plot under them keeps its own gestures everywhere else' },
    'runtime/compare/stageTable.ts': { sites: ['button:click'], why: 'the button that opens and closes the table under the figure (a button, no plot)' },
    'runtime/compare/keptComparisons.ts': { sites: ["own.querySelector('summary')?:click", 'box:click', 'box:keydown'], why: 'the menu of the comparisons kept under a name (#1479): its buttons and name fields, no plot' },
    'runtime/compare/focusWindow.ts': { sites: ['host:pointermove', 'host:pointerleave'], why: 'the small window over the comparison (#1543) keeps out of the pointer\'s way, and goes as the pointer leaves the figure it lies over; what is read and pressed is the Figure\'s own' },
    'runtime/compare/stageStack.ts': { sites: ['document:pointerdown'], why: 'the small menus of the row over the two spectrograms laid over one another (which recording to lay over, how to read it): a press outside one closes it (the picture itself is a Figure\'s)' },
    'runtime/common/bottomControls.ts': { sites: ['element:click', 'document:pointerdown'], why: 'the bar of controls over the footer: a press on one of its buttons, and a press outside its Details menu closes the menu (no plot: it draws no data)' },
    'runtime/arrange/arrangeSwitch.ts': { sites: ['element:mousedown', 'element:click', 'group:pointerdown', 'group:pointermove', 'group:pointerup', 'group:pointercancel'], why: 'the switch at the top: a press on a stop\'s name (it keeps the focus where it was, so Space plays), and the plate under the chosen one dragged sideways to a stop (no plot: it draws no data)' },
    'runtime/tiles/tilePanel.ts': { sites: ['screen:click', 'box:pointerdown', 'box:dblclick', 'largeBox?:dblclick', 'largeBox?:pointerdown'], why: 'the [Table | Tiles] switch, a double click on a tile\'s frequency axis (or the larger view\'s axes) opening the screen\'s range field (a tile\'s own knows only its own picture), a double click on a tile\'s picture opening the larger view, a press in the larger view giving the keys back to the tiles\' list (a press let go there plays that recording, as on its tile), and a press on a tile picking it as the table picks a row and giving the tiles\' list the keyboard focus, whose keys are the table\'s for the picked tile (a tile\'s picture itself is a Figure\'s, with the Figure\'s own pointer gestures and no keys: FigureOptions.keys)' },
    'runtime/tiles/tileMaking.ts': { sites: ['box:click'], why: 'the tile view\'s line of making the rest: its Make the rest and Stop buttons (no plot)' },
    'runtime/trend/trendPanel.ts': { sites: ['screen:click'], why: 'the trend view\'s chip, its Update and Stop buttons, its band switch and the rows of its list (the lanes themselves are a Figure\'s)' },
    'runtime/entry/entryRuntime.ts': { sites: ['query(\'.entry-bar\'):dblclick', 'screen:click', 'document:mouseover', 'document:pointerdown', 'screen:dragover', 'screen:drop'], why: 'the entry table\'s rows and bar (double-click a row or the bar, a row lights its lane, a press outside its popovers, the screen\'s buttons and menus, files dropped on the screen)' },
    'runtime/common/helpOverlay.ts': { sites: ['openButton:mousedown', 'openButton:click', 'overlay:click'], why: 'the help button keeps the focus where it was; it opens the help, and its backdrop or × closes it' },
    'runtime/common/hintFooter.ts': { sites: ['doc:mousemove', 'doc:mouseover', 'doc:mouseout', 'root:focusin', 'root:focusout'], why: 'the footer names what is under the pointer (data-hint), on every element, and a focused Tracks row\'s keys' },
    'runtime/common/wholeHint.ts': { sites: ['doc:mousemove', '*:pointerdown', '*:wheel'], why: 'the whole of a hint its line cuts is shown while the pointer rests, over any element, and goes at a move, a press or a scroll; it acts on nothing else and takes no event from a plot' },
    'runtime/tracks/offsetInlineEditor.ts': { sites: ['input:keydown', 'input:blur', 'wrapper:mousedown', 'wrapper:click'], why: 'the track offset\'s text field: a click opens it, a double click\'s second press (the browser\'s detail 2) takes that back and resets the offset' },
    'runtime/compare/pairSpectrumPanel.ts': { sites: ['divider?:pointerdown', 'this.doc:pointermove', 'this.doc:pointerup', 'this.doc:pointercancel'], why: 'the divider between the power spectrum and the pair view dragged' },
    'runtime/entry/sourcesPanel.ts': { sites: ['list?:pointerdown', 'list?:click', 'selectionLayout:click', 'resizer:pointerdown', 'document:pointermove', 'document:pointerup', 'document:pointercancel'], why: 'the list of recordings (a second press in it puts off its folding, another one keeps it open), the buttons over it, and the side panel\'s edge dragged' },
    'runtime/entry/roleChip.ts': { sites: ['root:click', 'root:keydown', 'root:pointerdown'], why: 'a role chip\'s menu' },
    'runtime/common/separatorKeys.ts': { sites: ['document:focusin'], why: 'a focused resize edge says its value' },
    'runtime/tracks/spectrogramSettingsPopover.ts': { sites: ['field(\'spec-reset\'):click', 'field(\'spec-apply\'):click', 'document:click'], why: 'a lane\'s spectrogram settings: its gear button, Reset and Apply, a click outside closes it' },
    'runtime/web/staticDialogs.ts': { sites: ['document:pointerdown', 'made:click'], why: 'a press outside a dialog of the browser build closes it; its buttons' },
    'runtime/web/staticFooter.ts': { sites: ['window:pointerdown'], why: 'a press outside the browser build\'s about popover closes it' },
    'runtime/web/staticHost.ts': { sites: ['target:dragover', 'target:dragleave', 'target:drop'], why: 'files dropped on the browser build\'s page' },
    'runtime/common/sampleOpening.ts': { sites: ['*:pointerdown', '*:wheel'], why: 'a sample set\'s opening (#1015) only notes that the user pressed, scrolled or typed, anywhere, to stop setting the view; it acts on nothing and takes no event from a plot' },
    'runtime/recording/recordingSession.ts': { sites: ['*:click'], why: 'the recording bar\'s Stop and Cancel buttons' },
    'runtime/steps/stepBar.ts': { sites: ['element:click', 'element:keydown', 'document:pointerdown'], why: 'the step bar\'s chips, menu and forms' },
    'runtime/steps/stepGestures.ts': { sites: ['element:pointerdown', 'element:dragstart', 'element:dragover', 'element:dragleave', 'element:drop', 'element:dragend', '*:pointerup', 'element:pointerdown', 'element:dragstart', 'view:pointercancel', 'view:blur', 'element:keydown', 'view:keyup'], why: 'a step chip held to show the chain without it, or dragged to reorder the chain, and that the bar is not drawn anew meanwhile, nor under a press on one of its buttons (with the pointer or Space)' },
    'runtime/common/toolbarEvents.ts': {
        sites: ['container:click', 'toolbar:click', 'toolbar.ownerDocument:pointerdown', 'surface:pointerdown', 'doc:pointerdown', 'win:pointerdown', 'doc:pointermove', 'win:pointermove', 'doc:pointerup', 'win:pointerup', 'win:pointercancel'],
        why: 'the toolbar\'s buttons and menus, and the height edges dragged',
    },
    'runtime/tracks/frameControlsBox.ts': { sites: ['box:mousedown'], why: 'the handle beside the frame pressed (a button; the drag from there is the row\'s Figure\'s: grabFrame)' },
    'runtime/tracks/trackLaneActions.ts': { sites: ['wrapper:click', 'wrapper:click', 'wrapper.ownerDocument:pointerdown'], why: 'a lane\'s buttons and time offset menu; a press outside the menu closes it' },
    'runtime/tracks/trackReorderDrag.ts': { sites: ['wrap:dragstart', 'wrap:dragover', 'wrap:drop', 'wrap:dragend'], why: 'a lane\'s header dragged to reorder the tracks' },
    'runtime/compare/trackStageMode.ts': { sites: ['document:pointerdown', 'root:click', 'document:click'], why: 'the comparison\'s buttons (layout, Δ, play, the base group\'s scan and info) and a lane\'s event marks (▶, ×, ↺); a press outside the open 「表示」 choices closes them' },
};

/**
 * The key contexts (keyRouter layers) outside the shared plot gestures, each with what it takes keys for. Only
 * trackPointerEvents.ts adds the 'plot' layer, and with it + / − / R over a plot zoom that plot (plotInteraction.ts,
 * the same on every plot). A context that zooms with + / − / R too says what in `offPlots`: only its view's shared
 * window, with the pointer on no plot (the plot layer comes first and takes the keys over one).
 */
const KEY_CONTEXTS: Record<string, { layers: readonly string[]; why: string; offPlots?: string }> = {
    'shell/rangePopover.ts': { layers: ['popover'], why: 'Esc closes the axis range popover, Enter in a field applies it' },
    'runtime/tracks/pageKeys.ts': { layers: ['entry', 'lanes', 'step-bar', 'widget'], why: 'Esc closes the recordings\' list open over the figures, and leaves the maximized spectrum; the lanes\' shortcuts (shortcuts.ts) run here; the arrow keys and Delete on the focused handle beside the frame (a button, no plot) move the frame or take it away; Esc takes back a sound being made before it closes the table or the comparison' },
    'runtime/common/bottomControls.ts': { layers: ['widget'], why: 'the bar of controls over the footer: A switches the region and the band listened through, in every arrangement; Esc closes its Details menu, and Space or Enter on one of its focused controls is that control\'s own press' },
    'runtime/arrange/arrangeTravel.ts': { layers: ['help'], why: 'sees every key first and takes none: a key ends a motion between two arrangements, and Enter or Esc may start one' },
    'runtime/arrange/arrangeSwitch.ts': { layers: ['widget'], why: 'the switch at the top: [ and ] go to the neighbouring arrangement, and the arrow keys choose on a focused stop' },
    'runtime/entry/entryRuntime.ts': { layers: ['entry'], why: 'the entry table\'s keys (Esc closes its innermost popover, form or list)' },
    'runtime/common/globalKeyboardEvents.ts': { layers: ['lanes'], why: 'the lanes\' cursor, playback and shortcut keys' },
    'runtime/common/helpOverlay.ts': { layers: ['help'], why: '? / F1 opens or closes the help; while open it keeps Tab and scrolls itself' },
    'runtime/common/separatorKeys.ts': { layers: ['widget'], why: 'a focused resize edge moved with the arrow keys' },
    'runtime/compare/filterCurve.ts': { layers: ['widget'], why: 'a focused handle at a filter\'s cutoff moved with the arrow keys and Page Up / Page Down; Esc puts it back, then closes the settings' },
    'runtime/tracks/trackLaneActions.ts': { layers: ['popover'], why: 'Esc closes a track\'s … menu' },
    'runtime/tracks/spectrogramSettingsPopover.ts': { layers: ['popover'], why: 'Esc closes a lane\'s spectrogram settings' },
    'runtime/web/staticDialogs.ts': { layers: ['popover'], why: 'Esc closes a dialog of the browser build, Enter accepts its field' },
    'runtime/web/staticFooter.ts': { layers: ['popover'], why: 'Esc closes the about popover' },
    'runtime/steps/stepBar.ts': { layers: ['step-bar'], why: 'the step bar\'s undo / redo (Ctrl+Z / Ctrl+Y)' },
    'runtime/common/toolbarEvents.ts': { layers: ['popover'], why: 'Esc closes a toolbar menu' },
    'runtime/compare/keptComparisons.ts': { layers: ['popover'], why: 'Enter and Esc in a name field of the kept comparisons\' menu' },
    'runtime/compare/focusWindow.ts': { layers: ['popover'], why: 'Esc takes the pin off the small window over the comparison, before the comparison itself' },
    'runtime/compare/stageStack.ts': { layers: ['popover'], why: 'Esc closes the open menu of the row over the two spectrograms, before the comparison' },
    'runtime/compare/trackStageMode.ts': { layers: ['stage', 'step-bar'], why: 'the comparison\'s keys: 1–3, B, D, Esc; Esc closes the open 「表示」 choices first', offPlots: 'the comparison\'s shared window' },
};

const EVENT_NAMES = '(?:(?:mouse|pointer|touch|gesture)[a-z]+|drag[a-z]*|drop|wheel|click|dblclick|auxclick|contextmenu|key(?:down|up|press)|focus(?:in|out)?|blur)';
const SITE = new RegExp(`\\.addEventListener\\(\\s*(['"\`])(${EVENT_NAMES})\\1`, 'g');
/**
 * A pointer event named anywhere else (a loop over names, `.onwheel =`) is listened to as well; one taken off
 * (removeEventListener) is not.
 */
const NAMED = /(['"`])((?:mouse|pointer|touch|gesture)[a-z]+|drag[a-z]*|drop|wheel|click|dblclick|auxclick|contextmenu)\1|\.on((?:mouse|pointer|touch|gesture)[a-z]+|drag[a-z]*|drop|wheel|click|dblclick|auxclick|contextmenu)\s*=/g;

function sources(dir: string, base = dir): string[] {
    return readdirSync(dir).flatMap(name => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return sources(full, base);
        const rel = path.relative(base, full).split(path.sep).join('/');
        // The new figure path's own code is held by its own rules (helpers/newPath.ts): the Figure's pointer and keys by
        // ESLint (rule C: only src/webview/figure/ takes them) and figureComponent.test.ts (its R13 cases, through the
        // page's one arbitration; its keys), not this scan of the old plots.
        return name.endsWith('.ts') && !isNewPath(`src/webview/${rel}`) ? [rel] : [];
    });
}

const read = (file: string): string => readFileSync(path.join(webview, file), 'utf8');

/** The expression a listener is added on: the member chain (calls and indexing whole) that ends at `dot`. */
function receiverBefore(source: string, dot: number): string {
    let index = dot - 1, depth = 0;
    for (; index >= 0; index--) {
        const char = source[index];
        if (char === ')' || char === ']') depth++;
        else if (char === '(' || char === '[') { if (depth === 0) break; depth--; }
        else if (depth === 0 && !/[\w$.!?]/.test(char)) break;
    }
    return source.slice(index + 1, dot).replace(/\s+/g, '');
}

/** Each pointer, key or drag listener a module's source adds, as `receiver:event` (`*:event` for one named elsewhere). */
function listenerSites(source: string): string[] {
    const put = source.replace(/removeEventListener\(\s*(['"`])[a-z]+\1/g, '');
    const sites = [...put.matchAll(SITE)].map(match => `${receiverBefore(put, match.index)}:${match[2]}`);
    const added = new Set(sites.map(site => site.slice(site.lastIndexOf(':') + 1)));
    const named = [...new Set([...put.matchAll(NAMED)].map(match => match[2] ?? match[3]))].filter(event => !added.has(event));
    return [...sites, ...named.map(event => `*:${event}`)];
}

/** The pointer and key events a module's source listens to. */
function listenedEvents(source: string): string[] {
    return [...new Set(listenerSites(source).map(site => site.slice(site.lastIndexOf(':') + 1)))];
}

const sorted = (items: readonly string[]): string[] => [...items].sort();

test('pointer events are found however they are listened to, and not where a listener is taken off', () => {
    assert.deepEqual(listenedEvents([
        "canvas.addEventListener('wheel', zoom);",
        "for (const type of ['pointerup', 'blur']) view.addEventListener(type, end);",
        'canvas.ondblclick = reset;',
        "canvas.removeEventListener('mousedown', press);",
        "canvas.addEventListener('click', pick);",
        "field.addEventListener('keydown', key);",
        'canvas.onclick = pick;',
        "canvas.addEventListener('touchstart', touch);",
        "canvas.addEventListener('auxclick', middle);",
        "canvas.addEventListener('contextmenu', menu);",
        "canvas.addEventListener('dragstart', drag);",
        "canvas.addEventListener('gesturechange', pinch);",
        "canvas.style.cursor = 'pointer';",
    ].join('\n')).sort(), ['auxclick', 'click', 'contextmenu', 'dblclick', 'dragstart', 'gesturechange', 'keydown', 'pointerup', 'touchstart', 'wheel']);
});

test('a listener is told apart by what it is added on: one more on a plot fails even where the module listens to that event elsewhere', () => {
    const source = "document.addEventListener('dblclick', fold);\ndocument.getElementById('spectrum-overlay-canvas')!.addEventListener('dblclick', zoom);\nthis.doc.addEventListener('pointerup', end);\nfield('spec-apply').addEventListener('click', apply);";
    assert.deepEqual(listenerSites(source), ['document:dblclick', 'document.getElementById(\'spectrum-overlay-canvas\')!:dblclick', 'this.doc:pointerup', 'field(\'spec-apply\'):click']);
    const allowed = ['document:dblclick', 'this.doc:pointerup', 'field(\'spec-apply\'):click'];
    assert.deepEqual(unlistedSites(listenerSites(source), allowed), ['document.getElementById(\'spectrum-overlay-canvas\')!:dblclick']);
    // A second listener of the same kind on the same thing is a new one too.
    assert.deepEqual(unlistedSites([...allowed, 'document:dblclick'], allowed), ['document:dblclick']);
});

/** The sites not in `allowed`, each allowed site taking one listener (a multiset difference). */
function unlistedSites(sites: readonly string[], allowed: readonly string[]): string[] {
    const left = [...allowed];
    return sites.filter(site => {
        const at = left.indexOf(site);
        if (at < 0) return true;
        left.splice(at, 1);
        return false;
    });
}

test('no webview module listens for pointer or key events of a plot outside the shared plot gestures, except those listed with why (R7, R13)', () => {
    const listening = new Map<string, string[]>();
    for (const file of sources(webview)) {
        const sites = listenerSites(read(file));
        if (sites.length) listening.set(file, sites);
    }
    const unlisted = [...listening].filter(([file]) => !SHARED[file]).flatMap(([file, sites]) => unlistedSites(sites, NOT_PLOTS[file]?.sites ?? []).map(site => `${file}: ${site}`));
    assert.deepEqual(unlisted, [], 'listens for a plot\'s pointer or keys outside the shared plot gestures (trackPointerEvents.ts, plotInteraction.ts): give the plot attachPlotInteraction, or list what it is with why in NOT_PLOTS');
    const stale = [...Object.keys(SHARED).filter(file => !listening.has(file)), ...Object.entries(NOT_PLOTS).flatMap(([file, { sites }]) => unlistedSites(sites, listening.get(file) ?? []).map(site => `${file}: ${site}`))];
    assert.deepEqual(stale, [], 'listens for it no more: take it off the list');
});

test('every key context outside the shared plot gestures is listed with what it takes keys for; + / − / R over a plot are the shared gestures, and one zooming too zooms its shared window only (R7, R13)', () => {
    const contexts = new Map<string, string[]>();
    for (const file of sources(webview)) {
        if (SHARED[file]) continue;
        const layers = [...read(file).matchAll(/\blayer:\s*'([a-z-]+)'/g)].map(match => match[1]);
        if (layers.length) contexts.set(file, sorted(layers));
    }
    assert.deepEqual(Object.fromEntries(contexts), Object.fromEntries(Object.entries(KEY_CONTEXTS).map(([file, { layers }]) => [file, sorted(layers)])), 'a key context not listed (or listed no more) in KEY_CONTEXTS');
    assert.ok(![...contexts.values()].some(layers => layers.includes('plot')), 'only the shared listeners add the plot layer');
    // The key zoom (+ / − / R) over a plot is the shared gestures' (trackPointerEvents.ts zoomKey); a context zooms
    // only its shared window, and never looks for the plot under the pointer itself.
    // (The lanes' shortcuts run the page's own actions: those are the toolbar's zoom buttons, in comparisonRuntime.ts.)
    const zooming = sources(webview).filter(file => !SHARED[file] && file !== 'runtime/common/shortcuts.ts' && /'zoom-(?:in|out|reset)'/.test(read(file)));
    assert.deepEqual(sorted(zooming), sorted(['runtime/comparisonRuntime.ts', ...Object.entries(KEY_CONTEXTS).filter(([, context]) => context.offPlots).map(([file]) => file)]), 'a key zoom outside the shared plot gestures');
    assert.deepEqual(sources(webview).filter(file => /zoomHovered/.test(read(file))), [], 'the plot under the pointer is zoomed by the shared gestures only');
    assert.match(read('runtime/common/trackPointerEvents.ts'), /zoomKeyAction\(e\.key\)/, 'the plot layer takes + / − / R over a plot');
});

test('every plot\'s gestures are built on plotInteraction.ts: the shared listeners are called from nowhere else, the plots\' ← / → context added nowhere else (R7, R13)', () => {
    const callers = sources(webview).filter(file => file !== 'runtime/common/trackPointerEvents.ts' && /\battachTrackPointerListeners\b/.test(read(file)));
    assert.deepEqual(callers, ['runtime/common/plotInteraction.ts'], 'builds a plot\'s gestures on the low-level listeners, not plotInteraction.ts');
    const plotKeys = sources(webview).filter(file => /layer:\s*'plot'/.test(read(file)));
    assert.deepEqual(plotKeys, ['runtime/common/trackPointerEvents.ts'], 'only the shared listeners step a plot\'s readout with the keys');
});

test('every plot that acts on a press that stayed put (plotInteraction\'s tap) acts at once, and a double click\'s second press takes it back, with no timer of its own or of the shared gestures: one arbitration for all (R13)', () => {
    // Every tap receiver, in each form it is written: a method `tap(plot, event, …) {`, a property `tap: (…) =>`, or a
    // handler `const tap = (…) =>`, with the body up to the next member.
    const pattern = /\btap\s*(?:\(\s*\w+\s*,\s*\w+[^)]*\)\s*\{|:\s*\(\s*\w+[^)]*\)\s*=>|=\s*\(\s*\w+[^,)]*,\s*\w+[^)]*\)[^{]*(?:\{|=>))/gu;
    const found = (text: string): number => [...text.matchAll(pattern)].length;
    // The forms are each found (the property form among them), and a plain word is not.
    assert.equal(found('tap(plot, event) {'), 1);
    assert.equal(found('tap: (_plot, e) => endLaneDrag(e, false, true),'), 1);
    assert.equal(found('const tap = (canvas: HTMLElement, event: MouseEvent): void => {'), 1);
    assert.equal(found('a tap on it'), 0);
    const taps = sources(webview).flatMap(file => {
        const text = read(file);
        return [...text.matchAll(pattern)].map(match => {
            // Its body: up to the first line indented no further than the tap itself.
            const lineStart = text.lastIndexOf('\n', match.index) + 1;
            const indent = /^ */u.exec(text.slice(lineStart))![0].length;
            const rest = text.slice(match.index);
            const end = rest.search(new RegExp(`\\n {0,${indent}}\\S`, 'u'));
            return { file, body: end < 0 ? rest : rest.slice(0, end) };
        });
    });
    const receivers = new Set(taps.map(item => item.file));
    // No screen hands the shared gestures a tap any more (the time ruler has none; a Figure's press is its own, through
    // the same arbitration): the rule holds whatever is given one again.
    void receivers;
    // The arbitration is plotInteraction's alone (docs/display-rules.md R13): a click acts at once, the second press of
    // the browser's double click (detail 2) takes back what its first did, and no one waits a click out with a timer,
    // so a double click slower than any wait can never leave a single click's selection.
    // The arbitration moved to figure/pressArbiter.ts: plotInteraction.ts and the Figure both use it.
    const shared = read('figure/pressArbiter.ts');
    assert.match(read('runtime/common/plotInteraction.ts'), /from '\.\.\/\.\.\/figure\/pressArbiter'/u, 'plotInteraction.ts arbitrates its presses through the page\'s one arbitration');
    const fix = 'Fix: a click acts at once in pressArbiter.ts clickReleased(), and the second press of a double click takes it back; never a wait (R13).';
    assert.match(shared, /if \(!first \|\| first\.at !== presses\.count\) return;\s*presses\.click = null;\s*first\.takeBack\(\);/u, `the second press of a double click takes back its first. ${fix}`);
    assert.match(shared, /const takeBack = typeof action === 'function' \? action\(\) : undefined;/u, `a tap acts at once. ${fix}`);
    assert.doesNotMatch(shared, /setTimeout|DOUBLE_CLICK_MS/u, `the shared gestures wait a click out. ${fix}`);
    for (const { file, body } of taps) assert.doesNotMatch(body, /setTimeout|DOUBLE_CLICK|CLICK_WAIT|\.detail/u, `${file}: a tap that waits out a double click, or tells its second press apart, itself (R13: a click acts at once)`);
});

/**
 * The clean-up promise of the shared gestures (docs/plot-layers.md): attachPlotInteraction, attachTrackPointerListeners
 * and a key router's `add` each return a disposer that takes off every listener they added. A caller that drops it
 * leaves listeners on the document and the window that nothing can take off, answering for a plot or a lane torn down.
 * So every call keeps it: assigned (`const off = …`, `this.detach = …`), returned (`return …`, an arrow's body),
 * pushed or passed on (`list.push(…)`), or one branch of a choice (`keyWindow ? … : …`).
 */
const DISPOSING_CALL = /\b(?:attachPlotInteraction|attachTrackPointerListeners)\s*\(|\b(?:keyRouterFor\([^()]*\)|router|keys)\s*\.\s*add\s*\(/g;

/** What comes before a call, with comments left out: the token that says whether its result is kept. */
function keptBy(source: string, at: number): string | null {
    const before = source.slice(0, at).replace(/\/\/[^\n]*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trimEnd();
    const token = /(=>|return|[=?:(,[])$/.exec(before);
    return token ? token[1] : null;
}

/** Each call of the three that drops its disposer, as `file:line`. */
function droppedDisposers(file: string, source: string): string[] {
    return [...source.matchAll(DISPOSING_CALL)]
        .filter(match => !/^\s*(?:export\s+)?function\b/.test(source.slice(source.lastIndexOf('\n', match.index) + 1, match.index)))
        .filter(match => keptBy(source, match.index) === null)
        .map(match => `${file}:${source.slice(0, match.index).split('\n').length}`);
}

test('the disposer check finds a call that drops its disposer, and passes one kept, returned or pushed', () => {
    assert.deepEqual(droppedDisposers('x.ts', [
        "attachPlotInteraction(surface, doc, '.plot', deps);",
        "    keyRouterFor(window).add({ layer: 'help', keydown });",
        "const off = attachPlotInteraction(surface, doc, '.plot', deps);",
        "this.detach = attachPlotInteraction(surface, doc, '.plot', deps);",
        "return attachTrackPointerListeners(surface, doc, keys, handlers);",
        "const gestures = (s: string): Off => attachPlotInteraction(root, doc, s, deps);",
        "holdForPage(keyRouterFor(window).add({ layer: 'lanes', keydown }));",
        "alsoTakeOff(keys.add({ layer: 'plot', keydown }));",
        "const off = view ? keyRouterFor(view).add(context) : () => undefined;",
        'export function attachTrackPointerListeners(surface: Surface): Off {',
    ].join('\n')), ['x.ts:1', 'x.ts:2']);
});

test('no caller drops the disposer of attachPlotInteraction, attachTrackPointerListeners or a key router\'s add: each is kept or returned (clean-up promise)', () => {
    const calls = sources(webview).flatMap(file => [...read(file).matchAll(DISPOSING_CALL)].map(() => file));
    // The check looks at every call there is: the plots' owners and the key contexts of the page.
    assert.ok(calls.length >= 15, `found only ${calls.length} calls`);
    assert.deepEqual(sources(webview).flatMap(file => droppedDisposers(file, read(file))), []);
});
