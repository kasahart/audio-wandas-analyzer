import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hintAttr } from './hintFooter';
import { panelToggleHtml, type PanelCollapseStrings } from './panelCollapse';
import { sampleSetsFor, type SamplesOffered } from '../../../shared/samples/sampleSet';
import { sampleSetText, type SampleSetStrings } from '../../../shared/samples/sampleSetText';
import { exportGroupsHtml } from './toolbarHtml';

export interface SelectionLayoutParts {
    rootPath: string;
    isEmpty?: boolean;
    /** Nor is any other file listed: the list itself is not shown. */
    listsNothing?: boolean;
    sidebarCollapsed?: boolean;
    /** The page is too narrow for the list beside the figures: it opens over them. */
    listOver?: boolean;
    resultsPaneHtml: string;
    python?: { text: string; tooltip: string; warning: boolean };
    /**
     * The host can record from a microphone: a "● Record" button beside the file buttons. Its hint says where a take
     * goes when it is stopped: the browser version downloads it, VS Code saves it into the folder (#886).
     */
    record?: 'downloads' | 'saves';
    /** The host opens sample sets: once something is listed, another is opened from Add ▾. */
    samples?: SamplesOffered;
}

export type SelectionLayoutStrings = UiStrings & SampleSetStrings & PanelCollapseStrings;

/** Until the panel lists something there is no "another" folder to open. */
export function selectionFolderButton(listed: boolean, strings: SelectionLayoutStrings): { text: string; hint: string } {
    return listed
        ? { text: strings.btnOpenAnotherFolder, hint: strings.hintOpenFolder }
        : { text: strings.btnOpenFolder, hint: strings.hintBrowserOpenFolder };
}

/** One menu of the top row: its name, and its groups under it. */
const topMenuHtml = (id: string, name: string, hint: string, groups: string): string =>
    '    <details class="tb-menu" id="' + id + '"><summary class="tb-btn"' + hintAttr(hint) + '>' + escapeHtml(name) + ' ▾</summary><div class="tb-menu-popover">' + groups + '</div></details>';

/** Everything that brings something in, in one menu: files, another folder, the CSV of values for the recordings, a sample set. */
function addMenuHtml(parts: SelectionLayoutParts, folder: { text: string; hint: string }, strings: SelectionLayoutStrings): string {
    const item = (action: string, text: string, hint: string): string => '<button type="button" class="tb-btn" ' + action + hintAttr(hint) + '>' + text + '</button>';
    const samples = parts.samples ? '<div class="tb-menu-group" role="group" aria-label="' + escapeHtml(strings.samplesMenu) + '"><span class="tb-menu-head">' + escapeHtml(strings.samplesMenu) + '</span>'
        + sampleSetsFor(parts.samples).map(set => { const words = sampleSetText(set.id, strings); return item('data-action="open-samples" data-sample-set="' + escapeHtml(set.id) + '"', escapeHtml(words.tag + ' · ' + words.title), words.text); }).join('') + '</div>' : '';
    return topMenuHtml('add-menu', strings.addMenu, strings.hintAddMenu, '<div class="tb-menu-group">'
        + item('data-action="open-file"', escapeHtml(strings.btnOpenFile), strings.hintOpenFile)
        + item('data-action="open-folder"', escapeHtml(folder.text), folder.hint)
        + '<span class="tb-entry-only">' + item('data-action="entry-pick-csv"', '<span data-entry-source>' + escapeHtml(strings.dsPickCsv) + '</span>', strings.hintPickCsv) + '</span>'
        + '</div>' + samples);
}

const exportMenuHtml = (strings: SelectionLayoutStrings): string => topMenuHtml('export-menu', strings.toolbarExportLabel, strings.hintExportMenu, exportGroupsHtml(strings));

/** The menu of the comparisons kept under a name (compare/keptComparisons.ts fills it, and shows it once a folder is listed). */
export const KEPT_MENU_ID = 'kept-menu';
const keptMenuHtml = (strings: SelectionLayoutStrings): string => '    <details class="tb-menu" id="' + KEPT_MENU_ID + '" hidden><summary class="tb-btn"' + hintAttr(strings.hintKeptMenu) + '>' + escapeHtml(strings.keptMenu) + ' ▾</summary><div class="tb-menu-popover" data-menu-stays></div></details>';

export function selectionLayoutHtml(parts: SelectionLayoutParts, strings: SelectionLayoutStrings): string {
    const python = parts.python;
    const folder = selectionFolderButton(Boolean(parts.rootPath) || !parts.isEmpty, strings);
    const pythonButton = python
        ? '    <button class="tb-btn' + (python.warning ? ' is-warning' : '') + '" id="selection-python-environment" data-action="select-python-environment"' + hintAttr(python.tooltip) + '>' + escapeHtml(python.text) + '</button>'
        : '';
    const layoutClasses = [parts.isEmpty ? 'is-empty' : '', parts.listsNothing ? 'lists-nothing' : '', parts.sidebarCollapsed ? 'sidebar-collapsed' : '', parts.listOver ? 'list-over' : ''].filter(Boolean).join(' ');
    return '<div id="directory-selection-layout"' + (layoutClasses ? ' class="' + layoutClasses + '"' : '') + '>'
        + '  <div id="selection-toolbar">'
        // Shown while the list is out of sight: folded, or in a page too narrow for it beside the figures (D02).
        + '    <button class="tb-btn" id="selection-list-button" data-action="toggle-selection-sidebar" aria-controls="selection-sidebar" aria-expanded="' + String(!parts.sidebarCollapsed) + '"' + hintAttr(strings.hintExpandSidebar) + '></button>'
        + addMenuHtml(parts, folder, strings)
        + (parts.record ? '    <button class="tb-btn" data-action="record-audio"' + hintAttr(parts.record === 'saves' ? strings.hintRecordSaved : strings.hintRecord) + ' aria-pressed="false">' + escapeHtml(strings.btnRecord) + '</button>' : '')
        + exportMenuHtml(strings)
        + keptMenuHtml(strings)
        + pythonButton
        + '  </div>'
        // Files asked for that are no tracks (the browser version's limit, a file not read), until its ✕. (No live region: the host's status line reads the failure out.)
        + '  <div id="left-out-note" hidden><div></div><button type="button" class="tb-btn" data-action="left-out-room"' + hintAttr(strings.looseMakeRoomHint) + ' hidden></button><button type="button" class="sample-note-close" data-action="left-out-close" aria-label="' + escapeHtml(strings.sampleNoteClose) + '"' + hintAttr(strings.sampleNoteClose) + '>✕</button></div>'
        // What a sample set just opened shows, or what to do next in it, in one line over every arrangement (sampleNote.ts).
        + '  <div id="sample-note" hidden><div role="status"><span class="sample-note-label">' + escapeHtml(strings.sampleNoteLabel) + '</span> <span class="sample-note-text"></span></div>'
        + '<button type="button" class="tb-btn" data-action="sample-answer" hidden>' + escapeHtml(strings.sampleTourAnswer) + '</button>'
        + '<button type="button" class="sample-note-close" data-action="sample-note-close" aria-label="' + escapeHtml(strings.sampleNoteClose) + '"' + hintAttr(strings.sampleNoteClose) + '>✕</button></div>'
        + '  <div id="selection-body">'
        + '    <div id="selection-sidebar">'
        + '      ' + panelToggleHtml('sidebar', Boolean(parts.sidebarCollapsed), strings)
        // The entry table sits here (entryRuntime mounts it); maximized, the same table covers the window.
        + '      <div id="entry-dock" data-empty-hint="' + escapeHtml(strings.selectionEmptyHint) + '"></div>'
        + '    </div>'
        + '    <div id="selection-list-scrim" data-action="toggle-selection-sidebar"></div>'
        + '    <div class="tree-resizer" id="tree-resizer"' + hintAttr(strings.hintTreeResizer) + ' role="separator" tabindex="0" aria-orientation="vertical" aria-label="' + escapeHtml(strings.ariaResizeSidebar) + '"></div>'
        + '    <div id="selection-results-pane">'
        + parts.resultsPaneHtml
        + '    </div>'
        + '  </div>'
        + '</div>';
}
