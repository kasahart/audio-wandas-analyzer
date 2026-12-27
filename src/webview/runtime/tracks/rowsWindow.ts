/**
 * What part of the recordings the rows show: one stretch of time for all of them (waveformView.ts holds it, with the
 * amplitude), the band of frequencies zoomed into, and the ranges typed on a row's axes. The rows' Figures ask for it
 * and change it through `axes`; the toolbar's zoom, the time ruler over the rows and the wheel outside the Figures
 * change the same.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import type { ChannelSummary, SpectrogramDisplaySettings } from '../../../shared/analysis/analysisTypes';
import { channelsForResult } from '../../../shared/utils/format';
import type { TrackRowsScreenDeps } from '../../screens/trackRowsScreen';
import { linearAxis, openAxisPart, type RangePopover } from '../../shell/rangePopover';
import { syncCanvasSize } from '../common/canvasSizing';
import { canvasById } from '../common/domAdapter';
import { laneAmplitudeRange } from '../common/figureModel';
import { FULL_PLOT_WINDOW, type PlotHit, type PlotWindow } from '../common/plotInteraction';
import type { ComparisonTrackState } from '../common/types';
import { ZOOM_IN_FACTOR } from '../common/waveformInteraction';
import { amplitudeUnitKey } from './linkedScales';
import { linearWindowEnds, paintTimeRuler, timeRulerTicks } from './timeRuler';
import type { TrackStore } from './trackStore';
import type { WaveformView } from './waveformView';

export interface RowsWindowDeps {
    document: Document;
    window: Window;
    strings: UiStrings;
    view: WaveformView;
    trackStore: Pick<TrackStore, 'globalSpan'>;
    resultAt(index: number): ComparisonTrackState | undefined;
    /** The value drawn at ±1 of the amplitude view (linkedScales.ts). */
    peakFor(channel: ChannelSummary | undefined): number;
    /** What a channel's levels are of (unit, reference, the reference's name): channels of another are on another scale (R4). */
    levelOf(channel: ChannelSummary | undefined): string;
    display(): SpectrogramDisplaySettings;
    setDisplay(display: SpectrogramDisplaySettings): void;
    /** What is listened to: the loop, and the band of frequencies. */
    loop(): { start: number; end: number } | null;
    band(): { low: number; high: number } | null;
    /** The highest frequency any track has (Hz). */
    topFrequency(): number;
    /** The width beside the plots: the rows' headers, and their level axis. */
    headerWidth(): number;
    axisWidth: number;
    /** The width the rows' Figures drew their plots at; null: none is drawn. */
    plotWidth(): number | null;
    timePopover(): RangePopover;
    /** The rows are off the screen: their time axis answers nothing. */
    away(): boolean;
    /** The view was moved by hand: it stops following the cursor of what plays. */
    stopFollowing(): void;
    /** The time or the amplitude shown changed. */
    said(): void;
    redraw(): void;
}

export interface RowsWindow {
    /** The rows' axes as their Figures ask for them and change them. */
    axes: Pick<TrackRowsScreenDeps, 'grid' | 'time' | 'amplitude' | 'frequency' | 'colour' | 'setTime' | 'setAmplitude' | 'setFrequency' | 'setColour' | 'resetZoom'>;
    zoomIn(this: void): void;
    zoomOut(this: void): void;
    reset(this: void): void;
    /** To what is listened to: the time on screen to its loop, and the spectrograms' frequencies to its band (each with a little room around). */
    toSelection(this: void): void;
    /** The button for it, which needs something listened to. */
    syncSelectionButton(): void;
    /** The time shown; null: all of it. */
    setTime(this: void, next: PlotWindow | null): void;
    /** The band of frequencies zoomed into; null: the display settings' range. */
    band(): { lowHz: number; highHz: number } | null;
    forgetBand(): void;
    openTimeRange(this: void, clientX: number, clientY: number): boolean;
    /** Where a wheel zooms or pans the rows' time outside their Figures (which take the wheel on them themselves). */
    wheelAt(this: void, target: EventTarget | null, clientX: number): PlotHit | null;
    /** The ruler's canvas at its row's width (the rows' Figures size themselves). */
    sizeRuler(): void;
    drawRuler(): void;
}

export function createRowsWindow(deps: RowsWindowDeps): RowsWindow {
    const { document, window, strings, view } = deps;
    let zoomedBand: { lowHz: number; highHz: number } | null = null;
    /** The level of the row a colour range was typed on (null: none typed on a row; the display's range is every row's). */
    let colourTypedOn: string | null = null;
    const channelAt = (index: number, channel: number): ChannelSummary | undefined => {
        const result = deps.resultAt(index);
        return result && channelsForResult(result)[channel];
    };
    /**
     * The rows' visible time in seconds (the ruler's and every row's time axis): the ends each is painted with (the
     * range field's numbers, R9), which the time range popover writes.
     */
    function seconds(): { start: number; end: number } {
        const { startSec, spanSec } = deps.trackStore.globalSpan();
        const ends = linearWindowEnds(startSec, startSec + spanSec, view.timeRange());
        return { start: ends.min, end: ends.max };
    }
    function reset(): void {
        deps.stopFollowing();
        view.reset();
        zoomedBand = null;
        deps.redraw();
    }
    function setTime(next: PlotWindow | null): void {
        if (!next) {
            reset();
            return;
        }
        deps.stopFollowing();
        view.setTimeRange(next.x);
        deps.redraw();
    }
    const zoomBy = (factor: number) => (): void => {
        deps.stopFollowing();
        view.zoomBy(factor);
        deps.redraw();
    };
    return {
        axes: {
            // The ruler's ticks, down every row.
            grid: () => { const shown = seconds(); return timeRulerTicks(shown.start, shown.end, 1).map(tick => tick.x); },
            time: () => view.timeRange(),
            // Up the waveform: the automatic range is the figure service's, the one shared while linked too; a zoom is this screen's.
            amplitude(row, channel) {
                if (!deps.resultAt(row.index) || !view.isAmplitudeZoomed()) return [null, null];
                const of = channelAt(row.index, channel);
                // A range given on a row is every row's of that unit, as given (the numbers typed, never a ratio of each
                // row's own peak); a row of another unit keeps its automatic range.
                const given = view.amplitudeGiven();
                if (given) return amplitudeUnitKey(of) === given.unit ? [given.min, given.max] : [null, null];
                // As zoomed into: what the row shows from bottom to top, at the range field's numbers (R9).
                const range = laneAmplitudeRange(deps.peakFor(of), { minNorm: view.amplitudeMin, maxNorm: view.amplitudeMax });
                return [range.min, range.max];
            },
            frequency() {
                const display = deps.display();
                return zoomedBand ? [zoomedBand.lowHz, zoomedBand.highHz] : [display.minFrequencyHz ?? null, display.maxFrequencyHz ?? null];
            },
            // A colour range typed on a row's bar is the rows' of that row's unit and reference (a level of another unit or
            // reference is another scale); one set in the settings is every row's.
            colour(row, channel) {
                if (colourTypedOn !== null && deps.resultAt(row.index) && deps.levelOf(channelAt(row.index, channel)) !== colourTypedOn) return [null, null];
                const display = deps.display();
                return [display.dbMin ?? null, display.dbMax ?? null];
            },
            setTime(range) { deps.stopFollowing(); view.setTimeRange(range); deps.said(); deps.redraw(); },
            setAmplitude(row, channel, ends) {
                if (!ends || !deps.resultAt(row.index)) view.resetAmplitude();
                else {
                    // Kept as given, with the row's unit (the rows of that unit show these numbers). The window in parts of
                    // the lane's peak is kept too, for the state the panel reports.
                    const of = channelAt(row.index, channel);
                    const peak = deps.peakFor(of);
                    view.setAmplitudeRange(ends[0] === null ? null : ends[0] / peak, ends[1] === null ? null : ends[1] / peak);
                    view.setAmplitudeGiven(amplitudeUnitKey(of), ends[0], ends[1]);
                }
                deps.said();
                deps.redraw();
            },
            setFrequency(row, ends, typed) {
                // A band typed on the axis is the display's setting (every row's, kept by a new analysis); Auto takes it off.
                if (typed) {
                    zoomedBand = null;
                    const low = ends?.[0] ?? null;
                    deps.setDisplay({ ...deps.display(), minFrequencyHz: low !== null && low > 0 ? low : null, maxFrequencyHz: ends?.[1] ?? null });
                    return;
                }
                // A band zoomed into. Blank ends are the band's own: from 0 Hz, up to the recording's Nyquist.
                zoomedBand = ends ? { lowHz: ends[0] ?? 0, highHz: ends[1] ?? (deps.resultAt(row.index)?.sampleRateHz ?? 0) / 2 } : null;
                deps.redraw();
            },
            setColour(row, channel, ends) {
                colourTypedOn = ends && deps.resultAt(row.index) ? deps.levelOf(channelAt(row.index, channel)) : null;
                deps.setDisplay({ ...deps.display(), dbMin: ends ? ends[0] : null, dbMax: ends ? ends[1] : null });
            },
            resetZoom: reset,
        },
        zoomIn: zoomBy(ZOOM_IN_FACTOR),
        zoomOut: zoomBy(1 / ZOOM_IN_FACTOR),
        reset,
        toSelection() {
            const loop = deps.loop(), heard = deps.band();
            if (!loop && !heard) return;
            if (loop) {
                deps.stopFollowing();
                view.showRegion(loop, 0.05);
            }
            if (heard) {
                const room = (heard.high - heard.low) * 0.05;
                zoomedBand = { lowHz: Math.max(0, heard.low - room), highHz: Math.min(deps.topFrequency() || Infinity, heard.high + room) };
            }
            deps.said();
            deps.redraw();
        },
        syncSelectionButton() {
            const button = document.getElementById('btn-zoom-to-selection') as HTMLButtonElement | null;
            if (button) button.disabled = !deps.loop() && !deps.band();
        },
        setTime,
        band: () => (zoomedBand ? { ...zoomedBand } : null),
        forgetBand() { zoomedBand = null; },
        // The part of the tracks' time they show, typed in seconds (blank: that end of it).
        openTimeRange(clientX, clientY) {
            const { startSec, spanSec } = deps.trackStore.globalSpan();
            if (!(spanSec > 0)) return false;
            const shown = seconds();
            openAxisPart(deps.timePopover(), {
                mapping: linearAxis(startSec, startSec + spanSec, strings.axisTime), horizontal: true,
                current: view.timeRange(), shown: { min: shown.start, max: shown.end }, clientX, clientY, invalid: strings.specRangeErrorMinMax, outside: strings.specRangeErrorOutside,
                set: part => setTime(part.start <= 0 && part.end >= 1 ? null : { x: part, y: FULL_PLOT_WINDOW.y }),
            });
            return true;
        },
        // On the ruler about the middle, as on every axis; beside the rows (their headers) at the pointer's place across
        // them, the middle off it.
        wheelAt(target, clientX) {
            const element = target as Partial<Element> | null;
            const wrapper = document.getElementById('tracks-wrapper'), ruler = canvasById(document, 'ruler-canvas');
            if (deps.away() || !wrapper || !ruler || typeof element?.closest !== 'function' || element.closest('.track-row-figure')) return null;
            if (element.closest('#ruler-canvas')) return { plot: ruler, point: { fx: 0.5, fy: 0.5 }, axis: 'x' };
            const rect = wrapper.getBoundingClientRect();
            const header = deps.headerWidth(), plotX = clientX - rect.left - header, width = rect.width - header;
            return { plot: ruler, point: { fx: width > 0 && plotX >= 0 && plotX <= width ? plotX / width : 0.5, fy: 0.5 }, axis: null };
        },
        sizeRuler() {
            const canvas = canvasById(document, 'ruler-canvas');
            const row = canvas ? document.getElementById('ruler-row') : null;
            if (!canvas || !row) return;
            // Shown at the row's width in CSS pixels; its bitmap at the device's pixels, as the rows' Figures are (a
            // bitmap of CSS pixels is blurred on a screen of two device pixels a point, and half the rows' size in the PNG).
            const width = Math.max(1, row.clientWidth - deps.headerWidth() - deps.axisWidth), ratio = window.devicePixelRatio || 1;
            if (canvas.style.width !== width + 'px') canvas.style.width = width + 'px';
            if (canvas.style.height !== '20px') canvas.style.height = '20px';
            syncCanvasSize(canvas, width * ratio, 20 * ratio, { syncStyle: false });
        },
        drawRuler() {
            const canvas = canvasById(document, 'ruler-canvas');
            if (!canvas?.getContext('2d')) return;
            const ratio = window.devicePixelRatio || 1, whole = canvas.width / ratio;
            // The ticks follow the rows' time span: the width the rows' Figures drew their plots at, in the ruler's own pixels.
            const rows = deps.plotWidth();
            const width = rows === null ? whole : Math.min(whole, Math.round(rows * (whole / (canvas.clientWidth || whole))));
            const shown = seconds(), style = window.getComputedStyle(document.body);
            // The rows' time axis: its ticks, their numbers and its name (timeRuler.ts).
            paintTimeRuler(canvas, timeRulerTicks(shown.start, shown.end, width), strings.axisTime, width, {
                muted: style.getPropertyValue('--muted').trim() || '#888',
                line: style.getPropertyValue('--line').trim() || '#444',
                text: style.getPropertyValue('--text').trim() || '#ddd',
            }, ratio);
        },
    };
}
