/**
 * The side panel of a page that lists recordings: the panel the entry table stands in, folded, opened over the figures
 * or beside them and widened by its edge, and the row over it that adds recordings (files, a folder, samples, a
 * recording) and names the Python in use. What the table lists is entryRuntime.ts's, which files are chosen
 * selectionSync.ts's.
 */
import { isCondition } from '../../../shared/dataset/conditions';
import { SAMPLE_SET_IDS, START_SET, type SampleSetId } from '../../../shared/samples/sampleSet';
import type { UiStrings } from '../../../shared/i18n/strings';
import type { PythonEnvironmentState } from '../common/types';
import { eventTarget, requiredElementById } from '../common/domAdapter';
import { setHint } from '../common/hintFooter';
import type { LayoutSettings } from '../common/layoutSettings';
import { buildPythonButtonText, buildPythonTooltip } from '../common/pythonEnvironmentLabels';
import { selectionFolderButton, selectionLayoutHtml } from '../common/selectionLayoutHtml';
import type { SelectionSync } from '../common/selectionSync';
import { attachExclusiveMenus, attachToolbarActions } from '../common/toolbarEvents';

export interface SourcesPanelDeps {
    window: Window;
    document: Document;
    strings: UiStrings;
    layout: Pick<LayoutSettings, 'sidebarCollapsed' | 'listBeside' | 'setSidebarCollapsed'>;
    selection: Pick<SelectionSync, 'rootLabel' | 'listedCount' | 'listsNothing' | 'paths' | 'readProgress'>;
    /** The Python in use; null: the host offers no picker of one. */
    python: PythonEnvironmentState | null;
    /** What a take becomes, and where a sample set is made; undefined: the host has none. */
    records: 'downloads' | 'saves' | undefined;
    samples: 'browser' | 'all' | undefined;
    /** The host's own start prompt, where nothing is listed yet. */
    emptyMessage: string | undefined;
    slots(): readonly (string | null)[];
    /** A chosen file is read, so its track is there. */
    ready: (filePath: string) => boolean;
    toolbarAction: (action: string) => void;
    openSamples(set: SampleSetId): void;
    pickCsv(): void;
    record(): void;
    /** The table over the whole window, as an edge let go far out makes it. */
    maximize(): void;
    /** The list asks which the base is: it is not folded over that. */
    asksBase(): boolean;
}

/** A list over the figures folds this long after a press in it: as long as the second click of a double click may take to come (Windows: 500 ms). */
const FOLD_MS = 500;

export function createSourcesPanel(deps: SourcesPanelDeps) {
    const { document, window, strings, layout, selection } = deps;
    let python = deps.python;
    /** The list open over the figures opened by itself (offer), and was not folded since. */
    let offered = false;
    let folding: ReturnType<typeof setTimeout> | undefined;
    // The list's width beside the figures (docs/design-spec.md, D02).
    const WIDTH_MIN = 240;
    const WIDTH_MAX = 400;
    /** A drag may go on past the widest, up to this much from the window's other side: that is how the table is opened over the window. */
    const WIDTH_SPARE = 80;
    /** Widened past this share of the window (by a drag or by the keys), the side panel's table is maximized instead. */
    const MAXIMIZE_SHARE = 0.6;
    const maximizes = (width: number): boolean => width > window.innerWidth * MAXIMIZE_SHARE;
    const pythonWords = (of: PythonEnvironmentState): { text: string; tooltip: string; warning: boolean } => {
        const warning = of.status === 'warning';
        return { text: buildPythonButtonText(of.pythonCommand, warning), tooltip: buildPythonTooltip(of.pythonCommand, of.tooltip), warning };
    };
    /** How many of the files chosen are read. (None while packages are missing: a file that failed for it counts as read otherwise.) */
    function progress(): { read: number; total: number } {
        const { read, total } = selection.readProgress(deps.ready);
        return { read: python?.packagesMissing ? 0 : read, total };
    }
    // A host with nothing listed yet shows its own start prompt where the tracks will appear.
    // Files chosen and not read yet (the host reading them, the browser build's Python starting): the tracks are on
    // their way, so the hint is not to choose them (#853).
    function emptyText(): string {
        const { read, total } = progress();
        if (read < total && python?.packagesMissing) return strings.analysisPythonNotReady;
        if (read < total) return strings.tracksReading.replace('{done}', String(read)).replace('{n}', String(total));
        // (A condition compared has no track of its own.)
        if (deps.slots().some(key => key !== null && isCondition(key))) return strings.emptyConditions;
        return selection.listedCount || !deps.emptyMessage ? strings.emptyNoTracks : deps.emptyMessage;
    }
    function layoutHtml(resultsPaneHtml: string): string {
        return selectionLayoutHtml({
            rootPath: selection.rootLabel,
            isEmpty: !selection.listedCount,
            listsNothing: selection.listsNothing,
            sidebarCollapsed: layout.sidebarCollapsed,
            listOver: !layout.listBeside,
            resultsPaneHtml,
            record: deps.records,
            samples: deps.samples,
            python: python ? pythonWords(python) : undefined,
        }, strings);
    }
    function foldSoon(): void {
        clearTimeout(folding);
        folding = setTimeout(() => {
            folding = undefined;
            if (layout.listBeside || layout.sidebarCollapsed) return;
            layout.setSidebarCollapsed(true);
            document.getElementById('selection-list-button')?.focus();
        }, FOLD_MS);
    }
    function attach() {
        const selectionLayout = document.getElementById('directory-selection-layout');
        if (!selectionLayout) {
            return;
        }
        countListed();
        // Add ▾ and Export ▾ close like the other menus: a press outside, Esc, or one of their items used.
        attachExclusiveMenus(document.getElementById('selection-toolbar'));
        attachToolbarActions(document.getElementById('export-menu'), { onAction: deps.toolbarAction });
        // (A second press begun in time ends in the list too, not on the figure under it.)
        const list = document.getElementById('selection-sidebar');
        list?.addEventListener('pointerdown', () => { if (folding !== undefined) foldSoon(); });
        // (Another thing done in the list, as ＋ on a second row, keeps it open. Heard first: a row pressed asks for the fold again.)
        list?.addEventListener('click', event => {
            // (Used by hand, it is not folded over what comes of it: more can be chosen one after the other.)
            offered = false;
            if (event.detail > 1) return;
            clearTimeout(folding);
            folding = undefined;
        }, true);
        selectionLayout.addEventListener('click', function (event) {
            const target = eventTarget(event)?.closest?.('[data-action]');
            const action = target?.getAttribute('data-action');
            if (action) {
                act(action, target?.getAttribute('data-sample-set') ?? undefined);
            }
        });
        // The side panel's edge widens the entry table in it; let go past 60 % of the window, the table is maximized
        // and the panel keeps the width it had.
        const resizer = document.getElementById('tree-resizer');
        const sidebar = document.getElementById('selection-sidebar');
        if (!resizer || !sidebar) {
            return;
        }
        let startX = 0, startWidth = 0, dragging = false;
        const move = function (event: PointerEvent) {
            if (dragging) sidebar.style.width = Math.max(WIDTH_MIN, Math.min(window.innerWidth - WIDTH_SPARE, startWidth + event.clientX - startX)) + 'px';
        };
        const up = function () {
            dragging = false;
            resizer.classList.remove('is-dragging');
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            document.removeEventListener('pointercancel', up);
            if (maximizes(sidebar.getBoundingClientRect().width)) {
                sidebar.style.width = startWidth + 'px';
                deps.maximize();
            } else if (sidebar.getBoundingClientRect().width > WIDTH_MAX) {
                sidebar.style.width = WIDTH_MAX + 'px';
            }
        };
        resizer.addEventListener('pointerdown', function (event) {
            if (event.button !== 0) return;
            dragging = true;
            startX = event.clientX;
            startWidth = sidebar.getBoundingClientRect().width;
            resizer.classList.add('is-dragging');
            document.addEventListener('pointermove', move);
            document.addEventListener('pointerup', up);
            document.addEventListener('pointercancel', up);
            event.preventDefault();
        });
    }
    function act(action: string, sampleSet?: string) {
        if (action === 'open-file' || action === 'open-folder' || action === 'select-python-environment') {
            deps.toolbarAction(action);
            return true;
        }
        if (action === 'open-samples') {
            const set = SAMPLE_SET_IDS.find(id => id === sampleSet) ?? START_SET;
            deps.openSamples(set);
            return true;
        }
        if (action === 'entry-pick-csv') {
            deps.pickCsv();
            return true;
        }
        if (action === 'record-audio') {
            deps.record();
            return true;
        }
        if (action === 'toggle-selection-sidebar') {
            layout.setSidebarCollapsed(!layout.sidebarCollapsed);
            // The button pressed goes with what it did: the focus stands on the one that takes it back.
            document.querySelector<HTMLElement>(layout.sidebarCollapsed ? '#selection-list-button' : '#selection-sidebar > .panel-toggle')?.focus();
            return true;
        }
        return false;
    }
    /** Files listed and none shown yet: on a page too narrow for the list beside the figures it opens over them, as there is nothing else to do. */
    function offer() {
        if (layout.listBeside || !layout.sidebarCollapsed || !selection.listedCount || selection.paths.length) return;
        layout.setSidebarCollapsed(false);
        offered = true;
    }
    /** The button that shows the folded list says how many recordings it lists. */
    function countListed() {
        const button = document.getElementById('selection-list-button');
        if (button) button.textContent = strings.selectionListButton.replace('{n}', String(selection.listedCount));
    }
    /** The Python buttons (over the list and in the toolbar) name the Python in use. */
    function showPython(next: PythonEnvironmentState): void {
        if (python) python = next;
        const { text, tooltip, warning } = pythonWords(next);
        for (const id of ['selection-python-environment', 'toolbar-python-environment']) {
            const button = document.getElementById(id);
            if (!button) continue;
            button.textContent = text;
            setHint(button, tooltip);
            button.classList.toggle('is-warning', warning);
        }
        sayEmpty();
    }
    function sayEmpty(): void {
        const empty = document.querySelector('#empty-state p');
        if (empty) empty.textContent = emptyText();
    }

    return {
        emptyText, sayEmpty, progress, layoutHtml, attach, act, offer, countListed, showPython,
        /** Another folder is listed, or more files: the row over the list and the words where no track is follow. `first`: there was nothing to offer until now. */
        listed(first = false): void {
            const folderButton = requiredElementById(document, 'selection-toolbar').querySelector<HTMLElement>('[data-action="open-folder"]');
            if (folderButton) {
                const folder = selectionFolderButton(Boolean(selection.rootLabel) || selection.listedCount > 0, strings);
                folderButton.textContent = folder.text;
                setHint(folderButton, folder.hint);
            }
            const layoutClasses = requiredElementById(document, 'directory-selection-layout').classList;
            layoutClasses.toggle('is-empty', !selection.listedCount);
            layoutClasses.toggle('lists-nothing', selection.listsNothing);
            sayEmpty();
            countListed();
            if (first) offer();
        },
        /** The list was folded, or opened by hand. */
        folded(): void { offered = false; },
        /** Tracks are there now: the list opened by itself would cover them. */
        shown(): void { if (offered && !layout.listBeside && !deps.asksBase()) layout.setSidebarCollapsed(true); },
        /**
         * One was pressed: a list over the figures gives them their place back, once a double click on the row could have come
         * (its second click is the row's too). Unfolded where the list has something to ask.
         */
        fold(folded: boolean): void {
            clearTimeout(folding);
            folding = undefined;
            if (!folded) { if (layout.sidebarCollapsed) layout.setSidebarCollapsed(false); return; }
            if (layout.listBeside || layout.sidebarCollapsed) return;
            foldSoon();
        },
        /** The edge from the keyboard: the width now and how far it goes. */
        width(): { now: number; min: number; max: number; step: number } | null {
            const sidebar = document.getElementById('selection-sidebar');
            return sidebar ? { now: sidebar.getBoundingClientRect().width, min: WIDTH_MIN, max: window.innerWidth - WIDTH_SPARE, step: 16 } : null;
        },
        setWidth(width: number): void {
            // As a drag let go past 60 %: the table is maximized and the panel keeps the width it had.
            const sidebar = document.getElementById('selection-sidebar');
            if (sidebar && maximizes(width)) deps.maximize();
            else if (sidebar) sidebar.style.width = Math.min(WIDTH_MAX, width) + 'px';
        },
    };
}
