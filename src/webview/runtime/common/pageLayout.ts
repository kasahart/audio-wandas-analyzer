/**
 * The page follows its layout (layoutSettings.ts): the list beside the figures folded, the spectrum below folded,
 * maximized or of another height. The settings hold the values; this sets the elements by them and has the views
 * they change drawn again.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { clampHeight } from './heightResize';
import { setHint } from './hintFooter';
import { SPECTRUM_HEIGHT_MAX, SPECTRUM_HEIGHT_MIN, type LayoutChange, type LayoutSettings } from './layoutSettings';
import { syncPanelToggle, syncSpectrumMaximize } from './panelCollapse';

/** The tracks keep this much of the pane however tall the spectrum is made. */
export const TRACKS_MIN_VISIBLE = 120;

export interface PageLayoutDeps {
    document: Document;
    window: Window;
    strings: UiStrings;
    layout: LayoutSettings;
    redraw(): void;
    /** The spectra at the cursor are asked for again. */
    askAtCursor(when: 'immediate'): void;
    spectrumZoomed(): void;
    /** The lines of the rows that follow the cursor, the analysis window's band among them. */
    redrawCursorLines(): void;
    syncPlayback(): void;
    touchPlaysChanged(): void;
    listFolded(): void;
}

export interface PageLayout {
    /** The page set by a layout change. */
    follow(this: void, change: LayoutChange): void;
    /** Whether the help or a popover is open over the page: Esc closes that first. */
    covered(this: void): boolean;
    /** The spectrum's header says how to open it while it is folded. */
    syncSpectrumHeader(this: void): void;
    /** The height the spectrum's plot is drawn at. */
    spectrumHeight(this: void): number;
    spectrumHeightMost(this: void): number;
    setSpectrumHeight(this: void, value: number): void;
    /** The spectrum's plot at the height it is drawn at. */
    fitSpectrum(this: void): void;
}

export function createPageLayout(deps: PageLayoutDeps): PageLayout {
    const { document, window, strings, layout } = deps;
    /** The DOM and the views follow each layout change. */
    function follow(change: LayoutChange): void {
        switch (change) {
            case 'track-height':
                deps.spectrumZoomed();
                deps.syncPlayback();
                deps.redraw();
                deps.askAtCursor('immediate');
                return;
            case 'spectrum-height':
                deps.spectrumZoomed();
                fitSpectrum();
                deps.askAtCursor('immediate');
                return;
            case 'wave-share':
                deps.redraw();
                return;
            case 'touch-plays':
                deps.touchPlaysChanged();
                return;
            case 'stack-spectrograms':
                return;
            case 'sidebar-collapsed': {
                const next = layout.sidebarCollapsed;
                if (next) deps.listFolded();
                const selectionLayout = document.getElementById('directory-selection-layout');
                selectionLayout?.classList.toggle('sidebar-collapsed', next);
                selectionLayout?.classList.toggle('list-over', !layout.listBeside);
                document.getElementById('selection-list-button')?.setAttribute('aria-expanded', String(!next));
                const button = selectionLayout?.querySelector<HTMLElement>('#selection-sidebar [data-action="toggle-selection-sidebar"]');
                if (button) {
                    syncPanelToggle(button, 'sidebar', next, strings);
                }
                return;
            }
            case 'spectrum-collapsed': {
                const next = layout.spectrumCollapsed;
                const section = document.getElementById('spectrum-section');
                section?.classList.toggle('is-collapsed', next);
                const button = section?.querySelector<HTMLElement>('[data-action="toggle-spectrum-panel"]');
                if (button) {
                    syncPanelToggle(button, 'spectrum', next, strings);
                }
                syncSpectrumHeader();
                // The waveforms' analysis window band folds and comes back with the panel: the rows' layers of
                // lines that follow the cursor are drawn again.
                deps.redrawCursorLines();
                if (!next) {
                    deps.askAtCursor('immediate');
                }
                return;
            }
            case 'spectrum-maximized': {
                const next = layout.spectrumMaximized;
                const section = document.getElementById('spectrum-section');
                section?.classList.toggle('is-maximized', next);
                section?.parentElement?.classList.toggle('spectrum-maximized', next);
                const button = section?.querySelector<HTMLElement>('[data-action="toggle-spectrum-maximize"]');
                if (button) {
                    syncSpectrumMaximize(button, next, strings);
                }
                // Leaving maximize puts back the height the user set before.
                fitSpectrum();
                deps.redraw();
                deps.askAtCursor('immediate');
                return;
            }
        }
    }
    // Esc restores a maximized spectrum unless it is closing a popover or the help first.
    function covered(): boolean {
        return Array.from(document.querySelectorAll<HTMLElement>('#help-overlay, #spec-settings-popover, [id$="range-popover"]'))
            .some(function (el) { return !el.hidden && el.getClientRects().length > 0; });
    }
    // A folded spectrum is only its header, so the whole header is the way back.
    function syncSpectrumHeader(): void {
        const header = document.getElementById('spectrum-section-header');
        if (!header) {
            return;
        }
        if (layout.spectrumCollapsed) {
            setHint(header, strings.hintExpandSpectrum);
        }
        else {
            header.removeAttribute('data-hint');
            header.removeAttribute('aria-description');
        }
    }
    /** Maximized, the plot fills whatever its wrap gets from the flex layout; otherwise it keeps the height the user set. */
    function spectrumHeight(): number {
        const wrap = layout.spectrumMaximized ? document.getElementById('spectrum-overlay-wrap') : null;
        if (!wrap || !wrap.clientHeight) {
            return layout.spectrumOverlayHeight;
        }
        const style = window.getComputedStyle(wrap);
        const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
        const header = document.getElementById('spectrum-overlay-header')?.offsetHeight ?? 0;
        return Math.max(SPECTRUM_HEIGHT_MIN, wrap.clientHeight - padding - header);
    }
    /** The pane's height less everything but the tracks and the plot itself, so it holds even when the tracks were squeezed to nothing. */
    function spectrumHeightMost(): number {
        const section = document.getElementById('spectrum-section');
        const pane = section?.parentElement;
        const canvas = document.getElementById('spectrum-overlay-plot');
        if (!section || !pane || !pane.clientHeight || !canvas) {
            return SPECTRUM_HEIGHT_MAX;
        }
        let others = section.offsetHeight - canvas.offsetHeight;
        Array.from(pane.children).forEach(function (child) {
            if (child !== section && child.id !== 'tracks-wrapper') {
                others += (child as HTMLElement).offsetHeight;
            }
        });
        return clampHeight(pane.clientHeight - others - TRACKS_MIN_VISIBLE, SPECTRUM_HEIGHT_MIN, SPECTRUM_HEIGHT_MAX);
    }
    function fitSpectrum(): void {
        const canvas = document.getElementById('spectrum-overlay-plot');
        const height = spectrumHeight() + 'px';
        if (canvas && canvas.style.height !== height) {
            canvas.style.height = height;
        }
    }
    function setSpectrumHeight(value: number): void {
        // An unchanged height still has its canvas follow the maximized pane.
        if (!layout.setSpectrumHeight(value, spectrumHeightMost())) {
            fitSpectrum();
        }
    }
    return { follow, covered, syncSpectrumHeader, spectrumHeight, spectrumHeightMost, setSpectrumHeight, fitSpectrum };
}
