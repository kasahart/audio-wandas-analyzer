import type { SpectrogramSettings } from '../../../shared/analysis/analysisTypes';
import { runtimeIntlLocale } from '../../../shared/utils/format';

export interface LatestSpectrogramSnapshot {
    windowSize: number | null;
    overlapPercent: number | null;
    hopSize: number | null;
    dbMinApplied: number | null;
    dbMaxApplied: number | null;
    maxFrequencyHzApplied: number | null;
}

export function domSnapshotBase(document: Document) {
    return {
        hasToolbar: !!document.getElementById('toolbar'),
        toolbarActions: Array.from(document.querySelectorAll('#toolbar [data-action]')).map(function (el: Element) {
            return el.getAttribute('data-action');
        }).filter((action: string | null): action is string => !!action),
        trackRowCount: document.querySelectorAll('.track-row').length,
        audioElementCount: document.querySelectorAll('#audio-host audio').length,
        hasRulerCanvas: !!document.getElementById('ruler-canvas'),
        // The cursor spectrum's Figure draws on a canvas inside its plot.
        spectrumOverlayPresent: !!document.querySelector('#spectrum-overlay-plot canvas'),
        // The locale the page's Intl falls back to and its navigator.language: the E2E checks both are pinned (en-US).
        intlLocale: runtimeIntlLocale(),
        navigatorLanguage: document.defaultView?.navigator.language ?? null,
    };
}

function verticalExtent(doc: Document, id: string): { top: number; bottom: number } | null {
    const el = doc.getElementById(id);
    if (!el) {
        return null;
    }
    const rect = el.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
}

export function shellSnapshot(doc: Document, audioContextState: string | null) {
    // Every Figure has its own range popover (and the time axis one): the one open now is read, else the first.
    const popovers = Array.from(doc.querySelectorAll<HTMLElement>('[id$="-range-popover"]'));
    const popover = popovers.find(item => item.style.display === 'block') ?? popovers[0];
    return {
        hintFooterText: doc.getElementById('hint-footer')?.textContent ?? null,
        layout: {
            viewportHeight: doc.documentElement.clientHeight,
            tracksWrapper: verticalExtent(doc, 'tracks-wrapper'),
            spectrumSection: verticalExtent(doc, 'spectrum-section'),
            bottomControls: verticalExtent(doc, 'bottom-controls'),
            arrangeSwitch: verticalExtent(doc, 'arrange-switch'),
            footer: verticalExtent(doc, 'app-footer'),
        },
        waveformRangePopover: popover ? {
            open: popover.style.display === 'block',
            min: popover.querySelector<HTMLInputElement>('input[id$="-range-min"]')?.value ?? null,
            max: popover.querySelector<HTMLInputElement>('input[id$="-range-max"]')?.value ?? null,
        } : null,
        audioContextState,
        audio: Array.from(doc.querySelectorAll<HTMLAudioElement>('#audio-host audio')).map(function (audio) {
            return {
                trackId: audio.getAttribute('data-track-id'),
                crossOrigin: audio.crossOrigin,
                readyState: audio.readyState,
                paused: audio.paused,
                currentTime: audio.currentTime,
                errorCode: audio.error ? audio.error.code : null,
            };
        }),
    };
}

export function latestSpectrogramSnapshot(
    firstSpec: { windowSize: number; hopSize: number } | null | undefined,
    settings: SpectrogramSettings | null,
): LatestSpectrogramSnapshot | undefined {
    if (!firstSpec && !settings) {
        return undefined;
    }
    const disp = settings && settings.display ? settings.display : { dbMin: null, dbMax: null, maxFrequencyHz: null };
    const stft = settings && settings.stft ? settings.stft : null;
    return {
        windowSize: stft ? Number(stft.nFft) : (firstSpec ? firstSpec.windowSize : null),
        overlapPercent: stft ? Number(stft.overlapPercent) : null,
        hopSize: firstSpec ? firstSpec.hopSize : null,
        dbMinApplied: disp.dbMin == null ? null : Number(disp.dbMin),
        dbMaxApplied: disp.dbMax == null ? null : Number(disp.dbMax),
        maxFrequencyHzApplied: disp.maxFrequencyHz == null ? null : Number(disp.maxFrequencyHz),
    };
}

export function visibleFileRange(
    zoomStart: number,
    zoomEnd: number,
    placement: { offsetNorm: number; trackDurRatio: number },
): { startNorm: number; endNorm: number } {
    return {
        startNorm: Math.max(0, (zoomStart - placement.offsetNorm) / placement.trackDurRatio),
        endNorm: Math.min(1, (zoomEnd - placement.offsetNorm) / placement.trackDurRatio),
    };
}
