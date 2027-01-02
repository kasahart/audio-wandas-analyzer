import { keyRouterFor } from '../../shell/keyRouter';
import { eventTarget } from '../common/domAdapter';
import type { TrackId } from '../common/types';

export type TrackLaneAction =
    | 'toggle-playback'
    | 'stop-playback'
    | 'listen-band-clear'
    | 'loop-clear'
    | 'zoom-to-selection'
    | 'frame-handle'
    | 'remove-track'
    | 'track-keep'
    | 'configure-calibration'
    | 'reanalyze-changed'
    | 'offset-up'
    | 'offset-down'
    | 'offset-edit'
    | 'offset-reset'
    | 'track-up'
    | 'track-down'
    | 'set-pair-reference';

export interface TrackLaneContext {
    trackId: TrackId;
    trackIndex: number | null;
    target: HTMLElement;
    event: Event;
}

export type TrackLaneHandlers = Record<TrackLaneAction, (ctx: TrackLaneContext) => void>;

export interface TrackLaneResolver {
    trackIdFromElement(element: HTMLElement): TrackId | null;
    trackIndexForId(trackId: TrackId): number | null;
}

function laneContext(event: Event, resolver: TrackLaneResolver): (TrackLaneContext & { action: string }) | null {
    const target = eventTarget(event);
    const action = target.getAttribute ? target.getAttribute('data-action') : null;
    const trackId = resolver.trackIdFromElement(target);
    if (!action || !trackId) {
        return null;
    }
    return { action, trackId, trackIndex: resolver.trackIndexForId(trackId), target, event };
}

/** Returns what takes its key context off the page again. */
export function attachTrackLaneActions(wrapper: HTMLElement, resolver: TrackLaneResolver, handlers: TrackLaneHandlers): () => void {
    wrapper.addEventListener('click', function (e) {
        const ctx = laneContext(e, resolver);
        if (ctx && Object.hasOwn(handlers, ctx.action)) {
            handlers[ctx.action as TrackLaneAction](ctx);
            // An item used closes the track's menu; the ±10 ms nudges and a row's step up or down keep it open for the next one.
            const menu = ctx.target.closest ? ctx.target.closest<HTMLDetailsElement>('details.track-more') : null;
            if (menu && ctx.action !== 'offset-up' && ctx.action !== 'offset-down' && ctx.action !== 'track-up' && ctx.action !== 'track-down') menu.open = false;
        }
    });
    // A press anywhere else closes an open time offset menu, as the toolbar's menus do.
    wrapper.ownerDocument.addEventListener('pointerdown', function (e) {
        const target = eventTarget(e);
        wrapper.querySelectorAll<HTMLDetailsElement>('details.track-more[open]').forEach(function (menu) {
            if (!target || !menu.contains(target)) menu.open = false;
        });
    }, true);
    // One is open at a time, also when the next one is opened with the keys (Enter on its button is a click too, with no
    // press before it). Not on the menus' own toggle event: it is told a frame late, and the first menu's closed the next (#1250).
    wrapper.addEventListener('click', function (e) {
        const opening = eventTarget(e)?.closest?.('details.track-more > summary')?.parentElement;
        if (!opening) return;
        wrapper.querySelectorAll<HTMLDetailsElement>('details.track-more[open]').forEach(function (menu) {
            if (menu !== opening) menu.open = false;
        });
    });
    // One Esc closes it alone, before a sound, a zoom or a view behind it.
    const keyWindow = wrapper.ownerDocument.defaultView;
    return keyWindow ? keyRouterFor(keyWindow).add({
        layer: 'popover',
        keydown(event) {
            const menu = wrapper.querySelector<HTMLDetailsElement>('details.track-more[open]');
            // (A menu left open on a screen no longer shown, which the page's CSS hides, takes no key.)
            if (event.key !== 'Escape' || !menu || !menu.getClientRects().length) return false;
            event.preventDefault();
            menu.open = false;
            menu.querySelector('summary')?.focus();
            return true;
        },
    }) : () => undefined;
}
