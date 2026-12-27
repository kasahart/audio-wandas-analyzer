import type { UiStrings } from '../../shared/i18n/strings';
import { escapeHtml } from '../../shared/utils/webviewEscaping';
import { hintAttr } from './hintFooter';
import { panelToggleHtml, type PanelCollapseStrings } from './panelCollapse';
import { sampleSetsFor, type SamplesOffered } from '../../shared/samples/sampleSet';
import { sampleSetText, type SampleSetStrings } from '../../shared/samples/sampleSetText';

export interface SelectionLayoutParts {
    rootPath: string;
    isEmpty?: boolean;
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
    /** The host opens sample sets (the browser): once something is listed, a menu beside the file buttons opens another. */
    samples?: SamplesOffered;
}

export type SelectionLayoutStrings = Pick<UiStrings,
    | 'selectionEmptyHint' | 'btnOpenFile' | 'btnOpenFolder' | 'btnOpenAnotherFolder'
    | 'hintOpenFile' | 'hintOpenFolder' | 'hintBrowserOpenFolder' | 'hintTreeResizer' | 'ariaResizeSidebar'
    | 'btnRecord' | 'hintRecord' | 'hintRecordSaved' | 'samplesMenu' | 'sampleStartHere'> & SampleSetStrings & PanelCollapseStrings;

/** Until the panel lists something there is no "another" folder to open. */
export function selectionFolderButton(listed: boolean, strings: SelectionLayoutStrings): { text: string; hint: string } {
    return listed
        ? { text: strings.btnOpenAnotherFolder, hint: strings.hintOpenFolder }
        : { text: strings.btnOpenFolder, hint: strings.hintBrowserOpenFolder };
}

/** The sample sets the host offers, as a menu: the empty view lists them, and this opens another later. */
function sampleSetsMenuHtml(offered: SamplesOffered, strings: SelectionLayoutStrings): string {
    const items = sampleSetsFor(offered).map(set => {
        const words = sampleSetText(set.id, strings);
        return '<button type="button" class="tb-btn" data-action="open-samples" data-sample-set="' + escapeHtml(set.id) + '">' + escapeHtml(words.tag + ' · ' + words.title) + '</button>';
    }).join('');
    return '<details class="sample-sets-menu" id="sample-sets-menu"><summary class="tb-btn">' + escapeHtml(strings.samplesMenu) + ' ▾</summary><div class="sample-sets-pop">' + items + '</div></details>';
}

export function selectionLayoutHtml(parts: SelectionLayoutParts, strings: SelectionLayoutStrings): string {
    const python = parts.python;
    const folder = selectionFolderButton(Boolean(parts.rootPath) || !parts.isEmpty, strings);
    const pythonButton = python
        ? '    <button class="tb-btn' + (python.warning ? ' is-warning' : '') + '" id="selection-python-environment" data-action="select-python-environment"' + hintAttr(python.tooltip) + '>' + escapeHtml(python.text) + '</button>'
        : '';
    const layoutClasses = [parts.isEmpty ? 'is-empty' : '', parts.sidebarCollapsed ? 'sidebar-collapsed' : '', parts.listOver ? 'list-over' : ''].filter(Boolean).join(' ');
    return '<div id="directory-selection-layout"' + (layoutClasses ? ' class="' + layoutClasses + '"' : '') + '>'
        + '  <div id="selection-toolbar">'
        // Shown while the list is out of sight: folded, or in a page too narrow for it beside the figures (D02).
        + '    <button class="tb-btn" id="selection-list-button" data-action="toggle-selection-sidebar" aria-controls="selection-sidebar" aria-expanded="' + String(!parts.sidebarCollapsed) + '"' + hintAttr(strings.hintExpandSidebar) + '></button>'
        + '    <button class="tb-btn" data-action="open-file"' + hintAttr(strings.hintOpenFile) + '>' + escapeHtml(strings.btnOpenFile) + '</button>'
        + '    <button class="tb-btn" data-action="open-folder"' + hintAttr(folder.hint) + '>' + escapeHtml(folder.text) + '</button>'
        + (parts.record ? '    <button class="tb-btn" data-action="record-audio"' + hintAttr(parts.record === 'saves' ? strings.hintRecordSaved : strings.hintRecord) + ' aria-pressed="false">' + escapeHtml(strings.btnRecord) + '</button>' : '')
        + (parts.samples ? sampleSetsMenuHtml(parts.samples, strings) : '')
        + pythonButton
        + '  </div>'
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
