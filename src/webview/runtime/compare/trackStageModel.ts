/**
 * The track view's "steps" mode without its DOM: what it remembers (TrackStageState), which step it shows, which
 * file it compares, the region it compares over, and the scans (StageSpec) its pictures are asked for with.
 */
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { EntryRegion } from '../../../shared/analysis/entryScan';
import { activeSlotReferenced, recipeKey, recipeNodes, recipeSteps, slotReferenced, TIME_SLICE, type RecipeStep, type StepLimits } from '../../../shared/recipe/recipeSteps';
import { catalogOperation, INPUT_FRAME } from '../../../shared/recipe/recipeCatalog';
import { withChannel } from '../../../shared/recipe/channelSelection';
import { withSettledStart } from '../../../shared/recipe/settledStart';
import { INPUT_STAGE, recipeWithout } from '../steps/stepBarModel';
import type { StageSpec } from './stageSource';
import { FULL_PLOT_WINDOW, type PlotWindow } from '../common/plotInteraction';
import type { NormalizedRange } from '../common/waveformInteraction';
import { regionKey } from './compareBasics';
import { MEMBER_LINES_MOST, type BandOf, type SpreadDrawn } from '../../charts/compareOverlay';

/** The Recipe the entry table scans with, the one its scans run (the steps that cannot run left out), and the failures. */
export interface StageRecipe { recipe: RecipeDocument; runRecipe?: RecipeDocument; failed?: Readonly<Record<string, string>> }

/** What the mode remembers between paints. */
export interface TrackStageState {
    on: boolean;
    /** The step chosen on the bar (null: the chain's end, as the comparison first opens). */
    stage: string | null;
    overlaid: boolean;
    showDiff: boolean;
    /** How a base group's recordings are drawn, once chosen; null: by how many they are (spreadShown). */
    spread: SpreadDrawn | null;
    /** What the band is of: the smallest to the largest recording, or the 95 % interval of their mean. */
    bandOf: BandOf;
    /** The plots' shared zoom (the overlay's, the lanes' side by side, and the Δ pane's horizontal part). */
    window: PlotWindow;
    /** The Δ pane's own vertical zoom: its axis is the difference, not the overlay's level. */
    diffY: NormalizedRange;
    /** The lanes' own zoom while they sit under a trigger's events: their time is the recording's, not the trigger's. */
    lanesWindow: PlotWindow;
    /** The slot held to compare it for a moment, over the one the comparison is on (state/comparison.ts). */
    held: number | null;
    /** The step held to see the chain without it. */
    heldStep: RecipeStep | null;
    /** Large base groups the user asked to scan, and the one on screen. */
    baseAllowed: Set<string>;
    gateKey: string | null;
}

/** From this many recordings on, a group's spread is a band when nothing is chosen; under it, each is a line. */
export const SPREAD_BAND_FROM = 5;

/** How a base group of `count` recordings is drawn (`declared`: with those that could not be read): as chosen, but for a group of too many to have a line each. */
export const spreadShown = (chosen: SpreadDrawn | null, count: number, declared = count): SpreadDrawn => (declared > MEMBER_LINES_MOST ? 'band' : chosen ?? (count < SPREAD_BAND_FROM ? 'lines' : 'band'));

/** A base group's spread; `bandOf`: what its band is of, null where none is drawn. */
export interface GroupSpread { shown: SpreadDrawn; count: number; bandOf: BandOf | null }

/** A base group's spread, as drawn and as its buttons show it (stageControls.ts; `count`: every recording declared, a line each); null for a base of one recording, which has none. */
export function spreadOfGroup(chosen: SpreadDrawn | null, count: number, declared: number, bandOf: BandOf = 'range'): GroupSpread | null {
    if (count < 2) return null;
    const shown = spreadShown(chosen, count, declared);
    return { shown, count: declared, bandOf: shown === 'lines' ? null : bandOf };
}

/** Every plot of the mode zoomed out to the whole of each axis. */
export const WHOLE_ZOOM: Pick<TrackStageState, 'window' | 'diffY' | 'lanesWindow'> = { window: FULL_PLOT_WINDOW, diffY: FULL_PLOT_WINDOW.y, lanesWindow: FULL_PLOT_WINDOW };

export function initialStageState(): TrackStageState {
    return { on: false, stage: null, overlaid: true, showDiff: false, spread: null, bandOf: 'range', ...WHOLE_ZOOM, held: null, heldStep: null, baseAllowed: new Set(), gateKey: null };
}

/**
 * The mode opened for a comparison, on `stage`; without one, on the step shown last (the first time, the chain's end:
 * the result, such as the average spectrum, where a difference can be seen). The rest of what it showed before is forgotten.
 */
export function openStageState(state: TrackStageState, stage: string | undefined): void {
    Object.assign(state, { stage: stage ?? state.stage, held: null, heldStep: null, ...WHOLE_ZOOM, overlaid: true });
}

/**
 * The step shown: the input, a step that cannot run (shown as such), the step before a bypassed one, else the step
 * chosen, or the chain's end (the input when no step of the chain runs: the chain gives it back as it is).
 */
export function chosenStage(recipe: RecipeDocument, limits: StepLimits, stage: string | null): string {
    const all = recipeSteps(recipe, limits);
    const steps = all.filter(step => step.invalid === undefined && !step.bypassed);
    if (stage === INPUT_STAGE) return INPUT_STAGE;
    const at = all.findIndex(step => step.id === stage);
    // A step that cannot run is shown as such (paint says why); a bypassed one, as the chain gives it there: the step before.
    if (stage !== null && at >= 0 && all[at].invalid !== undefined) return stage;
    if (at >= 0 && all[at].bypassed) return all.slice(0, at).reverse().find(step => step.invalid === undefined && !step.bypassed)?.id ?? INPUT_STAGE;
    return stage && steps.some(step => step.id === stage) ? stage : steps.at(-1)?.id ?? INPUT_STAGE;
}

/** The compared line: the slot held or tapped, else the first compared among the tracks. */
export function comparedPath(slots: readonly (string | null)[], trackPaths: readonly string[], held: number | null, compared: number): string | null {
    const present = (slot: number): boolean => !!slots[slot] && trackPaths.includes(slots[slot]);
    const slot = held !== null && present(held) ? held : present(compared) ? compared : slots.findIndex((_, at) => at > 0 && present(at));
    return slots[slot] ?? null;
}

/** The Recipe a picture is scanned with: the run Recipe, with a get_channel step for one channel and the start of a sharpness trimmed. `editor` is the bar's. */
export function channelRecipe(recipe: RecipeDocument | undefined, ch: number | null, editor: RecipeDocument | undefined): RecipeDocument | undefined {
    if (!ch) return recipe && withSettledStart(recipe);
    const own = recipe ?? editor;
    // A step measured against the base slot pairs one channel of each recording: the channel row's goes on.
    return own ? withSettledStart(withChannel(own, ch, activeSlotReferenced(editor).length > 0)) : undefined;
}

/**
 * The channel (from 1, as `stageSpec` and `withChannel` count) of the recording drawn under a trigger's events: the
 * compared channel row's, else the one the trigger watches. The trigger's own `channel` counts from 0 (wandas'
 * index): the channel held against its level is that index + 1, never the recording's channels averaged (what "no
 * channel" would ask for).
 */
export function watchedChannel(row: number | null, triggerChannel: unknown): number {
    return row ?? (typeof triggerChannel === 'number' && triggerChannel >= 0 ? Math.floor(triggerChannel) : 0) + 1;
}

/**
 * The scan for step `id` over `region`, one channel or all: it describes the step's result (what it is, its events,
 * the key of its kept answer), with no drawn point. The comparison's figures are the figure service's.
 */
export function stageSpec(recipe: StageRecipe | null, region: EntryRegion | null, id: string, ch: number | null = null): StageSpec {
    const run = channelRecipe(recipe?.runRecipe, ch, recipe?.recipe);
    return { key: `stage|${recipeKey(run)}|${regionKey(region)}|${id}`, message: { ...(run ? { recipe: run } : {}), ...(region ? { region } : {}), stage: id } };
}

/** What holding `step` draws: the chain without it (and the steps that then cannot run), on the step on screen `id`. */
export function holdStageSpec(recipe: StageRecipe | null, id: string | null, step: RecipeStep, limits: StepLimits, region: EntryRegion | null, ch: number | null = null): StageSpec | undefined {
    if (!recipe || !id || step.operation === TIME_SLICE) return undefined;
    const steps = recipeSteps(recipe.recipe, limits).filter(item => item.invalid === undefined);
    const at = steps.findIndex(item => item.id === id);
    const shownOf = step.id === id ? steps[at - 1]?.id : id;
    if (!shownOf) return undefined;
    const unselected = recipeWithout(recipe.runRecipe ?? recipe.recipe, step.id, shownOf, limits, slotReferenced(recipe.recipe));
    if (!unselected) return undefined;
    // With a channel there is a Recipe to pick it from: the one without the step.
    const without = channelRecipe(unselected, ch, recipe.recipe) ?? unselected;
    return { key: `hold|${recipeKey(without)}|${regionKey(region)}|${shownOf}`, message: { recipe: without, ...(region ? { region } : {}), stage: shownOf } };
}

/** The Frames with no time axis: a value of the whole recording, wherever on the timeline it stands. */
const TIMELESS_FRAMES: readonly string[] = ['SpectralFrame', 'NOctFrame', 'CepstralFrame', 'CoherenceFrame', 'TransferFunctionFrame', 'CrossSpectralFrame', 'CrossCorrelationFrame'];

/** Whether two recordings are paired over what both have on the tracks' timeline (placedSpec asks so): not each over the region's own part. */
export const pairPlaced = (offsets: ReadonlyMap<string, number> | undefined, region: boolean, own: string, other: string): boolean =>
    !!offsets?.size && (region || !!offsets.get(own) || !!offsets.get(other));

/**
 * A recording's scan at its place on the tracks' timeline. `offsets`: the time offsets set on the tracks, by file (none
 * of 0). A scan no offset bears on is asked as it is: no track has one; or this file (and the one it is paired with) has
 * none and no region is set; or its step gives one value of the whole recording (`frame`: the Frame the step gives).
 * With a region every file is asked at its place, 0 too: the region is of the timeline, and each gives the part it has.
 */
export function placedSpec(spec: StageSpec, offsets: ReadonlyMap<string, number> | undefined, filePath: string, frame: string | undefined): StageSpec {
    if (!offsets?.size) return spec;
    const { region, reference } = spec.message;
    const own = offsets.get(filePath) ?? 0, theirs = reference ? offsets.get(reference.filePath) ?? 0 : 0;
    const timeless = !reference && frame !== undefined && TIMELESS_FRAMES.includes(frame);
    if (reference ? !pairPlaced(offsets, !!region, filePath, reference.filePath) : !region && (!own || timeless)) return spec;
    return {
        key: `${spec.key}|at|${own}${reference ? `|${theirs}` : ''}`,
        message: { ...spec.message, offsetSeconds: own, ...(reference ? { reference: { ...reference, offsetSeconds: theirs } } : {}) },
    };
}

/** wandas' STFT: what makes a sound's spectrogram, and the average spectrum (welch) whose FFT it is taken with. */
const STFT = 'wandas.audio.stft';
const WELCH = 'wandas.audio.welch';
/** The steps that make a spectrum of the sound itself: an average spectrum, the whole sound's spectrum, 1/N-octave band levels. */
const SOUND_SPECTRA: readonly string[] = [WELCH, 'wandas.audio.fft', 'wandas.audio.noct_spectrum'];
/** What an STFT shares with the average spectrum it stands in for: the same FFT length and window, so their frequency points are the same. */
const STFT_OF_WELCH: readonly string[] = ['n_fft', 'window', 'win_length'];

/** Whether `step` makes a spectrum of the sound itself (not of another spectrum, a pair of channels or the base slot): the sound it is made of has a spectrogram. */
export function spectrumOfSound(step: RecipeStep | undefined): boolean {
    return !!step && step.invalid === undefined && !step.bypassed && step.reference === undefined && step.input === INPUT_FRAME && SOUND_SPECTRA.includes(step.operation);
}

/**
 * The scan for the spectrogram of the sound step `id`'s spectrum is made of: `own` (the scan of that step) with the
 * step itself taken by wandas' STFT, so every step before it (the region, the filters, the channel) is the same and
 * the picture is of the very sound the spectrum is of. An average spectrum's FFT length and window are the STFT's
 * too; any other step's STFT is wandas' own. `entry`: the Recipe a scan that names none is run with (the entry's
 * own). Undefined where there is no Recipe, no such step or no STFT.
 */
export function spectrogramSpec(own: StageSpec, id: string, entry?: RecipeDocument): StageSpec | undefined {
    const stft = catalogOperation(STFT);
    const recipe = own.message.recipe ?? entry;
    if (!stft || !recipe || !recipeNodes(recipe).some(node => node.id === id)) return undefined;
    const copy = JSON.parse(JSON.stringify(recipe)) as RecipeDocument;
    for (const node of recipeNodes(copy)) {
        if (node.id !== id) continue;
        node.params.entries = node.operation === WELCH ? node.params.entries.filter(([name]) => STFT_OF_WELCH.includes(name)) : [];
        node.operation = STFT;
        node.version = stft.version;
    }
    return { key: `spectrogram|${own.key}`, message: { ...own.message, recipe: copy } };
}

/** The recordings by the scan each is asked with, so that those scanned alike are asked for in one asking; one with no scan is left out. */
export function scannedAlike(paths: readonly string[], specOf: (path: string) => StageSpec | undefined): Array<{ wanted: StageSpec; paths: string[] }> {
    const asked = new Map<string, { wanted: StageSpec; paths: string[] }>();
    for (const path of paths) {
        const wanted = specOf(path);
        if (wanted) asked.set(wanted.key, { wanted, paths: [...(asked.get(wanted.key)?.paths ?? []), path] });
    }
    return [...asked.values()];
}
