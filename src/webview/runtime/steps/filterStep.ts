/**
 * A filter step's cutoffs, for the curve drawn over the spectrum while the step's settings are open
 * (compare/filterCurve.ts): which steps have a curve, their cutoffs, and the values a cutoff can take. The curve's
 * own values are wandas' (common/filterResponses.ts).
 */
import type { FilterCurveOf } from '../../../shared/utils/audioTarget';
import type { RecipeStep } from '../../../shared/recipe/recipeSteps';

/** The cutoffs of each filter with a curve, by wandas' parameter names, the lower first. */
const CUTOFFS: Readonly<Record<FilterCurveOf['operation'], readonly string[]>> = {
    'wandas.audio.highpass_filter': ['cutoff'],
    'wandas.audio.lowpass_filter': ['cutoff'],
    'wandas.audio.bandpass_filter': ['low_cutoff', 'high_cutoff'],
    'wandas.audio.bandstop_filter': ['low_cutoff', 'high_cutoff'],
};

export interface Cutoff { name: string; hz: number }

/** The filter whose settings are open, as the form stands. */
export interface OpenFilter {
    of: FilterCurveOf;
    cutoffs: readonly Cutoff[];
}

const isFilter = (operation: string): operation is FilterCurveOf['operation'] => operation in CUTOFFS;

/** Whether a step is a filter with a curve. */
export const hasCurve = (step: RecipeStep): boolean => isFilter(step.operation);

/** Whether a step gives a spectrum of levels, which a filter's curve can be drawn over. */
export const isSpectrum = (step: RecipeStep): boolean => step.output === 'SpectralFrame' && step.invalid === undefined && !step.bypassed;

/** The filter a step runs; null: not one with a curve, or its settings (or the recordings' rate) make none. */
export function openFilter(step: RecipeStep): OpenFilter | null {
    const { operation, sampleRate } = step;
    if (!isFilter(operation) || step.invalid !== undefined || sampleRate === undefined) return null;
    const values = Object.entries(step.params).filter((entry): entry is [string, number] => typeof entry[1] === 'number');
    const params = Object.fromEntries(values);
    const cutoffs = CUTOFFS[operation].map(name => ({ name, hz: params[name] }));
    return cutoffs.every(cutoff => Number.isFinite(cutoff.hz)) ? { of: { operation, params, sampleRate }, cutoffs } : null;
}

/** Two cutoffs of one filter stay this far apart. */
const APART = 1.01;

const threeDigits = (hz: number): number => Number(hz.toPrecision(3));

/**
 * The value a cutoff takes for a handle put at `hz`: three significant digits, above 0, below half the sampling rate,
 * and on its own side of the filter's other cutoff.
 */
export function cutoffAt(filter: OpenFilter, name: string, hz: number): number {
    const nyquist = filter.of.sampleRate / 2, at = filter.cutoffs.findIndex(cutoff => cutoff.name === name);
    const least = at > 0 ? filter.cutoffs[at - 1].hz * APART : Math.min(1, nyquist / 1000);
    const most = at < filter.cutoffs.length - 1 ? filter.cutoffs[at + 1].hz / APART : nyquist * 0.999;
    // (Typed closer to its neighbour or to an end than a handle goes: there is no room, and it stays.)
    if (least > most) return filter.cutoffs[at].hz;
    const rounded = threeDigits(hz);
    // (A limit is not rounded past itself: 22050 × 0.999 to three digits could be over it.)
    return rounded < least ? Number(least.toPrecision(5)) : rounded > most ? Number(most.toPrecision(5)) : rounded;
}
