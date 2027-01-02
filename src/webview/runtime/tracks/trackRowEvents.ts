/**
 * What the buttons and headers of the tracks' rows do: each is handed to the part of the page it changes. The rows'
 * pictures answer their own gestures (screens/trackRows.ts).
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { eventTarget } from '../common/domAdapter';
import type { TrackId } from '../common/types';
import type { PlaybackController } from '../playback/playbackController';
import { attachOffsetEditing } from './offsetInlineEditor';
import { attachTrackLaneActions } from './trackLaneActions';
import { installTrackReorderDrag } from './trackReorderDrag';
import type { TrackStore } from './trackStore';

export interface TrackRowEventsDeps {
    document: Document;
    strings: UiStrings;
    /** The box the rows are in. */
    rows: HTMLElement;
    tracks: Pick<TrackStore, 'protocolIndexForId'>;
    playback: Pick<PlaybackController, 'toggle' | 'stop'>;
    trackOf: (element: Pick<Element, 'getAttribute'>) => TrackId | null;
    indexOf: (element: Pick<Element, 'getAttribute'>) => number | null;
    offsetSeconds(index: number): number;
    setOffset(index: number, seconds: number): void;
    moveTrack(index: number, bySeconds: number): void;
    stepTrack(trackId: TrackId, by: -1 | 1): void;
    reorder: (from: TrackId, to: TrackId) => void;
    removeTrack(trackId: TrackId): void;
    /** The one shown for a look becomes a track. */
    keepTrack(trackId: TrackId): void;
    /** A track pressed or given the focus is the recording chosen. */
    choose(filePath: string): void;
    /** The frame's controls, in a row's box: the band and the loop taken away, the view zoomed to the loop. */
    clearBand(): void;
    clearLoop(): void;
    zoomToLoop(): void;
    /** Files changed on disk are analysed again. */
    readChanged(): void;
    calibrate(trackId: TrackId, index: number): void;
    togglePairReference(trackId: TrackId, channel: number): void;
    hint(text: string): void;
}

/** Returns what takes the rows' key context off the page again. */
export function attachTrackRowEvents(deps: TrackRowEventsDeps): () => void {
    const { document, strings, rows } = deps;
    const removeKeys = attachTrackLaneActions(rows, {
        trackIdFromElement: deps.trackOf,
        trackIndexForId: (trackId) => deps.tracks.protocolIndexForId(trackId),
    }, {
        'toggle-playback': ({ trackId }) => deps.playback.toggle(trackId),
        'stop-playback': ({ trackId }) => deps.playback.stop(trackId),
        'listen-band-clear': () => deps.clearBand(),
        // The frame's controls, in a row's box (frameControls.ts).
        'loop-clear': () => deps.clearLoop(),
        'zoom-to-selection': () => deps.zoomToLoop(),
        'frame-handle': ({ target }) => { target.focus(); deps.hint(strings.hintFrameHandle); },
        'remove-track': ({ trackId }) => deps.removeTrack(trackId),
        'track-keep': ({ trackId }) => deps.keepTrack(trackId),
        // The file changed on disk after it was analysed: every track is analysed again (unchanged ones keep their version).
        'reanalyze-changed': () => deps.readChanged(),
        'configure-calibration': ({ trackId, trackIndex, event }) => {
            if (trackIndex === null) {
                return;
            }
            event.preventDefault();
            deps.calibrate(trackId, trackIndex);
        },
        'offset-up': ({ trackIndex }) => {
            if (trackIndex !== null) {
                deps.moveTrack(trackIndex, 0.01);
            }
        },
        'offset-down': ({ trackIndex }) => {
            if (trackIndex !== null) {
                deps.moveTrack(trackIndex, -0.01);
            }
        },
        // "Type a value": the offset's field opens in place, shown even at 0.
        'offset-edit': ({ trackIndex }) => {
            const value = trackIndex === null ? null : document.getElementById('offset-val-' + trackIndex);
            if (!value) return;
            value.closest('.track-row')?.classList.add('is-shifted');
            value.click();
        },
        'offset-reset': ({ trackIndex }) => {
            if (trackIndex !== null) deps.setOffset(trackIndex, 0);
        },
        'track-up': ({ trackId }) => deps.stepTrack(trackId, -1),
        'track-down': ({ trackId }) => deps.stepTrack(trackId, 1),
        'set-pair-reference': ({ trackId, target }) => {
            const channelIndex = Number(target.getAttribute('data-channel-index'));
            if (Number.isInteger(channelIndex)) {
                deps.togglePairReference(trackId, channelIndex);
            }
        },
    });
    attachOffsetEditing(rows, document, { placeholder: strings.offsetEditPlaceholder, ariaLabel: strings.offsetEditAriaLabel }, {
        trackIndexFromElement: deps.indexOf,
        currentOffsetMs: (idx) => Math.round(deps.offsetSeconds(idx) * 1000),
        onReset: idx => deps.setOffset(idx, 0),
        onEdited(idx, offsetMs) {
            deps.setOffset(idx, offsetMs === null ? deps.offsetSeconds(idx) : offsetMs / 1000);
        },
    });
    const chooseAt = (target: Element | null): void => {
        const filePath = target && typeof target.closest === 'function' ? target.closest<HTMLElement>('.track-row[data-file-path]')?.dataset.filePath : undefined;
        if (filePath) deps.choose(filePath);
    };
    rows.addEventListener('focusin', function (e) { chooseAt(eventTarget(e)); });
    rows.addEventListener('pointerdown', function (e) { if (e.button === 0) chooseAt(eventTarget(e)); });
    const stackedWrap = document.getElementById('stacked-wrap');
    if (stackedWrap) {
        installTrackReorderDrag(document, stackedWrap, {
            trackIdFromElement: deps.trackOf,
            rowFor(trackId) {
                const index = deps.tracks.protocolIndexForId(trackId);
                return index === null ? null : document.getElementById('track-row-' + index);
            },
            onReorder: deps.reorder,
        });
    }
    return removeKeys;
}
