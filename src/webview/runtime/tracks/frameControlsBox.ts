/**
 * The buttons beside the listened frame (their marks and their place: common/frameControls.ts), one set for every row:
 * they stand in the box of the row the frame was last placed or moved on (the first row shown, when that one is not),
 * beside the frame as that row's Figure draws it.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { TRACK_SPECTROGRAM_LANE, TRACK_WAVE_LANE } from '../../charts/trackRow';
import type { TrackRowsScreen } from '../../screens/trackRowsScreen';
import { eventTarget } from '../common/domAdapter';
import { frameControlsHtml, frameControlsPlace } from '../common/frameControls';
import type { LoopRegion } from '../common/types';
import type { ListenBandState } from '../playback/listenBand';

export interface FrameControlsBoxDeps {
    document: Document;
    strings: UiStrings;
    rows: Pick<TrackRowsScreen, 'frameBox' | 'grabFrame'>;
    band: Pick<ListenBandState, 'now' | 'making'>;
    loop(): LoopRegion | null;
    /** The frame is dragged now: the controls would lie under the pointer. */
    dragged(): boolean;
}

export function createFrameControlsBox(deps: FrameControlsBoxDeps) {
    const { document, strings } = deps;
    /** The row the frame was last moved on, and the one the controls stand in. */
    let movedOn: string | null = null;
    let row: string | null = null;
    /** What the controls say and where they stand, as last written. */
    let said = '';
    let at = '';
    const box = document.createElement('div');
    box.className = 'frame-controls';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', strings.frameControlsLabel);
    box.hidden = true;
    /** The lane the controls stand beside, as last placed. */
    let standsBy: string | null = null;
    // A drag from the handle is the frame's, moved by the row's Figure as from its inside; a click stays the handle's own.
    box.addEventListener('mousedown', event => {
        const handle = eventTarget(event)?.closest<HTMLElement>('[data-action="frame-handle"]');
        const of = handle?.getAttribute('data-track-id');
        if (of && standsBy !== null && deps.rows.grabFrame(of, 0, standsBy, event)) event.preventDefault();
    });
    function place(row: { id: string }, host: HTMLElement, lanes: ReadonlyArray<{ id: string; frame: { left: number; top: number; width: number; height: number } }>): void {
        const loop = deps.loop(), band = deps.band.now();
        const lane = lanes.find(item => item.id === TRACK_SPECTROGRAM_LANE && item.frame.height > 0) ?? lanes.find(item => item.id === TRACK_WAVE_LANE && item.frame.height > 0);
        // Not while the frame is dragged: the controls would lie under the pointer, and they follow at the release.
        if ((!loop && !band) || !lane || deps.dragged()) {
            // The control pressed goes with the frame: the row's Figure takes the focus, not the page.
            if (box.contains(document.activeElement)) host.querySelector<HTMLElement>('canvas[data-figure]')?.focus({ preventScroll: true });
            box.hidden = true; at = ''; return;
        }
        const waiting = deps.band.making();
        const saying = JSON.stringify([row.id, !!loop, !!band, waiting]);
        if (saying !== said) {
            const focused = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.getAttribute('data-action') : null;
            said = saying;
            box.innerHTML = frameControlsHtml(strings, { trackId: row.id, loop: !!loop, band: !!band, waiting });
            // A control with the focus keeps it across the rewrite (the handle, while the keys move the frame).
            if (focused) (box.querySelector<HTMLElement>('[data-action="' + focused + '"]') ?? box.querySelector<HTMLElement>('[data-action="frame-handle"]'))?.focus({ preventScroll: true });
        }
        if (box.parentElement !== host) { host.appendChild(box); at = ''; }
        box.hidden = false;
        standsBy = lane.id;
        const edges = deps.rows.frameBox(row.id, 0, lane.id) ?? { left: null, right: null, top: null, bottom: null };
        const placing = JSON.stringify([lane.frame, edges, said]);
        if (placing === at) return;
        at = placing;
        const to = frameControlsPlace(lane.frame, edges, { width: box.offsetWidth, height: box.offsetHeight }, Math.min(...lanes.map(item => item.frame.top)));
        box.style.left = to.left + 'px';
        box.style.top = to.top + 'px';
    }

    return {
        place,
        /** The row the controls stand in; null: none is shown. */
        row: (): string | null => row,
        /** The frame is placed or moved on this row. */
        movedOn(trackId: string): void { movedOn = trackId; },
        /** The rows shown now, in order: the controls stand in the frame's, else in the first. */
        choose(shown: readonly { id: string }[]): void {
            row = (shown.find(item => item.id === movedOn) ?? shown[0])?.id ?? null;
            if (row === null) box.hidden = true;
        },
        /** A row's box shows no picture now: the controls would stand over the words in its place. */
        leave(host: HTMLElement): void {
            if (host.contains(box)) { box.hidden = true; at = ''; }
        },
    };
}
