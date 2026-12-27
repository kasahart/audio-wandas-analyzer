/**
 * Events left out of a trigger's: picked on the comparison, per recording (and the channel it is compared as), kept
 * beside the Recipe's nodes like the bypass so ↶ ↷ take them back. wandas does not know the key: the steps after the
 * trigger run with `wandas.segments.drop` of them, as wandas' own chain would hold it.
 */
import type { RecipeDocument } from './recipeSelection';
import { bypassedSteps, EXCLUDED_KEY, recipeChain, recipeSteps, withoutBypassed, TIME_SLICE, TRIGGER, type RecipeNode } from './recipeSteps';

export { EXCLUDED_KEY };
export const SEGMENTS_DROP = 'wandas.segments.drop';
export const DROP_NODE = 'node-excluded';
/** What a scan leaves out at each end of a recording, where filters ring (s): python-backend/frames/analysis_spec.py EDGE_GUARD_S. */
export const SKIPPED_ENDS_S = 0.15;

/**
 * What the events of a recording are kept by: their trigger, its path, the channel it is compared as (`*`: all), and the
 * part of it they were found in (eventsPart). An event's number counts from the start of that part, so in another part
 * it names another event: the ones left out hold in their own part alone, and hold again once that is back.
 */
export function eventsKey(trigger: string, path: string, ch: number | null, part = ''): string {
    return `${trigger}|${path}#${ch ?? '*'}${part ? `@${part}` : ''}`;
}

/** A stretch of the timeline the tracks share (s). */
interface Stretch { start: number; end: number }

/**
 * What a pair can have of a recording that begins at `offset` (scan_service.py's spans): not its ends the scan skips, nor
 * what a trim or a shorter fixed length before the time slice took.
 */
export function pairedStretch(recipe: RecipeDocument, recording: { offset: number; seconds: number | undefined }): Stretch {
    const steps = recipeSteps(withoutBypassed(recipe)), slice = steps.findIndex(step => step.operation === TIME_SLICE);
    let start = 0, end = recording.seconds ?? Infinity;
    for (const step of steps.slice(0, Math.max(0, slice))) {
        if (step.operation === 'wandas.audio.fix_length' && typeof step.params.duration === 'number') end = Math.min(end, start + step.params.duration);
        if (step.operation !== 'wandas.audio.trim') continue;
        const { start: from, end: to } = step.params;
        if (typeof to === 'number') end = Math.min(end, start + to);
        if (typeof from === 'number') start += from;
    }
    return { start: recording.offset + Math.max(SKIPPED_ENDS_S, start), end: recording.offset + Math.min((recording.seconds ?? Infinity) - SKIPPED_ENDS_S, end) };
}

/**
 * The part of a recording its events are found in, in its own seconds: what all of `cuts` (the region computed, what the
 * pair has: pairedStretch) have of it, without the ends a scan skips. '' for the whole of it.
 */
export function eventsPart(recording: { offset: number; seconds: number | undefined }, cuts: readonly Stretch[]): string {
    const length = recording.seconds ?? Infinity;
    const first = SKIPPED_ENDS_S, last = length - SKIPPED_ENDS_S;
    const start = Math.max(first, ...cuts.map(cut => cut.start - recording.offset)), end = Math.min(last, ...cuts.map(cut => cut.end - recording.offset));
    // (To 10 µs: an offset taken off a time leaves its last digits.)
    return start < first + 1e-5 && end > last - 1e-5 ? '' : `${start.toFixed(5)}-${end.toFixed(5)}`;
}

/** The event IDs left out per recording. */
export function excludedEvents(recipe: RecipeDocument | null | undefined): Readonly<Record<string, readonly number[]>> {
    const value = recipe?.[EXCLUDED_KEY];
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const out: Record<string, number[]> = {};
    for (const [key, ids] of Object.entries(value as Record<string, unknown>)) {
        const list = Array.isArray(ids) ? ids.filter((id): id is number => Number.isInteger(id)) : [];
        if (list.length) out[key] = list;
    }
    return out;
}

/** The IDs left out of one recording's events, sorted. */
export function excludedOf(recipe: RecipeDocument | null | undefined, key: string): number[] {
    return [...(excludedEvents(recipe)[key] ?? [])].sort((a, b) => a - b);
}

/** The events left out, a recording (and the channel it is compared as) of a trigger each, in the keys' order. */
export function excludedList(recipe: RecipeDocument | null | undefined): Array<{ trigger: string; path: string; channel: number | null; part: string; ids: number[] }> {
    return Object.entries(excludedEvents(recipe)).map(([key, ids]) => {
        const bar = key.indexOf('|'), hash = key.lastIndexOf('#');
        const [ch, part = ''] = key.slice(hash + 1).split('@');
        return { trigger: key.slice(0, bar), path: key.slice(bar + 1, hash), channel: ch === '*' ? null : Number(ch), part, ids: [...ids].sort((a, b) => a - b) };
    });
}

/** The Recipe with event `id` of the recording `key` left out (or back in). */
export function withEventExcluded(recipe: RecipeDocument, key: string, id: number, out: boolean): RecipeDocument {
    const copy = JSON.parse(JSON.stringify(recipe)) as RecipeDocument;
    const all: Record<string, number[]> = { ...excludedEvents(recipe) } as Record<string, number[]>;
    const ids = (all[key] ?? []).filter(item => item !== id).concat(out ? [id] : []).sort((a, b) => a - b);
    if (ids.length) all[key] = ids; else delete all[key];
    // A later trigger runs on what this one's events give: its events are others now, so its exclusions go.
    const triggers = runningTriggers(recipe).map(node => node.id);
    const later = new Set(triggers.slice(triggers.indexOf(key.split('|')[0]) + 1));
    if (triggers.includes(key.split('|')[0])) for (const other of Object.keys(all)) if (later.has(other.split('|')[0])) delete all[other];
    if (Object.keys(all).length) copy[EXCLUDED_KEY] = all; else delete copy[EXCLUDED_KEY];
    return copy;
}

/** The Recipe with no event left out. */
export function withoutExclusions(recipe: RecipeDocument): RecipeDocument {
    if (!(EXCLUDED_KEY in recipe)) return recipe;
    const copy = JSON.parse(JSON.stringify(recipe)) as RecipeDocument;
    delete copy[EXCLUDED_KEY];
    return copy;
}

/** Whether events of the recording were left out, but in another part of it than `key`'s: they are in again meanwhile. */
export function leftOutElsewhere(recipe: RecipeDocument | null | undefined, key: string): boolean {
    const whole = key.slice(0, key.lastIndexOf('#')) + key.slice(key.lastIndexOf('#')).split('@')[0];
    const all = Object.keys(excludedEvents(recipe));
    return !all.includes(key) && all.some(other => other === whole || other.startsWith(`${whole}@`));
}

/** Whether the time slice runs before trigger `trigger`: its events are found in the region, else in the whole recording. */
export function eventsInRegion(recipe: RecipeDocument, trigger: string): boolean {
    const chain = recipeChain(withoutBypassed(recipe));
    const slice = chain.findIndex(node => node.operation === TIME_SLICE);
    return slice >= 0 && slice < chain.findIndex(node => node.id === trigger);
}

/** The triggers that run (not bypassed), in the chain's order. */
export function runningTriggers(recipe: RecipeDocument | null | undefined): RecipeNode[] {
    return recipe ? recipeChain(withoutBypassed(recipe)).filter(node => node.operation === TRIGGER) : [];
}

/**
 * What the events are found by: the steps that run up to the last trigger and their settings, and the region where
 * the chain slices one (none while the region chip is bypassed: the whole file). Another condition finds other
 * events, so the ones left out no longer name the same.
 */
export function eventCondition(recipe: RecipeDocument | null | undefined, region: unknown): string {
    const last = runningTriggers(recipe).at(-1);
    if (!recipe || !last) return '';
    const chain = recipeChain(withoutBypassed(recipe));
    const upto = chain.slice(0, chain.findIndex(node => node.id === last.id) + 1);
    const slice = upto.find(node => node.operation === TIME_SLICE);
    const sliced = !!slice && !bypassedSteps(recipe).includes(slice.id);
    return JSON.stringify([upto.map(node => [node.id, node.operation, node.version, node.params]), sliced ? region ?? null : null]);
}

/** Whether an edit from `before` to `after` changes what finds the events while some are left out. */
export function exclusionsLapse(before: RecipeDocument | null | undefined, beforeRegion: unknown, after: RecipeDocument, afterRegion: unknown): boolean {
    return Object.keys(excludedEvents(after)).length > 0 && eventCondition(before, beforeRegion) !== eventCondition(after, afterRegion);
}

/** The id of the drop after trigger `trigger`. */
export const dropNode = (trigger: string): string => `${DROP_NODE}-${trigger}`;

/** Events of one trigger to drop. */
export interface EventDrop { trigger: string; ids: readonly number[] }

/**
 * The run Recipe with each drop's IDs dropped right after its trigger (wandas.segments.drop), for the steps after it
 * that take the events together (a mean, a transfer function). A drop of no IDs is left out, unless `keepEmpty`
 * (a recording paired with another at a later step: both Recipes have the same steps). The Recipe as it is without one.
 */
export function withDroppedEvents(recipe: RecipeDocument, drops: readonly EventDrop[], keepEmpty = false): RecipeDocument {
    const chain = recipeChain(recipe);
    const wanted = drops.filter(drop => (keepEmpty || drop.ids.length > 0) && chain.some(node => node.id === drop.trigger && node.operation === TRIGGER));
    if (!wanted.length) return recipe;
    const copy = JSON.parse(JSON.stringify(recipe)) as RecipeDocument & { nodes: RecipeNode[]; output: string };
    for (const { trigger, ids } of wanted) {
        const id = dropNode(trigger);
        copy.nodes = copy.nodes.filter(node => node.id !== id);
        copy.nodes.forEach(node => { node.inputs = node.inputs.map(item => (item === trigger ? id : item)); });
        const at = copy.nodes.findIndex(node => node.id === trigger);
        copy.nodes.splice(at + 1, 0, { id, operation: SEGMENTS_DROP, version: 1, inputs: [trigger], params: { $type: 'map', entries: [['event_ids', { $type: 'list', items: [...ids] }]] } } as RecipeNode);
        if (copy.output === trigger) copy.output = id;
    }
    return copy;
}
