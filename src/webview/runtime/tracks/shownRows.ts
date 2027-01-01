/**
 * The tracks' rows as their Figures draw them (screens/trackRowsScreen.ts): which are drawn now, the part of each file
 * they show, how high their lanes are, and whether the frames held serve that part.
 */
import { channelLabel, channelsForResult } from '../../../shared/utils/format';
import type { UiStrings } from '../../../shared/i18n/strings';
import type { TrackRowsReply, TrackRowsTrack } from '../../screens/trackRows';
import type { ScreenRow, TrackRowsScreenDeps } from '../../screens/trackRowsScreen';
import { spectrogramWindowServes, spectrogramZoomWindow, type SpectrogramWindow, type SpectrogramZoomSource } from '../../spectrum/spectrogramZoom';
import type { ComparisonTrackState } from '../common/types';
import { trackTimelinePlacement } from '../common/waveformCoverage';
import type { TrackStore } from './trackStore';

/** Each of a row's plots keeps room for its axis ticks and unit, however the share and the lane height are set. */
const LANE_PLOT_MIN = 40;

export interface ShownRowsDeps {
    document: Document;
    strings: Pick<UiStrings, 'ariaRowCanvas'>;
    trackStore: Pick<TrackStore, 'displayOrder' | 'require' | 'globalSpan'>;
    titleOf: (result: ComparisonTrackState) => string;
    /** A channel's name as the spectra write it. */
    seriesName(result: ComparisonTrackState, channel: number): string;
    colourOf(index: number): string;
    /** The rows give their place to the comparison. */
    away(): boolean;
    zoom: { readonly start: number; readonly end: number };
    layout: { readonly trackHeight: number; readonly waveShare: number };
    /** The STFT's length and hop follow the part shown (the automatic settings). */
    autoStft(): boolean;
}

export interface ShownRows {
    rows(this: void): ScreenRow[];
    /** The waveform's and the spectrogram's heights, the same while the comparison is shown: a height of 0 would be a row with no spectrogram, whose answers are others. */
    heights(this: void): { wave: number; spec: number };
    /** Lanes are drawn (and fetch their spectrogram and zoom detail) only within about a screen of the track area's view. */
    inView(this: void, index: number): boolean;
    /** Runs `draw` with every lane counted in view. */
    every(draw: () => void): void;
    /** The part of the file whose frames are asked for a row, and whether those held serve it. */
    frames: Pick<TrackRowsScreenDeps, 'zoomWindow' | 'serves'>;
}

const fileWindow = (track: TrackRowsTrack): SpectrogramWindow => ({ startNorm: track.window[0] / track.durationSeconds, endNorm: track.window[1] / track.durationSeconds });

export function createShownRows(deps: ShownRowsDeps): ShownRows {
    const { document, strings, trackStore, zoom, layout } = deps;
    let everyLane = false;
    function inView(index: number): boolean {
        if (everyLane) return true;
        const wrapper = document.getElementById('tracks-wrapper');
        const row = document.getElementById('track-row-' + index);
        if (!wrapper || !row) return true;
        const view = wrapper.getBoundingClientRect();
        if (view.height <= 0) return true;
        const lane = row.getBoundingClientRect();
        return lane.bottom >= view.top - view.height && lane.top <= view.bottom + view.height;
    }
    /**
     * What a row's zoom is measured against (spectrogramZoomSource, for the Figure path): the whole file's STFT frames
     * as its reply says them, and the frames a window can bring (its own STFT with the automatic settings, R3).
     */
    function zoomSource(whole: TrackRowsReply): SpectrogramZoomSource | null {
        const samples = whole.durationSeconds * whole.sampleRateHz;
        return whole.hopSize > 0 && samples > 0 ? { columns: Math.ceil(samples / whole.hopSize), frames: deps.autoStft() ? samples : samples / whole.hopSize } : null;
    }
    return {
        rows() {
            if (deps.away()) return [];
            const rows: ScreenRow[] = [];
            for (const trackId of trackStore.displayOrder) {
                const record = trackStore.require(trackId), index = record.protocolIndex, result = record.result, seconds = result.durationSeconds;
                if (record.runtime.hidden || result.error || !(seconds > 0) || !inView(index)) continue;
                const { offsetNorm: start, trackDurRatio: length } = trackTimelinePlacement(record.runtime.offsetSeconds, seconds, trackStore.globalSpan());
                rows.push({
                    id: record.id, index, filePath: result.filePath, sourceVersion: result.sourceVersion, analysed: record.analysed, channels: channelsForResult(result).length,
                    // (One name: the readout's row cuts a long name and keeps the values after its first " / " whole.)
                    colour: deps.colourOf(index), name: channel => deps.seriesName(result, channel).replace(/ \/ /gu, ' · '),
                    calibrated: channel => channelsForResult(result)[channel]?.measurement?.calibrationStatus === 'calibrated',
                    label: channel => strings.ariaRowCanvas.replace('{file}', () => deps.titleOf(result)).replace('{channel}', channelLabel(result, channel)),
                    window: [(zoom.start - start) / length * seconds, (zoom.end - start) / length * seconds], durationSeconds: seconds,
                    start, length, changed: !!record.sourceChanged,
                });
            }
            return rows;
        },
        heights() {
            const { trackHeight, waveShare } = layout;
            const wave = Math.min(trackHeight - LANE_PLOT_MIN, Math.max(LANE_PLOT_MIN, Math.round(trackHeight * waveShare)));
            return { wave, spec: trackHeight - wave };
        },
        inView,
        every(draw) {
            everyLane = true;
            try { draw(); } finally { everyLane = false; }
        },
        frames: {
            // With set STFT settings the whole file's frames are all there are: no window is asked.
            zoomWindow(track, whole, width) {
                const source = deps.autoStft() ? zoomSource(whole) : null;
                return source ? spectrogramZoomWindow(source, fileWindow(track), width) : null;
            },
            serves(track, whole, asked, width) {
                const source = zoomSource(whole);
                if (!source) return true;
                return asked ? spectrogramWindowServes(source, asked, fileWindow(track), width) : !spectrogramZoomWindow(source, fileWindow(track), width);
            },
        },
    };
}
