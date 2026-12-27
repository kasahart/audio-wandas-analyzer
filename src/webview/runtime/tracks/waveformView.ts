import {
    canvasYToAmplitudeNorm,
    centerRangeOn,
    panNormalizedRange,
    panNormalizedRangeBy,
    MIN_SELECTION_SPAN,
    rangeAroundRegion,
    zoomNormalizedRange,
    zoomRangeAroundPivot,
    type NormalizedRange,
    type RectZoomTarget,
} from '../common/waveformInteraction';
import { WAVEFORM_HALF_HEIGHT_RATIO } from '../../waveform/waveformLayout';

// The unzoomed lane keeps ±1 (the channel peak) inside a margin, so its edges sit slightly beyond ±1.
const AUTO_AMPLITUDE_EDGE = 1 / (2 * WAVEFORM_HALF_HEIGHT_RATIO);

export type AmplitudeRangeError = 'order' | 'narrow';

/** Visible time window (normalized over the global span) and amplitude window of the waveform lanes. */
export class WaveformView {
    start = 0;
    end = 1;
    amplitudeMin = -1;
    amplitudeMax = 1;
    private amplitudeSet = false;
    /**
     * The amplitude range given on a row (typed on its axis, or zoomed into), as given: in that row's own values, with
     * its unit. Every row of that unit shows exactly these numbers (a blank end is the row's own automatic end); a row
     * of another unit keeps its automatic range. The peak-normalized window above is kept beside it for the state the
     * panel reports, and is no row's range while this is set.
     */
    private given: { unit: string; min: number | null; max: number | null } | null = null;

    timeRange(): NormalizedRange {
        return { start: this.start, end: this.end };
    }

    span(): number {
        return this.end - this.start;
    }

    setTimeRange(range: NormalizedRange): void {
        this.start = range.start;
        this.end = range.end;
    }

    zoomBy(factor: number): void {
        this.setTimeRange(zoomNormalizedRange(this.timeRange(), factor));
    }

    zoomAround(pivotNorm: number, factor: number): void {
        this.setTimeRange(zoomRangeAroundPivot(this.timeRange(), pivotNorm, factor));
    }

    pan(direction: -1 | 1): void {
        this.setTimeRange(panNormalizedRange(this.timeRange(), direction));
    }

    /** Moved by `fraction` of the visible span (positive: later). */
    panBy(fraction: number): void {
        this.setTimeRange(panNormalizedRangeBy(this.timeRange(), fraction));
    }

    /** Returns whether the visible range moved (it cannot when the whole timeline is shown, or at either end). */
    centerOn(norm: number): boolean {
        const next = centerRangeOn(this.timeRange(), norm);
        const moved = next.start !== this.start || next.end !== this.end;
        this.setTimeRange(next);
        return moved;
    }

    showRegion(region: NormalizedRange, padRatio: number): void {
        this.setTimeRange(rangeAroundRegion(region, padRatio));
    }

    applyRectZoom(target: RectZoomTarget): void {
        this.setTimeRange({ start: target.zoomStart, end: target.zoomEnd });
        this.amplitudeMin = target.amplitudeMin;
        this.amplitudeMax = target.amplitudeMax;
    }

    /** The amplitude on screen as a part of the unzoomed lane's (0 at its bottom edge, 1 at its top). */
    amplitudeWindow(): { start: number; end: number } {
        const span = 2 * AUTO_AMPLITUDE_EDGE;
        return { start: (this.amplitudeMin + AUTO_AMPLITUDE_EDGE) / span, end: (this.amplitudeMax + AUTO_AMPLITUDE_EDGE) / span };
    }

    reset(): void {
        this.setTimeRange({ start: 0, end: 1 });
        this.resetAmplitude();
    }

    /** Peak-normalized bounds typed into the axis popover; `null` keeps that edge where the unzoomed lane has it. */
    setAmplitudeRange(min: number | null, max: number | null): AmplitudeRangeError | null {
        const lo = min ?? -AUTO_AMPLITUDE_EDGE;
        const hi = max ?? AUTO_AMPLITUDE_EDGE;
        // Checking the span also rejects infinite edges and finite edges whose difference overflows.
        if (!(hi > lo && Number.isFinite(hi - lo))) {
            return 'order';
        }
        // Rect Zoom ignores boxes this thin, so a narrower window could never be zoomed further.
        if (hi - lo <= MIN_SELECTION_SPAN) {
            return 'narrow';
        }
        this.amplitudeMin = lo;
        this.amplitudeMax = hi;
        this.amplitudeSet = true;
        return null;
    }

    resetAmplitude(): void {
        this.amplitudeMin = -1;
        this.amplitudeMax = 1;
        this.amplitudeSet = false;
        this.given = null;
    }

    setAmplitudeGiven(unit: string, min: number | null, max: number | null): void {
        this.given = { unit, min, max };
    }

    amplitudeGiven(): { unit: string; min: number | null; max: number | null } | null {
        return this.given;
    }

    /** Peak-normalized values at the lane's top and bottom edges as currently drawn. */
    paintedAmplitudeRange(): { min: number; max: number } {
        return this.isAmplitudeZoomed()
            ? { min: this.amplitudeMin, max: this.amplitudeMax }
            : { min: -AUTO_AMPLITUDE_EDGE, max: AUTO_AMPLITUDE_EDGE };
    }

    isAmplitudeZoomed(): boolean {
        return this.given !== null || this.amplitudeSet || this.amplitudeMin > -0.999999 || this.amplitudeMax < 0.999999;
    }

    canvasYToAmplitude(y: number, height: number): number {
        return canvasYToAmplitudeNorm(y, height, this.amplitudeMin, this.amplitudeMax, this.amplitudeSet);
    }

    /** The amplitude window for overlays drawn with the same mapping as the waveform. */
    amplitudeViewport(): { start: number; end: number; explicit: boolean } {
        return { start: this.amplitudeMin, end: this.amplitudeMax, explicit: this.amplitudeSet };
    }
}
