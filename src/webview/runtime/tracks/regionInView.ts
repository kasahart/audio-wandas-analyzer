/**
 * The app's one region and the cursor as the tracks show them. Both are held in seconds of the tracks' shared time (the
 * region by state/comparison.ts), and are drawn and played by as places on the time span the tracks have now: the view's
 * loop is the region as far as that span has it, or for a while a trigger's event listened to.
 */
import { isCondition } from '../../../shared/dataset/conditions';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import type { ComparisonState } from '../../state/comparison';
import type { LoopRegion, TimelineSpan, TrackId } from '../common/types';
import type { LaneViewState } from './laneViewState';

interface RegionTrack { readonly result: { durationSeconds: number; error?: unknown }; readonly runtime: { hidden: boolean; offsetSeconds: number } }

export interface RegionInViewDeps {
    view: Pick<LaneViewState, 'cursor' | 'loop' | 'setCursor' | 'setLoop'>;
    comparison: Pick<ComparisonState, 'region' | 'setRegion' | 'onRegionSet' | 'slots'>;
    tracks: { globalSpan(): TimelineSpan; activeIds(): readonly TrackId[]; require(id: TrackId): RegionTrack };
    recordOf(filePath: string): RegionTrack | null | undefined;
    /** A condition's recordings, with their lengths as their headers say (none: not known); they need not be tracks. */
    membersOf(condition: string): ReadonlyArray<{ key: string; read: boolean; seconds?: number }>;
    /** The view's loop was set from the region. */
    shown(): void;
}

export type RegionInView = ReturnType<typeof createRegionInView>;

export function createRegionInView(deps: RegionInViewDeps) {
    const { view, comparison, tracks } = deps;
    /** The trigger's event being listened to: the view's loop is, for now, its stretch and not the region. */
    let event: { path: string; start: number; end: number } | null = null;
    /**
     * The tracks' time span the view's fractions are of, and the cursor's seconds, for a track's offset to leave the
     * cursor and the region at their times (keepTimes). The region's seconds are the comparison's (state/comparison.ts);
     * the view's loop is its part of the span, to draw and play by (show).
     */
    const held: { span: TimelineSpan | null; cursor: number } = { span: null, cursor: 0 };
    function secondsAt(norm: number): number {
        held.span ??= tracks.globalSpan();
        return held.span.startSec + norm * held.span.spanSec;
    }
    /** A time of the tracks' shared axis as its place on their time span. */
    function normAt(seconds: number): number {
        const { startSec, spanSec } = tracks.globalSpan();
        return (seconds - startSec) / spanSec;
    }
    /** The region set by its places on the tracks' time span, as a drag on a track gives them. */
    function setLoop(region: LoopRegion | null): void {
        comparison.setRegion(region && { start: secondsAt(region.start), end: secondsAt(region.end) });
    }
    /** Whether the region placed is listened through; off, it stays placed, drawn and computed over. Another region is on. */
    let through = true;
    let placed = comparison.region();
    comparison.onRegionSet(() => {
        const next = comparison.region();
        if (next?.start !== placed?.start || next?.end !== placed?.end) through = true;
        placed = next;
        show();
    });
    /** The region is placed and not listened through (an event heard is over its own stretch, whatever the region). */
    const off = (): boolean => !through && !event;
    /** The view's loop: the region as far as the tracks' time span has it; one it does not reach is out of sight until it does. */
    function show(): void {
        // (The span the loop's places are of, for keepTimes to know when it changes.)
        if (!held.span) held.cursor = secondsAt(view.cursor);
        const { startSec, spanSec } = tracks.globalSpan(), region = comparison.region();
        const [start, end] = region ? [region.start, region.end].map(at => Math.max(0, Math.min(1, (at - startSec) / spanSec))) : [0, 0];
        event = null;
        view.setLoop(end > start ? { start, end } : null);
        deps.shown();
    }
    /**
     * The tracks' time span may have changed: the region keeps its seconds. The cursor keeps them where an offset
     * changed (`cursorStays`); where tracks were shown or taken away it keeps its place in the span.
     */
    function keepTimes(cursorStays: boolean): void {
        const span = tracks.globalSpan(), was = held.span;
        held.span = span;
        if (!was || (was.startSec === span.startSec && was.spanSec === span.spanSec)) return;
        if (cursorStays) view.setCursor((held.cursor - span.startSec) / span.spanSec);
        else held.cursor = secondsAt(view.cursor);
        show();
    }
    /**
     * The part of the region the comparison is computed over: as far as the recording compared now has it (a condition:
     * as far as any of its recordings has), else the first compared that does;
     * a recording it does not reach gives way to the next it does. None reached: the region itself, which the scan refuses
     * with its reason.
     */
    function reached(region: LoopRegion, compared: string | null): LoopRegion {
        const visible = (record: RegionTrack | null | undefined) => (record && !record.runtime.hidden && !record.result.error ? record : null);
        const has = (record: RegionTrack | null): LoopRegion[] => (record ? [{ start: record.runtime.offsetSeconds, end: record.runtime.offsetSeconds + record.result.durationSeconds }] : []);
        const lineHas = (line: string): LoopRegion[] => (!isCondition(line) ? has(visible(deps.recordOf(fileOfKey(line)))) : deps.membersOf(line).filter(member => member.read).map(member => {
            const start = deps.recordOf(fileOfKey(member.key))?.runtime.offsetSeconds ?? 0;
            return { start, end: start + (member.seconds ?? Infinity) };
        }));
        const part = (spans: readonly LoopRegion[]): LoopRegion | null => {
            const own = { start: Math.max(region.start, Math.min(...spans.map(span => span.start))), end: Math.min(region.end, Math.max(...spans.map(span => span.end))) };
            return own.end > own.start ? own : null;
        };
        // (The first that has it ends the search: this is asked for every picture.)
        for (const line of [compared, ...comparison.slots().slice(1)]) { const own = line ? part(lineHas(line)) : null; if (own) return own; }
        for (const id of tracks.activeIds()) { const own = part(has(visible(tracks.require(id)))); if (own) return own; }
        return region;
    }

    return {
        secondsAt, normAt, setLoop, show, keepTimes, reached,
        /** The view's cursor was put somewhere: these are its seconds. */
        cursorMoved(): void { held.cursor = secondsAt(view.cursor); },
        event: () => event,
        off,
        /** The loop playback goes round: the view's, or none while the region is switched off. */
        heardLoop: (): LoopRegion | null => (off() ? null : view.loop),
        /** The region listened to, in seconds; null: none is placed, it is switched off, or an event is heard. */
        heard: (): LoopRegion | null => (off() || event ? null : comparison.region()),
        /** Listens through the region placed, or not; an event heard is over. Who switches tells what plays (bottomBar.ts). */
        listenThrough(on: boolean): void {
            through = on || comparison.region() === null;
            if (event) show();
        },
        /** The view's loop is this event's stretch (`loop`: its places on the time span) until the region is shown again. */
        hear(next: { path: string; start: number; end: number }, loop: LoopRegion): void { view.setLoop(loop); event = next; },
    };
}
