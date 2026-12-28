/**
 * The edges between the page's parts: the split of a row's two lanes dragged, every edge moved from the keyboard, and a
 * panel folded by a double click on its edge. (The rows' and the spectrum's heights dragged: heightResize.ts; the
 * list's width dragged: entry/sourcesPanel.ts.)
 */
import { eventTarget } from './domAdapter';
import { SPECTRUM_HEIGHT_MIN, TRACK_HEIGHT_MAX, TRACK_HEIGHT_MIN, WAVE_SHARE_MAX, WAVE_SHARE_MIN, type LayoutSettings } from './layoutSettings';
import { attachSeparatorKeys, type SeparatorRange } from './separatorKeys';

export interface PanelEdgesDeps {
    document: Document;
    /** The box the tracks' rows are in. */
    rows: HTMLElement;
    layout: Pick<LayoutSettings, 'trackHeight' | 'setTrackHeight' | 'waveShare' | 'setWaveShare' | 'persistWaveShare' | 'spectrumCollapsed' | 'spectrumMaximized' | 'spectrumOverlayHeight' | 'setSidebarCollapsed'>;
    foldSpectrum(fold: boolean): void;
    setSpectrumHeight(height: number): void;
    spectrumHeightMost(): number;
    /** The divider beside the pair view: its share, and how far it goes. */
    pair: { readonly split: number; setSplit(share: number): void; min: number; max: number };
    /** The list's width beside the figures. */
    list: { width(): SeparatorRange | null; setWidth(width: number): void };
}

export function attachPanelEdges(deps: PanelEdgesDeps): void {
    const { document, rows, layout } = deps;
    // Double-clicking a panel's resize edge folds it, the shortcut for its toggle button.
    document.addEventListener('dblclick', function (e) {
        const target = eventTarget(e);
        if (!target || typeof target.closest !== 'function') {
            return;
        }
        if (target.closest('[data-action="spectrum-height-drag"]')) {
            deps.foldSpectrum(!layout.spectrumCollapsed);
        }
        else if (target.closest('#tree-resizer')) {
            layout.setSidebarCollapsed(true);
        }
    });
    // The split between a lane's waveform and spectrogram: one share for every lane, kept across sessions.
    let splitDrag: { startY: number; startShare: number } | null = null;
    rows.addEventListener('pointerdown', function (e) {
        const target = eventTarget(e);
        if (e.button !== 0 || !target || typeof target.closest !== 'function' || !target.closest('.track-split')) return;
        splitDrag = { startY: e.clientY, startShare: layout.waveShare };
        document.body.classList.add('is-split-resizing');
        e.preventDefault();
    });
    document.addEventListener('pointermove', function (e) {
        if (!splitDrag) return;
        layout.setWaveShare(splitDrag.startShare + (e.clientY - splitDrag.startY) / layout.trackHeight, false);
    });
    const endSplitDrag = function () {
        if (!splitDrag) return;
        splitDrag = null;
        document.body.classList.remove('is-split-resizing');
        layout.persistWaveShare();
        separatorKeys.sync();
    };
    document.addEventListener('pointerup', endSplitDrag);
    document.addEventListener('pointercancel', endSplitDrag);
    // The resize edges from the keyboard: a focused edge moves with the arrows, and says its value.
    const separatorKeys = attachSeparatorKeys(document, {
        range(handle) {
            const action = handle.getAttribute('data-action');
            if (action === 'track-height-drag') return { now: layout.trackHeight, min: TRACK_HEIGHT_MIN, max: TRACK_HEIGHT_MAX, step: 8 };
            if (action === 'spectrum-height-drag') return layout.spectrumCollapsed || layout.spectrumMaximized ? null : { now: layout.spectrumOverlayHeight, min: SPECTRUM_HEIGHT_MIN, max: deps.spectrumHeightMost(), step: 8 };
            if (action === 'track-split-drag') return { now: layout.waveShare * 100, min: WAVE_SHARE_MIN * 100, max: WAVE_SHARE_MAX * 100, step: 5 };
            if (action === 'pair-divider-drag') return { now: deps.pair.split * 100, min: deps.pair.min * 100, max: deps.pair.max * 100, step: 5 };
            return handle.id === 'tree-resizer' ? deps.list.width() : null;
        },
        set(handle, value) {
            const action = handle.getAttribute('data-action');
            if (action === 'track-height-drag') layout.setTrackHeight(value);
            else if (action === 'spectrum-height-drag') deps.setSpectrumHeight(value);
            else if (action === 'track-split-drag') layout.setWaveShare(value / 100, true);
            else if (action === 'pair-divider-drag') deps.pair.setSplit(value / 100);
            else deps.list.setWidth(value);
        },
        growKey(handle) {
            const action = handle.getAttribute('data-action');
            return action === 'spectrum-height-drag' ? 'ArrowUp' : action === 'track-height-drag' || action === 'track-split-drag' ? 'ArrowDown' : 'ArrowRight';
        },
    });
}
