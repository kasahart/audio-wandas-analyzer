/**
 * What a test page reads of the view on screen (common/testBridge.ts): the tracks as their Figures drew them, the
 * places in time and frequency, the sizes and what was announced; what other screens say of themselves is put in by
 * `screens`. Nothing of it is made on a page no test opened.
 */
import { TRACK_WAVE_LANE } from '../../charts/trackRow';
import { cursorLineOf } from '../../charts/cursorSpectrum';
import type { TrackRowsScreen } from '../../screens/trackRowsScreen';
import { buildTrackSnapshot } from '../common/comparisonSnapshot';
import type { LayoutSettings } from '../common/layoutSettings';
import type { TestSnapshotSource } from '../common/testBridge';
import { domSnapshotBase, latestSpectrogramSnapshot, shellSnapshot } from '../common/testSnapshot';
import type { TrackId } from '../common/types';
import type { CursorSpectrumPanel } from './cursorSpectrumPanel';
import type { SpectrogramSettingsStore } from './spectrogramSettingsStore';
import type { TrackStore } from './trackStore';
import type { WaveformView } from './waveformView';

export interface TestSnapshotsDeps {
    document: Document;
    trackStore: Pick<TrackStore, 'activeIds' | 'require' | 'globalSpan' | 'displayOrder'>;
    firstTrack(): TrackId | null;
    waveformView: Pick<WaveformView, 'start' | 'end' | 'amplitudeMin' | 'amplitudeMax'>;
    spectrumPanel: Pick<CursorSpectrumPanel, 'inspect' | 'zoomParts'>;
    rowsScreen: Pick<TrackRowsScreen, 'inspect' | 'held'>;
    spectrogramSettings: Pick<SpectrogramSettingsStore, 'display' | 'settings' | 'reanalyzeBusy'>;
    layout: Pick<LayoutSettings, 'trackHeight' | 'spectrumOverlayHeight'>;
    cursor(): number;
    contentType(): string;
    audioContext(): Parameters<typeof shellSnapshot>[1];
    /** What the other screens, the player and the page's settings say of themselves. */
    screens(): Record<string, unknown>;
}

export function createTestSnapshots(deps: TestSnapshotsDeps): TestSnapshotSource {
    const { document } = deps;
    function build(): Record<string, unknown> {
        const trackSnapshot = buildTrackSnapshot({
            tracks: deps.trackStore.activeIds().map(function (trackId) {
                const record = deps.trackStore.require(trackId);
                return {
                    trackId,
                    trackIndex: record.protocolIndex,
                    result: record.result,
                    offsetSeconds: record.runtime.offsetSeconds,
                    hidden: record.runtime.hidden,
                };
            }),
            globalSpan: deps.trackStore.globalSpan(),
            zoomStart: deps.waveformView.start,
            zoomEnd: deps.waveformView.end,
            spectrogramDisplay: deps.spectrogramSettings.display,
            spectrumLine: track => !!deps.spectrumPanel.inspect()?.lanes.some(lane => lane.lines.some(line => cursorLineOf(line.id)?.track === track.trackId)),
            waveformAxisLabels: track => {
                const lane = deps.rowsScreen.inspect(track.trackId, 0)?.lanes.find(found => found.id === TRACK_WAVE_LANE);
                return lane ? [...lane.yTicks.map(tick => tick.text), lane.axisNames.y] : [];
            },
            waveformLane: track => {
                const lane = deps.rowsScreen.inspect(track.trackId, 0)?.lanes.find(found => found.id === TRACK_WAVE_LANE);
                return lane?.range ? { frame: lane.frame, range: [lane.range.y[0], lane.range.y[1]] } : null;
            },
            waveformDrawn: track => {
                const lane = deps.rowsScreen.inspect(track.trackId, 0)?.lanes.find(found => found.id === TRACK_WAVE_LANE);
                const xs = (lane?.lines ?? []).flatMap(line => line.points.flatMap(point => (point ? [point[0]] : [])));
                return lane && xs.length ? { minX: Math.min(...xs), maxX: Math.max(...xs), left: lane.frame.left, width: lane.frame.width } : null;
            },
            spectrumTexts: () => (deps.spectrumPanel.inspect()?.lanes ?? []).flatMap(lane => [...lane.xTicks.map(tick => tick.text), lane.axisNames.x, ...lane.yTicks.map(tick => tick.text), lane.axisNames.y]),
            spectrogramTexts: track => {
                const lane = deps.rowsScreen.inspect(track.trackId, 0)?.lanes.find(found => found.image);
                return lane?.image ? [...lane.yTicks.map(tick => tick.text), lane.axisNames.y, ...lane.image.colourTicks.map(tick => tick.text), lane.image.colourName] : [];
            },
        });
        let latestSpectrogram;
        try {
            const first = deps.firstTrack();
            latestSpectrogram = latestSpectrogramSnapshot(first ? deps.rowsScreen.held(first)?.whole : null, deps.spectrogramSettings.settings);
        }
        catch { /* ignore */ }
        return {
            ...domSnapshotBase(document),
            zoomStart: deps.waveformView.start,
            zoomEnd: deps.waveformView.end,
            amplitudeZoomMinNorm: deps.waveformView.amplitudeMin,
            amplitudeZoomMaxNorm: deps.waveformView.amplitudeMax,
            cursorNorm: deps.cursor(),
            visibleSpectrumTrackCount: trackSnapshot.visibleSpectrumTrackCount,
            contentType: deps.contentType(),
            reanalyzeBusy: deps.spectrogramSettings.reanalyzeBusy,
            latestSpectrogram: latestSpectrogram,
            axisLabels: trackSnapshot.axisLabels,
            displayOrder: deps.trackStore.displayOrder.slice(),
            specFreqStart: deps.spectrumPanel.zoomParts().specFreqStart,
            specFreqEnd: deps.spectrumPanel.zoomParts().specFreqEnd,
            trackHeight: deps.layout.trackHeight,
            spectrumOverlayHeight: deps.layout.spectrumOverlayHeight,
            lastAnnounce: (function () {
                const el = document.getElementById('a11y-announce');
                return el ? (el.textContent || '') : '';
            })(),
            tracks: trackSnapshot.tracks,
            ...shellSnapshot(document, deps.audioContext()),
            ...deps.screens(),
        };
    }
    function fallback(e: unknown): Record<string, unknown> {
        return {
            ...domSnapshotBase(document),
            zoomStart: deps.waveformView.start,
            zoomEnd: deps.waveformView.end,
            cursorNorm: deps.cursor(),
            visibleSpectrumTrackCount: 0,
            contentType: deps.contentType(),
            reanalyzeBusy: deps.spectrogramSettings.reanalyzeBusy,
            axisLabels: { spectrumOverlay: [], spectrogramPerTrack: [], waveformPerTrack: [] },
            displayOrder: deps.trackStore.displayOrder.slice(),
            specFreqStart: 0,
            specFreqEnd: 1,
            trackHeight: deps.layout.trackHeight,
            spectrumOverlayHeight: deps.layout.spectrumOverlayHeight,
            lastAnnounce: e instanceof Error ? e.message : String(e),
            tracks: [],
        };
    }
    return { build, fallback };
}
