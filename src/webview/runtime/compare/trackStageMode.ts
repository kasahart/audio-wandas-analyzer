/**
 * The comparison (the track view's "steps" mode): the tracks shown as one step of the scan Recipe, the step chosen
 * on a step bar above them. Tracks keep the entry table's roles: slot 0 (or the compared file's condition, as a
 * median) is the base, blue; slots 1–3 yellow, purple, magenta.
 *
 * Every figure here is a Figure (docs/figure-list.md): this file decides WHAT is compared
 * (the step, the recordings, their roles, the scans to ask) and hands it to screens/compareOverlay.ts and
 * screens/triggerLanes.ts, which declare the figure (charts/) and show the figure service's one picture in a Figure
 * (figure/). Overlaid (the default) the base and the tracks are lines of one Figure with their Δ lane under it on
 * request; a lane a recording otherwise; images are always a lane a recording. With no figure to show it says why in
 * one message line. It draws nothing itself and reads no value.
 *
 * Each recording's scan (stageSource.ts) describes the step's result (stage_view.py `describe`: its Frame, kind,
 * axes, events, level identity) and names the key of its kept answer (`data`), with no drawn point.
 */
import type { ExportedFile } from '../common/hostMessaging';
import { isCondition, subjectOf } from '../../../shared/dataset/conditions';
import { fileOfKey, type LineKey } from '../../../shared/dataset/datasetTable';
import { addedSlot, roleOfLine, roleSlot, slotOfLine, slotShowing } from '../common/entrySlots';
import type { ComparisonState } from '../../state/comparison';
import { LARGE_BASE, LARGE_BASE_S } from '../common/unaskedLimit';
import { offsetText, secondsSpanText } from '../../../shared/utils/numberText';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import type { CompareScanMessage } from '../../../shared/analysis/entryScan';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { StageView } from '../../../shared/protocol/backendProtocol';
import type { EntryRegion } from '../../../shared/analysis/entryScan';
import { linesRead, withLeftOut, type ReadLine } from './compareManifest';
import { reportFigure, type ReportFigure } from './compareReport';
import { brokenStep, recipeChain, recipeKey, recipeSteps, SELECT_PAIR, TIME_SLICE, TRIGGER, type RecipeStep, type StepLimits } from '../../../shared/recipe/recipeSteps';
import { settledStep, settles, SETTLING_S } from '../../../shared/recipe/settledStart';
import { SKIPPED_ENDS_S, eventsInRegion, eventsKey, eventsPart, excludedOf, leftOutElsewhere, pairedStretch, withDroppedEvents, withEventExcluded, type EventDrop } from '../../../shared/recipe/eventExclusion';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import type { PictureGestures } from '../../screens/pictureFrame';
import { barFilterCurve } from './filterCurve';
import { createStepBar, invalidReason, runnableRecipe, stepChipLabel, stepLimits, INPUT_STAGE, type StepBar, type WholeEdits } from '../steps/stepBar';
import { createStageSource, linesOnFiles, type StageSpec } from './stageSource';
import type { BesideSteps } from '../common/keptComparison';
import { pictureSummary } from '../common/pictureSummary';
import { chosenStage, scannedAlike, comparedPath as comparedPathOf, holdStageSpec, initialStageState, openStageState, pairPlaced, placedSpec, spectrogramSpec, spectrumOfSound, spreadOfGroup, stageSpec, watchedChannel, WHOLE_ZOOM } from './trackStageModel';
import { conclusionLineHtml, createConclusionLine } from './conclusionLine';
import type { NearestRecording } from './nearestRecording';
import { reportCalibrated, type ReportResult, type ReportSources } from './reportPage';
import { stageControlsHtml, stagePanelHtml } from './stageControls';
import { createStepsFold, stepsFoldHtml } from './stepsFold';
import { createStageStack } from './stageStack';
import { createFocusWindow } from './focusWindow';
import type { LineHeard } from '../../screens/focusPicture';
import { createStageTable } from './stageTable';
import { comparedSets, type ComparedSets } from './comparedSets';
import { placeFigureTitles, writeFigureTitle } from './figureTitle';
import { colorOf, emptyStageText, leftFailedText, nothingComputedText, overlayLegendItems, paintBaseGate, paintStageControls, stageDom, stageModeHeadline, waitingText, writeStageLegend, type StageTrack } from './trackStagePainter';

export type { StageTrack } from './trackStagePainter';
import { pairLevelFrame, pictureLevelOf, type ExclusionReason, type FigureSet, type LevelInput } from '../common/figureModel';
import { zoomNormalizedRange, ZOOM_IN_FACTOR } from '../common/waveformInteraction';
import { keyRouterFor } from '../../shell/keyRouter';
import { COMPARE_KEYS, keyAction, PRESSABLE } from '../common/shortcuts';
import { legendHtml, type LegendItem } from './comparePanes';
import { regionLabel } from './compareBasics';
import { baseName } from '../../../shared/analysis/entryMetadata';
import { INPUT_FRAME } from '../../../shared/recipe/recipeCatalog';
import type { RegionPeak } from '../common/regionPeak';
import type { FilterResponses } from '../common/filterResponses';
import type { FigureAnswers } from '../../answers/figureRequests';
import { figureKey } from '../../answers/figureKeys';
import { createTriggerLanesScreen } from '../../screens/triggerLanes';

/** The least height (px) a recording's lane under a trigger's events has, with the gap to the next. */
const LANE_ROOM_PX = 122;
import type { StackRecording } from '../../screens/compareStack';
import { createCompareOverlayScreen, type ComparedSet, type OverlayPaint, type OverlayRecordings } from '../../screens/compareOverlay';
import { FigureExportDropped, type FigureKey } from '../../figure/index';
import { uncalibratedUnits } from '../../../shared/utils/format';
import { DIFF_COLOR, ROLE_COLORS } from '../../../shared/gui/roleColors';
import { countedSet, setCountText } from '../common/figureModel';
import { csvFile } from '../../../shared/utils/csv';

/** How many pictures in a row that lack a kept answer have its scan asked again (trackStageMode `askedAgain`). */
const LET_GO_ROUNDS = 2;

/** The size the spectrum overlay's PNG is drawn at (CSS px; with Δ, its lane takes its share of the height). */
const FIGURE_PNG_SIZE = { width: 1200, height: 700 };
import { rangePopoverStrings } from '../../../shared/i18n/strings';

/** The roles' colours: the base blue, slots 1–3 yellow, purple, magenta (as their cards and badges). */

/** What a line the new path's Figure draws is over, and what it measures (transport/figure_answers.py LINE_MODES). */
const FIGURE_ACROSS = ['frequency', 'time', 'quefrency', 'lag', 'band'];
const FIGURE_QUANTITIES = ['level', 'gain', 'value', 'coherence', 'cepstrum', 'correlation'];
/**
 * The steps the new path's Figure draws overlaid: lines over one axis (a spectrum, a metric or a level over time, a
 * cepstrum, and a channel pair's coherence, transfer function, cross spectrum and cross-correlation), and the sound
 * itself (time signals, a band each), and the levels of 1/N-octave bands (bars). Not yet: a trigger's events.
 */
/** A time signal: a description says so (`signal`); it carries no waveform to tell it by. */
const isSignal = (view: StageView): boolean => !!view.signal;
const figureSignal = (view: StageView): boolean => view.kind === 'line' && isSignal(view) && !view.events && !/Segments$/.test(view.frame);
const figureLines = (view: StageView): boolean => figureSignal(view) || ((view.kind === 'line' || view.kind === 'bar') && !isSignal(view) && !view.events && !/Segments$/.test(view.frame)
    && FIGURE_ACROSS.includes(view.x ?? '') && FIGURE_QUANTITIES.includes(view.quantity ?? ''));
/** The Frames that are such lines whatever their picture, known before any picture is in (a ChannelFrame is the sound itself or a series over time: its picture says which, and both are the Figure's). */
const FIGURE_FRAMES = new Set([INPUT_FRAME, 'SpectralFrame', 'NOctFrame', 'CepstralFrame', 'CoherenceFrame', 'TransferFunctionFrame', 'CrossSpectralFrame', 'CrossCorrelationFrame']);

export interface TrackStageDeps {
    document: Document; /** The page's frequency axis goes from log to linear. */ linearAxis?: () => void;
    window: Pick<Window, 'setTimeout' | 'requestAnimationFrame' | 'clearTimeout' | 'addEventListener'> & { performance: Pick<Performance, 'now'> };
    /** Watches the plots' own size: any layout change that resizes one (Δ, the step bar, a wrapped legend) draws it again. */
    ResizeObserver?: typeof ResizeObserver;
    strings: UiStrings;
    /** Scans only: the comparison asks for no combination here (its median, Δ and reads are the figure service's). */
    post(message: CompareScanMessage): void;
    /** The Recipe the entry table scans with, and the one its scans run (the steps that cannot run left out). */
    recipe(): { recipe: RecipeDocument; runRecipe?: RecipeDocument; failed?: Readonly<Record<string, string>> } | null;
    recipeChanged(recipe: RecipeDocument): void;
    /** The tracks on screen, in display order. */
    tracks(): StageTrack[];
    /**
     * The files chosen as tracks and how many of them are read (their track in, or failed): until each is, the
     * comparison has nothing of it to show, and says `text` (being read; the Python packages missing).
     */
    tracksRead?(): { read: number; total: number; text?: string };
    /** What is compared: the recordings in their slots, the one compared now, whether the base is the group's, and the region. */
    comparison: ComparisonState;
    /** The base of a compared file and its name. */
    basePaths(comparePath: string, group?: boolean): string[];
    /** The base group's recordings left out by the table's answers (another reference or axis), with why. */
    baseLeft?(comparePath: string, group: boolean): ReadonlyArray<{ path: string; reason: ExclusionReason }>;
    /** How many channels a file has (the table's rows of it): the spectrum overlay's keys say it to the figure service. */
    channelCount?(path: string): number | undefined;
    /** The base's title, with `more` of its recordings left out (a step picture failed, empty or on its way). */
    /**
     * The base's heading for the step figure's one set (entryBase.heading): its name and n, and who is left out why;
     * null while the group is not analysed here (gated): the base's name alone.
     */
    baseHeading(comparePath: string, group: boolean, set: FigureSet | null, drawn?: 'each' | 'mean'): string;
    /** The channel a file is drawn with when `comparePath` is compared: a slot's channel row, the base's members of that channel. */
    stageChannel?(path: string, comparePath: string | null, group?: boolean): number | null;
    /** How much audio these files are (seconds) and about how long analysing them takes (ms). */
    cost?(paths: readonly string[]): { seconds: number; ms: number };
    /** A file's name as the table has it (with its channel), its value on show and its memo, for the legend. */
    rowInfo?(path: string): { label: string; value: string; memo: string };
    /** A file's role chip for the legend (roleChip.ts): its role set from the comparison; and whether a folder's recordings are listed beside. */
    roleChip?(path: string): string; listed?(): boolean;
    /** Gives a recording a compare slot (a role chip's press): the one the slot held keeps its track. */
    setRole?(path: string, slot: number): void;
    /** Lists the compared files and their base on the entry table (its "Compared" filter). */
    showCompared(): void;
    /** The table's base choices (its base select's options and the one chosen), offered under the base group's ▾ beside the lines it changes; null while the rows are not grouped. */
    baseChoices?(): { html: string; value: string } | null;
    chooseBase?(value: string): void;
    /** Opens a wandas .recipe.json of the user's into the step bar (its recipe menu's last item). */
    openRecipe?(): void;
    /** Whether the track view is the screen in front (the entry table not over it). */
    inFront(): boolean;
    /** Its part the recordings compared are computed over: as far as the line compared now has it. */
    regionReached(region: EntryRegion, compared: string | null): EntryRegion;
    /** Esc: back to where the comparison was opened from (the tracks, or the entry table). */
    back(): void;
    /**
     * ▶ in the legend, or Space: plays the recording itself, over the region when one is set (■ stops it), on from
     * where it was stopped; `event`: a trigger's event, heard over its own stretch, the region left as it is;
     * `fromStart`: from the recording's (or the region's) start, wherever that was.
     */
    play?(path: string, event?: EntryRegion | null, fromStart?: boolean, at?: number | null): void;
    /** The recording playing, for the legend's ■. */
    playing?(): string | null;
    /** A recording heard from its picture, a track or not (tracks/pressedPlay.ts), and where its sound is. */
    heard?: LineHeard;
    /** Stops what sounds or waits to sound, wherever it was started; false: nothing did. `nearest`: what is heard for a median that is the base. */
    stopSound?(): boolean; playAtHand?(): void; nearest?: Pick<NearestRecording, 'now' | 'press' | 'none'>;
    /**
     * The Δ headline pressed: the band becomes the one every ▶ plays through and the compared recording plays
     * through it (over the region when one is set), `fromStart` as `play`; pressed again while that plays, it stops.
     */
    listenThrough?(path: string, band: { low: number; high: number }, fromStart?: boolean, of?: readonly string[]): void;
    /** The band every ▶ plays through now (null: the whole sound), for the headline's pressed state. */
    listenBand?(): { low: number; high: number; without?: boolean } | null;
    /** What a drag and a click on a spectrogram do, as on a track's row, and what the hint line says of them. */
    gestures: PictureGestures;
    pictureHint(): string;
    /** 「レシピをまとめて書き出す」: the chain taken out for the table's rows (its choice of rows opens on the table). */
    batch?(): void;
    /**
     * 報告に: the comparison written as a report folder (its slots, bases, memos and chain, over the region). Called at
     * the click with what the figure on show is of (the base it is measured against, the step it shows, the events left out): the words
     * are taken then, and the function it returns writes the folder with the figure once its exports have come
     * (null: none is drawn, a folder of words). So the words and the figure of a folder are of one moment.
     */
    report(region: EntryRegion | null, shown: { groupBase: boolean; stage: string | null; compared: string | null; eventsOut: ReadonlySet<string>; result: ReportResult; lines: readonly ReadLine[] }): (figure: ReportFigure | null) => void;
    /** The steps on the bar alone, as the folder's own Recipe files (its recipe menu's last item). */
    saveRecipe?(region: EntryRegion | null, shown: Omit<Parameters<TrackStageDeps['report']>[1], 'result' | 'lines'>, recipe: RecipeDocument | null): void;
    sampleRate(): number | undefined;
    /** The highest rate of the recordings (`sampleRate`: the lowest). */
    fastestRate?(): number | undefined;
    /**
     * What a file's pictures depend on beyond their spec: its version and calibration (stageSource.stageBasis). A
     * change asks its pictures again, so a picture of an earlier calibration or version is never drawn or read.
     */
    basis?(filePath: string): string;
    /**
     * The largest peak of the compared channels over the region, in their unit, read from every sample (regionPeak.ts):
     * where a new trigger starts (half of it). Calling it asks the backend for the samples, so it is called only when
     * the step bar can add a trigger (StepBarState.peak), never on a repaint.
     */
    peak?(region: EntryRegion | null): RegionPeak | undefined;
    /** A filter's gain (dB) at each frequency, for its curve (common/filterResponses.ts); without it no curve is drawn. */
    filterGains?: FilterResponses['gains'];
    /**
     * A step failed on a file (the scan names it): its chip is marked ⚠ with wandas' reason, as when the entry
     * table's scan fails there, so the plot says why rather than drawing nothing.
     */
    stepFailed?(step: string, reason: string): void;
    /** The fewest channels of the compared files: a step that compares two channels needs two. */
    channels?(): number | undefined;
    /** Shows or hides the track lanes (hidden while overlaid). */
    showLanes(visible: boolean): void;
    /**
     * The page's figure requests (answers/): every figure of the comparison is drawn by a Figure through them
     * (figure-design.md 第 4 節).
     */
    figures: FigureAnswers;
    rerender(): void;
    /** Another slot's comparison was chosen to be shown (a tap on 1–3): the line it holds. */
    comparedChanged?(line: string): void;
    hint(text: string): void;
    /** A recording's length (s) and sample rate (Hz), where they are known. */
    lengthOf?(filePath: string): { seconds: number; rate: number } | undefined;
    /**
     * The time offsets set on the tracks (s), by file, none of 0: the comparison is on the timeline the tracks show, each
     * recording drawn, compared and played at its own place there, and its region is of that timeline.
     */
    offsets?(): ReadonlyMap<string, number>;
    /** Whether the two spectrograms are laid over one another, as kept beyond the page; without it the choice is the page's, off at first. */
    stackKept?: { on(): boolean; set(on: boolean): void };
    /** Whether the bar of steps is open, kept with the page's settings; absent: open, for as long as this one lives. */
    stepsKept?: { open(): boolean; set(open: boolean): void };
    beside?: BesideSteps;
    /** A short notice that stays a moment (the task status): what an edit did besides what was asked. */
    notify?(text: string): void;
    /** The task status while something asked for runs (the report's files measured), until the next notice. */
    busy?(text: string): void;
    /** The task status when what was asked could not be done (a report whose files could not be measured). */
    failed?(text: string): void;
    /** Saves a file of the comparison (the spectrum overlay's PNG, or its CSV); `done` is said, its {name} the name saved under, once it is. */
    saveFile?(file: ExportedFile, done: string): void;
}

export interface TrackStageMode extends WholeEdits {
    /** The step bar, the layout controls and the overlaid plot, shown above the tracks while the mode is on. */
    root: HTMLElement;
    /** The step bar alone (kept for tests). */
    bar: HTMLElement; recipeName: StepBar['recipeName'];
    active(): boolean;
    setActive(on: boolean): void;
    paint(): void;
    handle(message: { type: string }): boolean;
    /** The sound of a recording that is no track went on. */
    soundMoved(): void;
    attach(surface: HTMLElement): void;
    /** The curve of the filter whose settings are open came in: painted again. */
    filterCurve(): void;
    /** Takes off its key context, its plots' gestures and its step bar's keys (the clean-up promise of keyRouter and attachPlotInteraction). */
    dispose(): void;
    /** The track's role: 0 the base, 1–3 a numbered slot; undefined for a track not slotted. */
    role(filePath: string): number | undefined;
    /** Shows the comparison of the slot (1–3) that holds a recording, as a tap on its number does; a recording in none of them changes nothing. */
    showCompared(filePath: string, line?: string): void;
    /** Plays a line's recording over the comparison's region, as its legend's ▶ does (again stops it); without a line, the recording compared, as Space does. False where there is none to play. */
    play(line?: string, at?: number | null): boolean;
    /** The row play() plays when none is named: the recording compared now, or null. */
    playTarget(): string | null;
    /** Whether the comparison has a region of its own (playback keeps to it). */
    hasRegion(): boolean;
    /** Opens the mode for a comparison from the entry table, on `stage` (the chain's end without one). */
    open(stage?: string): void;
    /** Puts an opened Recipe in the step bar as one edit (↶ brings the chain before it back) and shows its end. */
    openRecipe(recipe: RecipeDocument, said: string, region?: EntryRegion | null, file?: string): void;
    /** Writes the comparison as a report folder. */
    report(): void;
    /**
     * The spectrum overlay's PNG or CSV, from the figure service (the new path); a hint where there is none. The menu
     * offers the PNG; the CSV is in the report folder, and alone only for the tests (the test action `export-figure`).
     */
    exportFigure(kind: 'png' | 'csv'): void;
    /** What the comparison shows, for tests. */
    snapshot(): TrackStageSnapshot;
}

export interface TrackStageSnapshot {
    open: boolean;
    comparing: string | null;
    base: string | null;
    headline: string;
    stage: string | null;
    frame: string | null;
    kind: string | null;
    /** The compared file's picture: how many points have a value, and their median. */
    stageValues: number;
    stageMedian: number | null;
    /** Steps of the chain marked as left out (orange !). */
    invalidSteps: number;
}

/** A press shorter than this is a tap (compare that slot); longer is a hold (compare it until released), as on the entry table. */
const TAP_MS = 250;

/** The Frames drawn as images (stage_view.py's heatmaps): they are not overlaid, each stays in its track's lane. */
const IMAGE_FRAMES = new Set(['SpectrogramFrame', 'CepstrogramFrame', 'RoughnessFrame']);

export function createTrackStageMode(deps: TrackStageDeps): TrackStageMode {
    const { strings, document } = deps;
    const state = initialStageState();
    const { comparison } = deps;
    /** Every plot of the comparison back to its whole. */
    const wholeZoom = (): void => { Object.assign(state, WHOLE_ZOOM); stack.wholeZoom(); lanesScreen.reset(); };
    const limits = (): StepLimits => stepLimits({ sampleRate: deps.sampleRate(), fastestRate: deps.fastestRate?.(), channels: deps.channels?.(), failed: deps.recipe()?.failed });
    /** The part of the files compared: the region's, as far as they have it. */
    // (Of the slots alone: asked for every picture. A line that is hidden or not read gives way in regionReached.)
    const comparedSlot = (): string | null => { const slots = comparison.slots(); return comparedPathOf(slots, slots.filter(line => line !== null), state.held, comparison.compared()); };
    const liveRegion = (): EntryRegion | null => { const region = comparison.region(); return region && deps.regionReached(region, comparedSlot()); };
    const basis = (filePath: string): string => deps.basis?.(filePath) ?? '';
    const offsetOf = (line: string): number => deps.offsets?.().get(fileOfKey(line)) ?? 0;
    // The comparison's lines are row keys (#1027): its pictures are asked of their files, each line's channel being in
    // its spec's Recipe (the head get_channel), so two lines of one file are two asks and never share a picture.
    const source = linesOnFiles(createStageSource('track-stage', message => deps.post(message), () => deps.rerender(), basis));
    const stepBar = createStepBar({
        document, strings, mode: 'compare',
        onChange: recipe => deps.recipeChanged(recipe),
        notify: text => deps.notify?.(text),
        onOpened: held => foldSteps(undefined, held),
        onStepSelect: step => { state.stage = step.id; wholeZoom(); deps.rerender(); },
        // A step added or moved is shown at once: its result is what the user wants to see next.
        onStepShown: id => { state.stage = id; wholeZoom(); deps.rerender(); },
        // Holding a step shows the picture on screen without it (the step before it, when it is the one on screen).
        canHold: step => !!holdSpec(step),
        onStepHold: step => { state.heldStep = step; deps.rerender(); },
        // (The bar's own edit, which its ↶ has already.)
        onRegionSet: next => { wholeZoom(); comparison.quietly(() => comparison.setRegion(next)); deps.rerender(); },
        ...(deps.beside ? { whole: { put: (target: unknown, here: unknown) => deps.beside?.put(target, here), settle: () => deps.beside?.settle?.(), missed: () => deps.beside?.missed?.() ?? false, anywhere: () => deps.beside?.anywhere?.() ?? false, shown: () => state.on && deps.inFront(), now() { const recipe = deps.recipe()?.recipe; return recipe ? { recipe, region: comparison.region(), ...(state.stage === null ? {} : { stage: state.stage }), beside: deps.beside?.now() } : null; } } } : {}),
        onInputSelect: () => { state.stage = INPUT_STAGE; wholeZoom(); deps.rerender(); },
        presets: true,
        onFilter: () => filterCurve.paint(),
        ...(deps.openRecipe ? { openRecipe: () => deps.openRecipe?.() } : {}),
        ...(deps.saveRecipe ? { saveRecipe: () => { const recipe = deps.recipe()?.recipe; deps.saveRecipe?.(...written(), recipe ? runnableRecipe(recipe, limits()) : null); } } : {}),
    });
    stepBar.element.classList.add('track-stage-bar');
    const root = document.createElement('div');
    root.className = 'track-stage';
    root.hidden = true;
    // Focused as the comparison opens from the table (not a stop of Tab): the controls are the next ones Tab reaches.
    root.innerHTML = `<div class="track-stage-controls" role="group" aria-label="${escapeHtml(strings.btnStage)}" tabindex="-1">`
        + stepsFoldHtml(strings)
        + stageControlsHtml(strings)
        // One place for the row's words, as wide as the controls leave it whatever is written there (the plots never
        // move for a word): the note, and at its end the pointer's readout on the plots below (R7), in this row above
        // them as the cursor spectrum's is in its header.
        + `<span class="track-stage-words"><span class="compare-value track-stage-headline" data-stage-headline></span>`
        + `<span class="plot-readout" data-plot-readout hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span></span></div>`
        + stagePanelHtml(strings);
    root.prepend(stepBar.element);
    root.insertAdjacentHTML('afterbegin', conclusionLineHtml(strings, fillTemplate(strings.compareReportHint, { ends: SKIPPED_ENDS_S })));
    const dom = stageDom(root, stepBar.element);
    const { query, panel } = dom;
    let stepsOpen = true;
    const fold = createStepsFold(root, stepBar.element, query<HTMLElement>('[data-action="stage-steps"]'), strings, deps.stepsKept ?? { open: () => stepsOpen, set: next => { stepsOpen = next; } });
    /** No picture is drawn of the step on screen, or a step cannot run: the steps say why, and are where it is put right. */
    let stepsNeeded = false;
    function foldSteps(needed = stepsNeeded, held = false): void {
        stepsNeeded = needed;
        fold.paint(stepBar.chain(), needed || stepBar.opened(), held);
    }
    // What is compared; where the two differ most is read when asked for, the Δ drawn or not (deltaHeadline.ts).
    const conclusion = createConclusionLine(query<HTMLElement>('[data-stage-figure-head]'), strings);
    /** The recordings of the comparison on show, and what the levels are in: the Δ's two sides, and the other compare slots' (none with no figure drawn). */
    let reported: ReportSources = { sides: [], slotted: [], lines: () => [] };
    /** The base's line, where it is one recording: what its ▶ in the first line plays. */
    let basePath: string | null = null, baseHeard: string | null = null;
    // The comparison's Figure (screens/compareOverlay.ts): the overlay and its Δ lane, or a lane a recording; under a
    // trigger's events, a second Figure of the recordings as the trigger takes them (screens/triggerLanes.ts).
    /** The event's line the Figure's pointer reads now (a trigger's events on the new path), or none. */
    let figureEvent: { out: boolean } | null = null;
    /**
     * A picture counted kept answers as let go (the backend's store made room): the scans they came with are forgotten
     * and asked again, for at most LET_GO_ROUNDS pictures in a row that lack an answer (answers too many to be kept
     * together would otherwise be asked for in turn, for ever); a picture that holds every answer it declares starts
     * the count again. The recording stays counted as left out meanwhile.
     */
    const askedAgain = (): ((keys: readonly string[]) => void) => {
        let rounds = 0;
        return keys => {
            if (!keys.length) { rounds = 0; return; }
            if (rounds >= LET_GO_ROUNDS) return;
            rounds += 1;
            source.forgetData(keys);
            deps.rerender();
        };
    };
    // The curve of the filter whose settings are open, over the spectra: the handles are the form's own.
    const filterCurve = barFilterCurve(document, stepBar, strings, (of, frequencies) => deps.filterGains?.(of, frequencies));
    const overlayScreen = createCompareOverlayScreen({
        over: filterCurve,
        document, place: 'compare', host: query<HTMLElement>('[data-stage-figure]'), readout: query<HTMLElement>('.track-stage-controls [data-plot-readout]'),
        headlineChanged: () => syncDeltaListen(), linearAxis: deps.linearAxis,
        gestures: deps.gestures, tableView: createStageTable(document, query<HTMLElement>('[data-stage-figure]'), strings),
        zoomAttributes: root, drawnAttribute: stepBar.element, legendElement: query<HTMLElement>('[data-stage-legend]'),
        // Where the pointer is says what it can do there, as on every plot of the comparison.
        // (On an event's line of a trigger's, what a click on it does.)
        hint: where => { if (where) deps.hint(where === 'picture' ? deps.pictureHint() : where !== 'plot' ? strings.compareHintAxis : figureEvent ? (figureEvent.out ? strings.stageEventClickIn : strings.stageEventClickOut)  : focus.hintNow() ?? strings.compareHintPlot); },
        // The UI's strings, by the names the Figure's words have (figure.ts FigureWords).
        answers: deps.figures, words: { ...strings, range: rangePopoverStrings(strings) }, leftOtherReference: strings.stageLeftOtherReference, label: strings.ariaStageOverlayCanvas, ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}),
        // The Figure's range goes with the comparison's zoom it was set under: a zoom of every plot back to the whole
        // (WHOLE_ZOOM: a step or the region changed, the comparison opened) puts another window in its place.
        zoom: () => state.window,
        freshZoom: () => { state.window = { ...state.window }; return state.window; },
        wholeZoom: () => { wholeZoom(); deps.rerender(); },
        rerender: () => deps.rerender(),
        letGo: askedAgain(),
    });
    /** The lanes under a trigger's events on the new path: a Figure of its own (the recording's time across). */
    let figureLanesWindow = '0.000-1.000 0.000-1.000';
    const lanesScreen = createTriggerLanesScreen({
        document, host: query<HTMLElement>('[data-stage-lanes-figure]'), readout: query<HTMLElement>('[data-stage-lanes-figure-head] [data-plot-readout]'),
        hint: where => { if (where) deps.hint(where !== 'plot' ? strings.compareHintAxis : strings.compareHintPlot); },
        answers: deps.figures, words: { ...strings, range: rangePopoverStrings(strings) }, strings, label: strings.ariaStageOverlayCanvas, ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}),
        // A reset is every plot's (R13): the events' plot above goes back to its whole too.
        wholeZoom: () => { wholeZoom(); deps.rerender(); },
        letGo: askedAgain(),
        drawn: (lanes, part) => { figureLanesWindow = `${part.x} ${part.y}`; if (lanesScreen.shown()) { root.dataset.lanesMarked = String(lanes); root.dataset.lanesWindow = figureLanesWindow; } },
    });
    // The choice to lay the compared recording's spectrogram over the base's (stageStack.ts): its button after the
    // comparison's own switches, its picture above the comparison's lines.
    let stackOn = false;
    const stack = createStageStack({
        document, strings, figures: deps.figures, ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}),
        hint: text => deps.hint(text), rerender: () => deps.rerender(), letGo: askedAgain(),
        kept: deps.stackKept ?? { on: () => stackOn, set: next => { stackOn = next; } },
        gestures: deps.gestures, pictureHint: () => deps.pictureHint(),
        layOver,
        ...(deps.saveFile ? { saveFile: (file, done) => deps.saveFile?.(file, done) } : {}),
        busy: text => deps.busy?.(text), failed: text => deps.failed?.(text), conditions: () => stepBar.conditions(),
    });
    const unmarkLanes = (): void => { root.dataset.lanesMarked = ''; marks = null; lanesScreen.hide(); query<HTMLElement>('[data-stage-lanes-figure-head]').hidden = true; root.dataset.lanesFigure = 'false'; };
    const focus = createFocusWindow({
        document, strings, host: query<HTMLElement>('[data-stage-figure]'), figures: deps.figures, ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}), gestures: { ...deps.gestures }, cursorOf: path => deps.heard?.cursor(path) ?? null, sounding: () => deps.playing?.() ?? null,
        hint: text => deps.hint(text), pictureHint: () => deps.pictureHint(), touched: (path, seconds, hz) => deps.heard?.touched(path, seconds, hz), letGo: askedAgain(), rerender: () => deps.rerender(),
    });
    query<HTMLElement>('.stage-view-choices').append(stack.button);
    query<HTMLElement>('.stage-lines-head').before(stack.section);
    const releaseTitles = placeFigureTitles(root, stack.section);
    /** The row's note; the footer says it whole where the row cuts it. */
    const headline = (text: string): void => {
        const note = query<HTMLElement>('[data-stage-headline]');
        if (note.textContent !== text) note.textContent = text;
        if (text) note.dataset.hint = text.trim(); else delete note.dataset.hint;
    };
    /** Where the timeline starts for the region chip's form: before 0 only where a recording's time offset puts it there. */
    const earliest = (): { earliestS?: number } => { const first = Math.min(0, ...(deps.offsets?.().values() ?? [])); return first < 0 ? { earliestS: first } : {}; };
    /** What the panel says where the Figure has nothing to draw: files on their way, or why there is no picture. */
    const said = query<HTMLElement>('[data-stage-message]');
    const say = (text: string): void => { said.textContent = text; said.hidden = false; };
    const sayNothing = (): void => { said.hidden = true; said.textContent = ''; };
    /**
     * The spectrum overlay's PNG or CSV, of the picture on screen (its data id, in the file's name): the PNG drawn by a
     * Figure of its own at a fixed size, the CSV every answer unthinned (第 6 節). Answers changed since the picture: the
     * comparison is drawn again and nothing is written.
     */
    /** An export that wrote nothing says why (and the comparison is drawn again when its answers changed). */
    const refused = (status: string): void => {
        if (status === 'changed') { deps.failed?.(strings.stageExportChanged); deps.rerender(); return; }
        deps.failed?.(status === 'none' ? strings.stageExportNone : status === 'too-large' ? strings.stageTooLarge : strings.stageCombineFailed);
    };
    // An export never answered: a newer one took its place, whose own word follows,
    // so nothing is said of this one; or the Figure went with the overlay (the step changed, the screen left):
    // nothing is drawn to write. Any other failure is the export's failure. None is left unhandled.
    const dropped = (error: unknown): void => {
        if (error instanceof FigureExportDropped && error.reason === 'superseded') return;
        refused(error instanceof FigureExportDropped ? 'none' : 'failed');
    };
    function exportFigure(kind: 'png' | 'csv'): void {
        const screen = overlayScreen;
        if (!screen.shown() || !deps.saveFile) { deps.failed?.(strings.stageExportNone); return; }
        deps.busy?.(kind === 'png' ? strings.exportPngBusy : strings.exportCsvBusy);
        const named = (dataId: string, extension: string): string => `spectrum-overlay_${dataId}.${extension}`;
        if (kind === 'png') {
            void screen.exportPng(FIGURE_PNG_SIZE, 'png', stepBar.conditions()).then(result => {
                if (result.status !== 'png') { refused(result.status); return; }
                deps.saveFile?.({ name: named(result.dataId, 'png'), dataUrl: result.dataUrl }, strings.exportPngDone);
            }, dropped);
            return;
        }
        void screen.exportCsv().then(result => {
            if (result.status !== 'rows') { refused(result.status); return; }
            deps.saveFile?.({ name: named(result.dataId, 'csv'), csv: csvFile(result.header, result.rows) }, strings.exportCsvDone);
        }, dropped);
    }
    /** The Figure let go (nothing for it to draw, or the comparison left): disposed, its holdings released. */
    const leaveFigure = (): void => {
        Object.assign(root.dataset, { figure: 'false', figureRows: 'false' });
        writeFigureTitle(query<HTMLElement>('[data-stage-figure-title]'), '');
        stack.paint(null);
        focus.paint(null);
        conclusion.of(null, !!state.heldStep);
        if (overlayScreen.shown()) overlayScreen.hide();
    };
    /**
     * What is written of the comparison, now (the slots, the base, the chain and its step shown): never of a later one.
     * (The figure's lines share one base, the active comparison's: every row of the report is written against it.
     * The input shown is no step of the Recipe: said as none.)
     */
    function written(): [EntryRegion | null, Omit<Parameters<TrackStageDeps['report']>[1], 'result' | 'lines'>] {
        const stage = chosen();
        return [liveRegion(), { groupBase: comparison.groupBase(), stage: stage === INPUT_STAGE ? null : stage, compared: comparedPath(deps.tracks()), eventsOut }];
    }
    /**
     * The comparison written as a folder (the toolbar's 書き出し menu): a chain that cannot run has no values to report.
     * With the figure on show, as its own exports write it (exportFigure): its PNG and the table of its lines, of the
     * one data id the screen's picture has. A figure that cannot be written (not drawn yet, its answers changed, too
     * large) writes no folder and says why, as its own export does; no figure on show, a folder of words.
     */
    function report(): void {
        const screen = overlayScreen;
        const recipe = deps.recipe()?.recipe;
        if (recipe && brokenStep(recipe, limits())) { deps.hint(strings.stepOctaveBroken); return; }
        const [region, shown] = written();
        const write = deps.report(region, { ...shown, lines: withLeftOut(reported.lines(), screen.shown() ? screen.leftOut() : []), result: { ...conclusion.words(), steps: stepBar.chain(), calibrated: reportCalibrated(overlayScreen.headline()?.peak?.calibrated, reported), base: screen.shown() ? screen.baseDrawn() : null } });
        if (!screen.shown()) { write(null); return; }
        deps.busy?.(strings.exportPngBusy);
        void Promise.all([screen.exportPng(FIGURE_PNG_SIZE, 'report', stepBar.conditions()), screen.exportCsv()]).then(([png, table]) => {
            if (png.status !== 'png') { refused(png.status); return; }
            if (table.status !== 'rows') { refused(table.status); return; }
            if (table.dataId !== png.dataId) { refused('changed'); return; }
            write(reportFigure(png, table));
        }, dropped);
    }
    /** The band the largest Δ stands in (the figure service's), once that point was asked for. */
    const deltaBand = (): { low: number; high: number } | null => {
        const said = overlayScreen.headline(), band = said?.asked ? said.band : null;
        return band ? { low: band[0], high: band[1] } : null;
    };
    /** Whether a recording plays through that band now: its button in the first line is pressed then. */
    const listeningTo = (path: string | null | undefined): boolean => {
        const band = deltaBand(), through = deps.listenBand?.();
        return !!band && !!through && !through.without && band.low === through.low && band.high === through.high && !!path && deps.playing?.() === fileOfKey(path);
    };
    const syncDeltaListen = (): void => conclusion.paint(overlayScreen.headline(), listeningTo(shownCompare.path) ? 'compared' : listeningTo(baseHeard) ? 'base' : null);
    /** Listen to a recording of the two through the band of the largest Δ. */
    function listenToDelta(path: string | null): void {
        const band = deltaBand();
        if (!band || !path || !deps.listenThrough) return;
        // From the start: on from where a sound was last stopped, only its last instant might be left to hear.
        deps.listenThrough(path, band, true, [shownCompare.path, basePath].filter(line => line !== null));
        syncDeltaListen();
    }
    // 「表示」, where the page is narrow: a choice, a press outside or Esc closes it.
    const viewButton = query<HTMLElement>('[data-action="stage-view-menu"]');
    const viewOpen = (): boolean => viewButton.getAttribute('aria-expanded') === 'true';
    const openView = (open: boolean): void => { viewButton.setAttribute('aria-expanded', String(open)); };
    const outsideView = (event: Event): void => { if (viewOpen() && !viewButton.parentElement?.contains(event.target as Node | null)) openView(false); };
    document.addEventListener('pointerdown', outsideView, true);
    root.addEventListener('click', event => {
        const action = (event.target as HTMLElement).closest('[data-action]')?.getAttribute('data-action');
        if (action === 'stage-view-menu') { openView(!viewOpen()); return; }
        openView(false);
        if (action === 'stage-steps') fold.toggle();
        else if (action === 'stage-layout') { state.overlaid = !state.overlaid; deps.rerender(); }
        else if (action === 'stage-diff') { state.showDiff = !state.showDiff; deps.rerender(); }
        else if (action === 'stage-spread') { const pressed = (event.target as HTMLElement).closest<HTMLElement>('[data-spread]'); if (pressed?.getAttribute('aria-disabled') !== 'true') { state.spread = pressed?.dataset.spread as typeof state.spread; deps.rerender(); } }
        else if (action === 'stage-band-of') { state.bandOf = (event.target as HTMLElement).closest<HTMLElement>('[data-band-of]')?.dataset.bandOf as typeof state.bandOf ?? 'range'; deps.rerender(); }
        else if (action === 'stage-delta-read') overlayScreen.readLargest(); else if (action === 'stage-delta-show') overlayScreen.showLargest();
        else if (action === 'stage-delta-listen') listenToDelta(shownCompare.path);
        else if (action === 'stage-delta-listen-base') listenToDelta(baseHeard);
        else if (action === 'stage-conclusion-report') report();
        else if (focus.act(action) || stack.act(action, (event.target as HTMLElement).closest<HTMLElement>('[data-action]'))) return;
        else if (action === 'stage-base-nearest') deps.nearest?.press('compare', shownCompare.path, comparison.groupBase(), state.baseAllowed.has(state.gateKey ?? ''));
        else if (action === 'compare-play') { const path = (event.target as HTMLElement).closest<HTMLElement>('[data-path]')?.dataset.path; if (path) deps.play?.(path); }
        // A large base group is scanned only when asked (a folder of 10,000 files is not analysed by opening a comparison).
        else if (action === 'stage-base-scan') { if (state.gateKey) state.baseAllowed.add(state.gateKey); deps.rerender(); }
        // The base group's ▾ says how its curve is made; "list" shows its files on the table.
        else if (action === 'stage-base-info') {
            const info = query<HTMLElement>('[data-stage-base-info]');
            info.hidden = !info.hidden;
            if (!info.hidden) {
                const choices = deps.baseChoices?.() ?? null;
                const select = query<HTMLSelectElement>('[data-stage-base-choice]');
                query<HTMLElement>('[data-stage-base-choice-row]').hidden = !choices;
                if (choices) {
                    select.innerHTML = choices.html;
                    select.value = choices.value;
                    // B compares against the group over the table's base recording: no choice is shown as the one in
                    // use then, so choosing that recording (or any) is a change that ends the override (#1050).
                    if (comparison.groupBase() && choices.value === 'row') select.selectedIndex = -1;
                }
            }
        }
        else if (action === 'stage-base-list') { query<HTMLElement>('[data-stage-base-info]').hidden = true; deps.showCompared(); }

    });
    root.addEventListener('change', event => {
        const select = (event.target as HTMLElement).closest?.<HTMLSelectElement>('[data-stage-base-choice]') ?? null;
        if (!select) return;
        query<HTMLElement>('[data-stage-base-info]').hidden = true;
        // A base chosen here is the one compared against: B's group override ends with it.
        comparison.setGroupBase(false);
        deps.chooseBase?.(select.value);
        deps.rerender();
    });
    // A lane's event mark: ▶ plays that event of the recording (its length from its pre-trigger), × leaves it out, ↺ puts it back.
    document.addEventListener('click', event => {
        const button = (event.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-action="stage-event-play"], [data-action="stage-event-toggle"]');
        const path = button?.dataset.path;
        const id = Number(button?.dataset.event);
        if (!state.on || !button || !marks || !path || !Number.isInteger(id)) return;
        if (button.dataset.action === 'stage-event-toggle') { toggleEvent({ id, source: path, out: button.dataset.out === 'true' })?.(); return; }
        const cut = marks.events(path)?.find(item => item.id === id);
        if (!cut || !deps.play) return;
        // (Never before the recording's first sample, which its time offset may put before 0.)
        const start = Math.max(offsetOf(path), cut.time - marks.trigger.pre);
        deps.play(path, { start, end: start + marks.trigger.duration });
    });
    /** The compared file: the slot held or tapped, else the first slot among the tracks. */
    const comparedPath = (tracks: readonly StageTrack[]): string | null => comparedPathOf(comparison.slots(), tracks.map(track => track.key), state.held, comparison.compared());
    /** What Space and the bar's ▶ play: the recording compared (a condition has no one sound: its recordings are heard from the table). */
    const playTarget = (): string | null => { const path = comparedPath(deps.tracks()); return path && !isCondition(path) ? path : null; };
    // The comparison's keys (COMPARE_KEYS): 1–3 tap = compare that slot, hold = compare it until released; B switches
    // the base between the slot-0 file and the group median; + / − / R zoom as on the lanes; D fixes the difference
    // as a row of the entry table; Esc goes back to the entry table.
    let pressing: { slot: number; at: number; timer: number } | null = null;
    // (On a step only Esc with nothing of the bar open is the comparison's: the other keys are the step's own.)
    const keysLive = (event: KeyboardEvent): boolean => state.on && deps.inFront() && !(event.target as Element | null)?.closest?.(`input, select, textarea, ${event.key === 'Escape' && !stepBar.opened() ? '' : '[data-step-bar], '}#track-stage-range-popover, details.role-chip`);
    const router = keyRouterFor(deps.window);
    const removeViewKeys = router.add({
        layer: 'step-bar',
        keydown(event) {
            if (event.key !== 'Escape' || !viewOpen()) return false;
            event.preventDefault();
            openView(false);
            viewButton.focus();
            return true;
        },
    });
    const removeKeys = router.add({
        layer: 'stage',
        keydown(event) {
            if (!keysLive(event) || event.ctrlKey || event.metaKey || event.altKey) return false;
            const action = keyAction(COMPARE_KEYS, event.key);
            if (action === 'slot') {
                event.preventDefault();
                if (event.repeat || pressing) return true;
                const slot = Number(event.key);
                pressing = { slot, at: deps.window.performance.now(), timer: deps.window.setTimeout(() => { state.held = slot; deps.rerender(); }, TAP_MS) };
            } else if (action === 'zoom-in' || action === 'zoom-out' || action === 'zoom-reset') {
                // With the pointer on no plot (over one, the shared plot gestures zoom that plot, plotInteraction.ts): the
                // shared window, about the horizontal axis's middle as on the lanes. A reset is every plot's.
                event.preventDefault();
                if (action === 'zoom-reset') wholeZoom();
                else state.window = { ...state.window, x: zoomNormalizedRange(state.window.x, action === 'zoom-out' ? 1 / ZOOM_IN_FACTOR : ZOOM_IN_FACTOR) };
                // The spectrum overlay's Figure zooms its own axis across (its range is in values, R9).
                if (action !== 'zoom-reset') overlayScreen.zoomKey(action === 'zoom-out' ? 'out' : 'in');
                deps.rerender();
            } else if (action === 'toggle-base') {
                event.preventDefault();
                comparison.setGroupBase(!comparison.groupBase());
                deps.rerender();
            } else if (action === 'play' && (event.target as Element | null)?.closest?.(PRESSABLE)) {
                // A focused button (a legend ▶ among them) takes Space as its own press: the tracks' playback key leaves it alone.
                return true;
            } else if (action === 'play') {
                // Space stops what sounds or is on its way, a tile too, else plays what the bar names (held down, a number's recording).
                const path = playTarget(), stopped = deps.stopSound?.();
                if (!stopped && deps.playAtHand && state.held === null) deps.playAtHand();
                else if (!stopped && path && deps.play) deps.play(path);
                else if (!stopped) return false;
                event.preventDefault();
            } else if (action === 'back') {
                event.preventDefault();
                // What is open over the plot closes first; the next Esc goes back.
                const info = query<HTMLElement>('[data-stage-base-info]');
                if (!info.hidden) info.hidden = true;
                else deps.back();
            } else {
                return false;
            }
            return true;
        },
        keyup(event) {
            if (!pressing || event.key !== String(pressing.slot)) return false;
            deps.window.clearTimeout?.(pressing.timer);
            if (state.held !== null) state.held = null;
            else {
                comparison.setCompared(pressing.slot);
                const line = comparison.slots()[pressing.slot];
                if (line) deps.comparedChanged?.(line);
            }
            pressing = null;
            deps.rerender();
            return true;
        },
    });
    /** A line's slot (#1027: a file of one channel's row is its path), and its role: 0 the base, 1–3 as numbered. */
    const slotOf = (line: string): number | undefined => slotOfLine(comparison.slots(), line);
    function role(line: string): number | undefined { return roleOfLine(comparison.slots(), line); }
    /** 「この録音と重ねる」: the recording is compared, from its own slot, or as one more (as the table's ＋ adds it). */
    function layOver(path: string): void {
        const own = slotOf(path), at = own ?? addedSlot(comparison.slots());
        if (own === undefined) deps.setRole?.(path, at);
        state.held = null;
        comparison.setCompared(at);
        deps.comparedChanged?.(comparison.slots()[at] ?? path);
        deps.rerender();
    }
    function chosen(): string | null {
        const recipe = deps.recipe()?.recipe;
        return recipe ? chosenStage(recipe, limits(), state.stage) : null;
    }
    const spec = (id: string, ch: number | null = null): StageSpec => stageSpec(deps.recipe(), liveRegion(), id, ch);
    /** What holding `step` draws: the chain without it (and the steps that then cannot run), on the step on screen. */
    const holdSpec = (step: RecipeStep, ch: number | null = null): StageSpec | undefined => holdStageSpec(deps.recipe(), chosen(), step, limits(), liveRegion(), ch);
    /** The compared file's picture, for tests. */
    let shownCompare: { path: string | null; view: StageView | null | undefined } = { path: null, view: undefined };
    /** What the events on show of each file are kept by, which a click leaves out; and their trigger. */
    let eventsHeld = (_path: string): string | null => null;
    let shownTrigger: string | null = null;
    /** What the events the comparison on show leaves out are kept by (a report names those). */
    let eventsOut: ReadonlySet<string> = new Set();
    /** The channel pair the step on show is of ("ch2 / ch1"), where the chain picks one of a recording's own; else null. */
    let shownPair: string | null = null;
    /** Events left out in another part of their recording are in again (another recording compared, a track moved): said once. */
    let backSaid = '';
    function sayEventsBack(keys: readonly string[]): void {
        const now = keys.join('\n');
        if (now && now !== backSaid) deps.notify?.(strings.stageEventsBack);
        backSaid = now;
    }
    /** A click on an event's line: that event of that recording left out of the steps after the trigger, or put back (↶ too). */
    // The events' trigger and channel are taken when the line is clicked; the edit is returned for the click to make,
    // and it returns how to take it back as if never made (a double click's second press, R13).
    function toggleEvent(event: { id: number; source: string; out: boolean }): (() => (() => void) | undefined) | undefined {
        if (!shownTrigger) return undefined;
        const key = eventsHeld(event.source);
        if (key === null) return undefined;
        return () => {
            const editor = deps.recipe()?.recipe;
            if (!editor) return undefined;
            const next = withEventExcluded(editor, key, event.id, !event.out);
            const said = (event.out ? strings.stageEventIn : strings.stageEventOut).replace('{name}', named(event.source, role(event.source)).label).replace('{n}', String(event.id + 1));
            const takeBack = stepBar.edit(next, said);
            // The footer is the pointer's: the notice stays a moment where the pointer does not write.
            deps.notify?.(said);
            return takeBack;
        };
    }
    let legendWritten = ''; // The legend's markup as last written.
    function playable(path: string): Pick<LegendItem, 'path' | 'playing'> { // (A line plays its file, every channel of it.)
        return deps.play && !isCondition(path) ? { path: fileOfKey(path), playing: deps.playing?.() === fileOfKey(path) } : {};
    }
    /** A heading's channel word ("ch1", "· ch2") as the pair on show, where the step is of a recording's own pair. */
    function pairWords(text: string): string {
        // The row's channel word is the last one: a file's own name may hold "ch3" too ("mic ch3 take.wav ch1").
        return shownPair ? text.replace(/^(.*(?:^|[ ·]))ch\d+(?![\p{L}\p{N}_./])/su, `$1${shownPair}`) : text;
    }
    /** A file in the legend: its role, name and channel, its value on show, ✎ with its memo. */
    function named(path: string, slot: number | undefined): Pick<LegendItem, 'label' | 'value' | 'memo' | 'chipHtml' | 'offset'> {
        const row = deps.rowInfo?.(path) ?? { label: baseName(fileOfKey(path)), value: '', memo: '' };
        // A step of one recording's channel pair is of that pair, not of the row's channel: "stereo.wav ch2 / ch1" (#1027).
        const info = shownPair ? { ...row, label: `${row.label.replace(/ ch\d+$/, '')} ${shownPair}` } : row;
        const chipHtml = deps.roleChip?.(path);
        // With its role chip in front, the label is the file's name alone.
        return { label: chipHtml ? info.label : `${slot ?? '·'} · ${info.label}`, ...(info.value ? { value: info.value } : {}), ...(info.memo ? { memo: info.memo } : {}), ...(chipHtml ? { chipHtml } : {}), ...(offsetOf(path) ? { offset: { text: offsetText(offsetOf(path)), hint: strings.hintStageOffset } } : {}) };
    }
    /** The offset a recording is drawn at, said after its name where the legend beside it does not (the readout, a lane, a file written); nothing at 0. `against`: the recording it is measured over. */
    function offsetNote(path: string, against: string | null = null): string {
        const own = offsetOf(path), theirs = against ? offsetOf(against) : 0;
        return own || theirs ? ` (${offsetText(own)}${theirs ? ` / ${strings.entryBase} ${offsetText(theirs)}` : ''})` : '';
    }
    /** The tracks under a trigger's events, while they are drawn: its settings and each file's events, for ▶. */
    let marks: { trigger: { threshold: number; channel: number; duration: number; pre: number }; events: (path: string) => NonNullable<StageView['events']> | undefined } | null = null;
    let lanesMarked = false;
    function paintNow(): void {
        if (!state.on) return;
        const recipe = deps.recipe();
        const id = chosen();
        const shownStage = state.stage && recipe && recipeSteps(recipe.recipe).find(step => step.id === state.stage)?.bypassed ? state.stage : id;
        // A region changed on another screen the bar takes as one edit, which asks for the next drawing.
        if (stepBar.follow({ recipe: recipe?.recipe ?? null, sampleRate: deps.sampleRate(), fastestRate: deps.fastestRate?.(), channels: deps.channels?.(), peak: deps.peak ? () => deps.peak?.(liveRegion()) : undefined, stage: shownStage ?? undefined, regionRange: comparison.region(), regionReached: liveRegion(), failed: recipe?.failed, ...earliest() })) return;
        source.drawing();
        reported = { sides: [], slotted: [], lines: () => { const path = comparedPath(deps.tracks()); return linesRead(path ? deps.basePaths(path, comparison.groupBase()) : [], comparison.slots().flatMap(line => (line ? [...comparedSets(deps.tracks()).declared(line)] : [line])), () => undefined); } };
        // The lines compared, and the recordings they are of (a condition's too), which the answers are asked of.
        const lines = deps.tracks(), sets = comparedSets(lines), allTracks = sets.recordings;
        stepBar.element.dataset.drawn = '0';
        if (!recipe || !id) {
            foldSteps(true);
            // No chain to show yet: the panel says how to start.
            leaveFigure();
            deps.showLanes(false);
            panel.hidden = false;
            root.dataset.pending = '';
            headline('');
            say(strings.stepOpenCompare);
            return;
        }
        const steps = recipeSteps(recipe.recipe, limits());
        // A step that cannot run has no picture: the plot says why, and how to fix it.
        const cannot = steps.find(step => step.id === id && step.invalid !== undefined);
        // A step measured against the base slot's recording (at or before the one shown): each other recording is
        // paired with it there, so the base is one recording, and it is the reference rather than a curve of its own.
        const shownIndex = steps.findIndex(step => step.id === id);
        const slotStep = steps.find((step, index) => step.reference === 'slot' && !step.bypassed && step.invalid === undefined && index <= shownIndex);
        const referencePath = slotStep && !comparison.groupBase() ? comparison.slots()[0] ?? null : null;
        const needBase = !!slotStep && !referencePath;
        foldSteps(!!cannot || needBase || steps.some(step => step.invalid !== undefined && !step.bypassed));
        if (cannot || needBase) {
            leaveFigure();
            deps.showLanes(false);
            // Dragging fixes a step in the wrong place; the other reasons say themselves what to do.
            const movable = cannot?.reason?.kind === 'frame' || cannot?.reason?.kind === 'after';
            panel.hidden = false;
            root.dataset.pending = '';
            headline('');
            stepBar.element.dataset.stage = id;
            say(cannot ? `${strings.stepCannotShow.replace('{why}', invalidReason(cannot, strings, steps))}${movable ? ` — ${strings.stepCannotShowFix}` : ''}` : strings.stageNeedBaseFile);
            return;
        }
        let tracks = referencePath ? allTracks.filter(track => track.key !== referencePath) : allTracks;
        // The compared file (the slot tapped or held); its base: slot 0, or the others of its condition (0 switches).
        const comparePath = comparedPath(lines.filter(track => track.key !== referencePath)), compareOf = comparePath ? sets.of(comparePath) : [];
        // A pair's step (a transfer function, a cross spectrum) is counted by its pictures' own identity, the pair's
        // unit ratio or reference (R1): the table's answers, of the channels' levels and the scan's axis, say nothing of
        // it, so every member the table left out on another reference or axis is asked for and counted by its picture.
        const pairStage = pairLevelFrame(id === INPUT_STAGE ? INPUT_FRAME : steps.find(step => step.id === id)?.output);
        const tableLeft = comparePath && !referencePath ? deps.baseLeft?.(comparePath, comparison.groupBase()) ?? [] : [];
        // A step held: the picture without it, as scanned for that (the lanes and the plot framed green meanwhile).
        const heldStep = state.heldStep;
        const held_ = heldStep ? holdSpec(heldStep) : undefined;
        // Each file is drawn as the channel it is compared as (a channel row's slot, and its base's members of that channel).
        const channelFor = (path: string): number | null => deps.stageChannel?.(path, comparePath, comparison.groupBase()) ?? null;
        const plain = (ch: number | null): StageSpec => (held_ && heldStep ? holdSpec(heldStep, ch) : undefined) ?? spec(id, ch);
        // Measured against the base slot: the base recording's chain up to that step goes with the request.
        const specOf = (ch: number | null): StageSpec => {
            const own = plain(ch);
            const theirs = referencePath ? plain(channelFor(referencePath)).message.recipe : undefined;
            if (!referencePath || !slotStep || !theirs || !recipeChain(theirs).some(node => node.id === slotStep.id)) return own;
            return { key: `${own.key}|vs|${referencePath}|${recipeKey(theirs)}`, message: { ...own.message, reference: { filePath: subjectOf(referencePath), step: slotStep.id, recipe: theirs } } };
        };
        // A step after a trigger that takes its events together runs without the ones left out of each recording's
        // (wandas.segments.drop after that trigger): the files are asked for by their channel and those events. The
        // events on show (a step that still gives them) are the last trigger's, all drawn, the ones left out faint.
        const triggersHere = steps.slice(0, shownIndex + 1).filter(step => step.operation === TRIGGER && step.invalid === undefined && !step.bypassed);
        const eventsShown = /Segments$/.test(steps[shownIndex]?.output ?? '');
        const viewTrigger = eventsShown ? triggersHere.at(-1)?.id : undefined;
        const dropping = triggersHere.filter(step => step.id !== viewTrigger).map(step => step.id);
        // The events left out hold in the part of the recording they were found in: the region computed, and for a pair what
        // both have on the tracks' timeline.
        const placeOf = (path: string): { offset: number; seconds: number | undefined } => ({ offset: offsetOf(path), seconds: deps.lengthOf?.(fileOfKey(path))?.seconds });
        const computed = liveRegion(), cutTriggers = triggersHere.map(step => step.id).filter(trigger => eventsInRegion(recipe.recipe, trigger));
        const eventsOf = (trigger: string, path: string, pairedWith?: string): string => {
            const paired = pairedWith !== undefined && pairPlaced(deps.offsets?.(), !!computed, fileOfKey(path), fileOfKey(pairedWith));
            const part = cutTriggers.includes(trigger) ? eventsPart(placeOf(path), [...(computed ? [computed] : []), ...(paired ? [path, pairedWith].map(line => pairedStretch(recipe.recipe, placeOf(line))) : [])]) : '';
            return eventsKey(trigger, fileOfKey(path), channelFor(path), part);
        };
        const dropsOf = (path: string, pairedWith?: string): EventDrop[] => dropping.map(trigger => ({ trigger, ids: excludedOf(recipe.recipe, eventsOf(trigger, path, pairedWith)) }));
        const dropsKey = (drops: readonly EventDrop[]): string => drops.filter(drop => drop.ids.length).map(drop => `${drop.trigger}:${drop.ids.join(',')}`).join(';');
        const partner = slotStep && referencePath ? referencePath : undefined;
        const groupOf = (path: string): string => `${channelFor(path) ?? '*'}|${dropsKey(dropsOf(path, partner))}|${partner ? dropsKey(dropsOf(partner, path)) : ''}${offsetOf(path) ? `|${offsetOf(path)}` : ''}`;
        const frameOf = (stage: string): string | undefined => (stage === INPUT_STAGE ? INPUT_FRAME : steps.find(step => step.id === stage)?.output);
        const specFor = (path: string): StageSpec => { const own = unplaced(path); return placedSpec(own, deps.offsets?.(), fileOfKey(path), frameOf(own.message.stage)); };
        const unplaced = (path: string): StageSpec => {
            const own = specOf(channelFor(path));
            const reference = own.message.reference;
            const drops = dropsOf(path, reference ? partner : undefined);
            // Paired with the base slot's recording later on: both Recipes have the drops (each its own events).
            const theirs = reference && partner ? dropsOf(partner, path) : [];
            const run = own.message.recipe;
            if (!run || (!dropsKey(drops) && !dropsKey(theirs))) return own;
            const paired = reference ? { reference: { ...reference, recipe: withDroppedEvents(reference.recipe, theirs, true) } } : {};
            return { key: `${own.key}|drop|${dropsKey(drops)}|${dropsKey(theirs)}`, message: { ...own.message, recipe: withDroppedEvents(run, drops, !!reference), ...paired } };
        };
        shownTrigger = viewTrigger ?? null;
        // A pair of the recording's own channels (select_pair, at or before the step on show): the legend names it.
        const pairStep = steps.slice(0, shownIndex + 1).filter(step => step.operation === SELECT_PAIR && !step.bypassed && step.invalid === undefined).at(-1);
        const pairChannel = (value: RecipeStep['params'][string] | undefined): string => (typeof value === 'number' ? String(value < 0 ? value : value + 1) : String(value ?? ''));
        // Written without spaces ("ch2/ch1"): a readout's parts are set apart by " / ".
        shownPair = pairStep ? `ch${pairChannel(pairStep.params['output'])}/ch${pairChannel(pairStep.params['input'])}` : null;
        // The spectrum overlay on the new path (its step a spectrum, overlaid, nothing held: as `onFigure` below decides
        // it once a picture is in): its base group is declared whole, every recording with its key, state and version,
        // and the figure service alone leaves one out, by the step's own answers, and counts it with why (計算ア,
        // python-backend/figures/members.py). So the ones the table's answers put on another
        // reference, axis or channel count are asked for here too, never left out beforehand. Those whose file could not
        // be read at all are declared failed, as the answer store has them (their scan failed: no step's picture can be
        // had of them, and asking again would only hold the median while they are re-asked). Those without the channel
        // compared are declared too, not asked for (no picture of that channel can be had): every key of the group
        // carries the channel it is compared as and its file's channel count, and the service counts them no-channel.
        // Whether the step is one: by a picture of it already in (any recording's on screen), else by its Frame.
        const early = tracks.map(track => source.view(specFor(track.key), track.key)).find((view): view is StageView => !!view);
        const figureStage = state.overlaid && (early ? figureLines(early) : FIGURE_FRAMES.has((id === INPUT_STAGE ? INPUT_FRAME : steps.find(step => step.id === id)?.output) ?? ''));
        const relevel = pairStage || figureStage
            ? tableLeft.filter(item => item.reason === 'other-reference' || item.reason === 'other-axis' || (figureStage && item.reason === 'other-channels')).map(item => item.path)
            : [];
        const unreadable = figureStage ? tableLeft.filter(item => item.reason === 'failed' || item.reason === 'no-channel').map(item => item.path) : [];
        // A group's member is a file path; where that file is on screen as a line of the same channel (slot 0's row
        // under B), the member is that line, so it is one recording, drawn once, in the base (#1027).
        const memberLine = (path: string): string => tracks.find(track => track.key !== path && track.key !== comparePath && track.filePath === path && channelFor(track.key) === channelFor(path))?.key ?? path;
        const allBase = comparePath && !referencePath ? [...new Set([...deps.basePaths(comparePath, comparison.groupBase()), ...relevel].map(memberLine))] : [];
        // A base group of more than LARGE_BASE recordings is not scanned until 「基準の群 n 本を解析する」.
        // (With conditions compared, their recordings count too: they are read for the comparison as a base group's are.)
        const asked = [...new Set([...allBase, ...sets.added])];
        const gateKey = comparePath ? `${sets.added.size ? '' : comparePath}|${comparison.groupBase()}|${asked.length}|${asked[0] ?? ''}|${asked.at(-1) ?? ''}` : null;
        state.gateKey = gateKey;
        const cost = deps.cost?.(asked) ?? { seconds: 0, ms: asked.length * 150 };
        const gated = (asked.length > LARGE_BASE || cost.seconds > LARGE_BASE_S) && !(gateKey !== null && state.baseAllowed.has(gateKey));
        const allowed = gated ? [] : allBase;
        tracks = gated ? tracks.filter(track => !sets.added.has(track.key)) : sets.withBase(tracks, allowed);
        const files = [...new Set([...tracks.map(track => track.key), ...allowed])];
        const byChannel = new Map<string, { spec: StageSpec; ch: number | null; paths: string[] }>();
        for (const path of files) {
            const group = byChannel.get(groupOf(path)) ?? { spec: specFor(path), ch: channelFor(path), paths: [] };
            group.paths.push(path);
            byChannel.set(groupOf(path), group);
        }
        const measured = referencePath ? [referencePath] : [...allBase, ...unreadable];
        reported.lines = () => linesRead(measured, comparison.slots().flatMap(line => (line ? [...sets.declared(line)] : [line])), line => source.result(specFor(line), line));
        root.classList.toggle('is-step-held', !!held_);
        root.dataset.held = held_ && heldStep ? heldStep.id : '';
        root.dataset.channels = files.map(path => `${baseName(fileOfKey(path))}:${channelFor(path) ?? '*'}`).join(',');
        // The pictures share one request: asked for one after another, the tracks on screen before a base group's
        // recordings and the whole pictures before the zoom's detail, the region's metrics before the base group's
        // detail. No spec supersedes another on every repaint, which would leave both unfinished.
        let asking = false;
        // A failure for good is an answer (a region past the file's end, lasting): nothing is on its way for it, so the
        // step is not waited for (its region and trigger lanes are not held back). One asked again after the pause is
        // still waited for, as keyOf declares it pending. One refused for the memory is not waited for, yet asked again.
        const lasting = (wanted: StageSpec, path: string): boolean => { const found = source.answer(wanted, path); return found.state === 'failed' && found.retryAt === Infinity; };
        const lacks = (wanted: StageSpec, paths: readonly string[]): boolean => paths.some(path => source.result(wanted, path) === undefined && !lasting(wanted, path));
        const want = (wanted: StageSpec, paths: readonly string[]): boolean => {
            const lacking = lacks(wanted, paths);
            if ((lacking || paths.some(path => source.failure(wanted, path) !== undefined)) && !asking) asking = source.ensure(wanted, paths);
            return lacking;
        };
        const onScreen = new Set(tracks.map(track => track.key));
        const ownOf = (paths: readonly string[]): string[] => paths.filter(path => onScreen.has(path));
        const waiting = [...byChannel.values()].some(({ spec: wanted, paths }) => lacks(wanted, paths));
        for (const { spec: wanted, paths } of byChannel.values()) want(wanted, ownOf(paths));
        // A step that failed on a file is the chain's to mark (⚠, wandas' reason), then the plot says so; a held
        // step's preview runs another chain, whose failure is not the chain's.
        if (!held_) for (const { spec: wanted, paths } of byChannel.values()) {
            for (const path of paths) {
                const scanned = source.result(wanted, path);
                if (scanned && !scanned.ok && scanned.failedStep && deps.recipe()?.failed?.[settledStep(scanned.failedStep)] === undefined) deps.stepFailed?.(settledStep(scanned.failedStep), scanned.misfit ?? scanned.reason ?? '');
            }
        }
        const region = liveRegion();
        root.dataset.region = regionLabel(region);
        // The region on the plots: its part of a whole-file picture (a step before the region's), else a corner tag.
        const sliceAt = steps.findIndex(step => step.operation === TIME_SLICE);
        const shownAt = id === INPUT_STAGE ? -1 : steps.findIndex(step => step.id === id);
        const regionMark = region ? { start: region.start, end: region.end, mark: shownAt < sliceAt ? 'range' as const : 'tag' as const, label: `${strings.stepRegion} ${secondsSpanText(region.start, region.end)}` } : undefined;
        root.dataset.regionMark = regionMark?.mark ?? '';
        const coarse = (path: string) => source.view(specFor(path), path);
        // Each level axis names the reference of the channels drawn, as their step's scan read them: a file
        // calibrated on one channel only reads that channel's calibration when it is the one drawn.
        for (const track of tracks) {
            const scanned = source.result(specFor(track.key), track.key);
            if (scanned?.ok && scanned.input) track.input = scanned.input;
            // The picture's own values are what its axis is grouped and named by (a gain: its pair's unit ratio, R1).
            track.input = pictureLevelOf(coarse(track.key), track.input);
        }
        // The tracks' first, else a base recording's (a group base whose only track is a compared recording that
        // failed for good: its base is still drawn, of the step's kind).
        const picture = [...tracks.map(track => track.key), ...files].map(path => coarse(path)).find((view): view is StageView => !!view) ?? null;
        // Before any picture is in, the step's Frame says whether it is an image: the comparison is shown at once,
        // computing, rather than the lanes until the first file is in.
        const frameShown = id === INPUT_STAGE ? INPUT_FRAME : steps.find(step => step.id === id)?.output;
        // (A step held draws the chain without it, another Frame: the lanes until its first picture, as before.)
        const images = picture ? picture.kind === 'heatmap' || picture.kind === 'none' : !waiting || !!held_ || IMAGE_FRAMES.has(frameShown ?? '');
        // The files in of all asked for, said on the plots while any is missing.
        const done = files.filter(path => coarse(path) !== undefined).length;
        const pending = waiting ? { done, total: files.length, label: strings.dsComputing.replace('{done}', String(done)).replace('{n}', String(files.length)) } : undefined;
        // On its way with nothing of it in under an earlier version: a failure asked again after a pause is not waited for.
        const comesIn = (path: string): boolean => ['pending', 'missing'].includes(source.answer(specFor(path), path).state) && !source.previous(specFor(path), path);
        root.dataset.pending = pending ? `${done}/${files.length}` : '';
        // No picture and nothing asked for while files chosen are not read as tracks yet: the comparison waits for
        // them (not that the step cannot be shown, nor to choose recordings), and draws once they are in (#853).
        const read = picture || waiting ? undefined : deps.tracksRead?.();
        const reading = read && read.read < read.total ? read : undefined;
        root.dataset.reading = reading ? `${reading.read}/${reading.total}` : '';
        const overlay = state.overlaid && !images;
        // A trigger's events overlaid: the tracks stay under them, each recording as the trigger takes it (the step
        // before it), with the trigger's level, where each event was cut and a mark per event to play or leave out.
        const triggerShown = steps[shownIndex]?.operation === TRIGGER && !held_ ? steps[shownIndex] : undefined;
        const signalStage = triggerShown ? steps.slice(0, shownIndex).reverse().find(step => step.invalid === undefined && !step.bypassed)?.id ?? INPUT_STAGE : null;
        const marked = overlay && !!signalStage;
        // Lines over one axis overlaid (figureLines: not bands, an image, a signal or events, nor one
        // measured against the base slot): the new path's Figure draws them and their Δ.
        const linesOnFigure = overlay && !marked && (picture ? figureLines(picture) : FIGURE_FRAMES.has(frameShown ?? ''));
        // Images (a spectrogram, a roughness, a cepstrogram) are a lane a recording on screen of the same Figure:
        // never overlaid, looked at together by the figure service (the same part, one colour range).
        const imagesOnFigure = (picture ? picture.kind === 'heatmap' : waiting && IMAGE_FRAMES.has(frameShown ?? ''));
        // A trigger's events: each event of each recording a line of the Figure over the time from its
        // trigger, once some recording's events are in (the tracks stay under them, marked).
        // Overlaid, the base's recordings too: a group base whose only track is a compared recording that failed for
        // good still draws its events (its median). In lanes only the recordings on screen are drawn.
        const shownEventPaths = [...new Set([...(gated ? [] : compareOf), ...tracks.map(track => track.key)])];
        const eventPaths = [...new Set([...shownEventPaths, ...allowed])];
        const eventsOnFigure = overlay && !!picture?.events && eventPaths.some(path => !!source.view(specFor(path), path)?.events?.length);
        // Not overlaid (「One lane per track」): the same lines, sounds and events, a lane a recording on
        // screen of the same Figure, as the images are (the tracks' own rows are not drawn on).
        const apartOnFigure = !state.overlaid && !images && (picture
            ? figureLines(picture) || (!!picture.events && shownEventPaths.some(path => !!source.view(specFor(path), path)?.events?.length))
            : FIGURE_FRAMES.has(frameShown ?? ''));
        const lanesOnFigure = imagesOnFigure || apartOnFigure;
        const onFigure = linesOnFigure || lanesOnFigure || eventsOnFigure;
        // The comparison is the panel's alone: the tracks' own rows are not drawn on (the recordings under a trigger's
        // events are lanes of a Figure in the panel too).
        deps.showLanes(false);
        panel.hidden = false;
        // A lane a recording (an image, or a line not overlaid) keeps a height to be read at: with many recordings the
        // steps' view grows and scrolls.
        root.dataset.figureRows = String(lanesOnFigure);
        query<HTMLElement>('[data-stage-figure]').style.flexBasis = lanesOnFigure ? `${tracks.length * LANE_ROOM_PX + 40}px` : '';
        // Without a compared file there is no difference to show.
        // A base group of waveforms is drawn each as it is (also while gated or still coming in): its title counts
        // its files rather than naming a median, and no level difference is measured against it.
        // Before any picture is in, the step's Frame says whether it is a time signal (drawn as waveforms).
        const each = (picture ? isSignal(picture) : frameShown === INPUT_FRAME) && allBase.length > 1;
        // The step figure's base set, built once: of the base's recordings, those whose picture
        // is in, kept its values and (a median) is on the compared file's axis. The drawn lines, the median asked of the
        // backend, the heading's n and the legend's words are all of this one set; a recording still on its way is
        // pending in it, and no median is asked until none is. A level is the step's own scan's, never a guess.
        // A recording's levels are those of the version its picture is of: the picture's own scan, else its track.
        const levelPaths = [...new Set([...allTracks.map(track => track.key), ...allowed, ...compareOf])];
        const levels = levelPaths.map((path): LevelInput | undefined => {
            const scanned = source.result(specFor(path), path);
            // A gain is re its pair's unit ratio, a cross spectrum against the base slot re the pair's reference (R1).
            // A pair's step: its identity is its picture's, unknown (pending) until the picture is in, never its channels'.
            return pictureLevelOf(coarse(path), (scanned?.ok ? scanned.input : undefined) ?? allTracks.find(track => track.key === path)?.input, pairStage);
        });
        const levelOf = (path: string): LevelInput | undefined => { const at = levelPaths.indexOf(path); return at < 0 ? undefined : levels[at]; };
        const spread = overlay && !referencePath && !gated && comparePath && !each && !images && !(picture?.events || /Segments$/.test(picture?.frame ?? frameShown ?? '')) ? spreadOfGroup(state.spread, Math.max(allBase.length, sets.most.count), Math.max(allBase.length + unreadable.length, sets.most.declared), state.bandOf) : null;
        paintStageControls(dom, { overlaid: state.overlaid, images, showDiff: state.showDiff, overlay, measuredAgainstBase: !!referencePath, nothingCompared: !comparePath, baseEach: each, events: !!picture?.events || /Segments$/.test(picture?.frame ?? '') || /Segments$/.test(frameShown ?? ''), spread }, strings);
        for (const { spec: wanted, paths } of byChannel.values()) want(wanted, paths);
        // The tracks under a trigger: each file as the trigger takes it, once the events are in.
        // A whole file (no channel compared) is drawn as the trigger's channel, the one held against its level.
        // An earlier trigger's events left out are left out here too, as the trigger shown takes them.
        const signalSpec = (path: string): StageSpec | undefined => { const own = unplacedSignal(path); return own && placedSpec(own, deps.offsets?.(), fileOfKey(path), undefined); };
        const unplacedSignal = (path: string): StageSpec | undefined => {
            if (!marked || !signalStage) return undefined;
            const own = spec(signalStage, watchedChannel(channelFor(path), triggerShown?.params.channel));
            const drops = dropsOf(path);
            const run = own.message.recipe;
            if (!run || !dropsKey(drops)) return own;
            return { key: `${own.key}|drop|${dropsKey(drops)}`, message: { ...own.message, recipe: withDroppedEvents(run, drops) } };
        };
        // (The part on screen is the figure service's to draw at full resolution: no detail is asked.)
        if (marked && !waiting) {
            for (const { wanted, paths } of scannedAlike(ownOf(files), signalSpec)) want(wanted, paths);
        }
        stepBar.element.dataset.stage = id;
        root.dataset.layout = overlay ? 'overlay' : 'lanes';
        // The part of each whole axis shown, for tests: the Figure's own once it draws (screens/compareOverlay.ts).
        root.dataset.xWindow = root.dataset.yWindow = root.dataset.diffYWindow = '0.000-1.000';
        root.dataset.lanesWindow = figureLanesWindow;
        paintBaseGate(dom, strings, { gated, count: asked.length, conditions: sets.added.size > 0, ms: cost.ms });
        shownCompare = { path: comparePath, view: comparePath && !waiting ? coarse(compareOf[0] ?? comparePath) : undefined };
        // The events left out of each recording's, on the trigger's picture (and a step after it that keeps them).
        const excluded = (path: string): readonly number[] => (viewTrigger ? excludedOf(recipe.recipe, eventsOf(viewTrigger, path)) : []);
        eventsHeld = path => (viewTrigger ? eventsOf(viewTrigger, path) : null);
        const eventKeys = triggersHere.flatMap(step => files.map(path => eventsOf(step.id, path, step.id === viewTrigger ? undefined : partner)));
        eventsOut = new Set(eventKeys);
        sayEventsBack(eventKeys.filter(key => leftOutElsewhere(recipe.recipe, key)));
        const bypassed = steps.filter(step => step.bypassed).map(step => stepChipLabel(step, strings, comparison.region()));
        headline(stageModeHeadline({ strings, waiting: waiting || !!reading, referencePath, comparePath, inList: !!deps.listed?.() || lines.every(line => line.key === comparison.slots()[0]), named }, bypassed, region));
        root.dataset.compared = comparePath ? String(role(comparePath) ?? '') : '';
        root.dataset.base = comparison.groupBase() || !comparison.slots()[0] ? 'group' : 'file';
        const aggregate = each ? strings.stageBaseEach : spread?.bandOf ? (spread.bandOf === 'interval' ? strings.stageBaseAggregateInterval : strings.stageBaseAggregateBand) : strings.stageBaseAggregate;
        query<HTMLElement>('[data-stage-base-aggregate]').textContent = aggregate;
        if (onFigure) {
            sayNothing();
            // A recording too large to keep is on no line: the headline says how many (the base's heading counts its own).
            const tooLarge = [...new Set([...compareOf, ...tracks.map(track => track.key), ...allowed])].filter(path => !!source.result(specFor(path), path)?.stageDataTooLarge).length;
            if (tooLarge) headline(strings.stageFigureTooLarge.replace('{n}', String(tooLarge)));
            root.dataset.tooLarge = String(tooLarge || '');
            const eventLines = eventsOnFigure || (apartOnFigure && !!picture?.events);
            // (A recording too large to keep has no event line: its notice stays in place of the counts.)
            // (The counts are the trigger step's own answer's: its events by number, as the scan describes them.)
            if (eventLines && !tooLarge) headline(strings.stageEventCounts.replace('{base}', allowed.length === 1 && coarse(allowed[0])?.events ? String(coarse(allowed[0])?.events?.length) : '—').replace('{compare}', compareOf.length === 1 && coarse(compareOf[0])?.events ? String(coarse(compareOf[0])?.events?.length) : '—'));
            paintFigure({ signals: !imagesOnFigure && !eventLines && (picture ? isSignal(picture) : frameShown === INPUT_FRAME), images: imagesOnFigure, apart: apartOnFigure, settling: settles(steps.find(step => step.id === (heldStep?.id === id ? undefined : id))?.operation), ...(eventLines ? { events: { of: (path: string) => coarse(path)?.events?.map(event => ({ id: event.id, time: event.time })) ?? [], out: excluded } } : {}), tracks, lines: lines.filter(track => track.key !== referencePath), sets, comparePath, referencePath, allowed, unreadable, baseChannel: comparePath ? channelFor(comparePath) : null, channelOf: channelFor, gated, count: allBase.length, playable, aggregate, spread, specFor, unplaced, levelOf, step: !held_ && linesOnFigure ? steps[shownIndex] : undefined, want,
                left: files.filter(path => comesIn(path)).length, of: files.length });
        } else {
            // Nothing the Figure draws yet: the files on their way (how many are in), or why there is no picture (a
            // trigger that found no event, a step whose Frame is not drawn).
            leaveFigure();
            // No picture and nothing on its way because every file failed for good (a region past each file's end, a
            // recording too short): said with why, not that the step cannot be drawn.
            const refusedFile = !picture && !waiting ? files.find(path => lasting(specFor(path), path)) : undefined;
            say(waiting ? pending?.label ?? ''
                : reading ? reading.text ?? strings.tracksReading.replace('{done}', String(reading.read)).replace('{n}', String(reading.total))
                : refusedFile !== undefined ? nothingComputedText(strings, source.failure(specFor(refusedFile), refusedFile)) : emptyStageText(strings, picture));
        }
        // Under a trigger's events (or the word that there are none yet): each recording as the trigger takes it.
        if (!marked || !triggerShown) return;
        const params = triggerShown.params;
        const number = (name: string, fallback: number): number => (typeof params[name] === 'number' ? params[name] : fallback);
        const duration = number('duration', 0);
        const trigger = { threshold: number('threshold', 0), channel: number('channel', 0), duration, pre: number('pre', 0) };
        const events = (path: string) => coarse(path)?.events;
        marks = { trigger, events };
        lanesMarked = true;
        // A band lane a recording, in a Figure of its own under the events'.
        {
            query<HTMLElement>('[data-stage-lanes-figure-head]').hidden = false;
            // Each lane keeps a height to be read at: with many recordings the steps' view grows and scrolls (the CSS's rule).
            root.dataset.lanesFigure = 'true';
            query<HTMLElement>('[data-stage-lanes-figure]').style.flexBasis = `${tracks.length * LANE_ROOM_PX + 40}px`;
            const keyed = (wanted: StageSpec, path: string): FigureKey => {
                const answer = source.answer(wanted, path);
                const data = answer.state === 'ready' ? answer.value.data : undefined;
                return figureKey(data ?? `${answer.state}|${wanted.key}|${path}`, answer.state === 'ready' && !data ? 'failed' : answer.state, data ?? '0');
            };
            lanesScreen.show(tracks.map(track => {
                const path = track.key, signal = signalSpec(path) ?? specFor(path);
                return {
                    path, name: named(path, role(path)).label + offsetNote(path), colour: colorOf(role, path, track.color),
                    ...(allowed.includes(path) ? { role: 'base' } : path === comparePath ? { role: 'compare1' } : {}),
                    signal: keyed(signal, path), step: keyed(specFor(path), path), out: excluded(path),
                    unit: source.view(signal, path)?.unit || uncalibratedUnits(!track.input || track.input.fullScale).linear,
                };
            }), trigger);
        }
    }
    /**
     * The spectrum overlay on the new path (screens/compareOverlay.ts): the comparison's recordings in their roles, each
     * one's key with the state and version the answer store gives it (answers/figureKeys.ts), its name and colour as the
     * legend has them, and the legend written from what the figure service counted (計算ア), never counted here.
     */
    function paintFigure(at: { signals: boolean; images: boolean; apart: boolean; settling: boolean; events?: { of(path: string): ReadonlyArray<{ id: number; time: number }>; out(path: string): readonly number[] }; /** The recordings on screen, and the lines (and conditions) they are of. */ tracks: readonly StageTrack[]; lines: readonly StageTrack[]; sets: ComparedSets; comparePath: string | null; referencePath: string | null; allowed: readonly string[]; unreadable: readonly string[]; baseChannel: number | null; channelOf: (path: string) => number | null; gated: boolean; count: number; spread: ReturnType<typeof spreadOfGroup>; playable: (path: string) => Pick<LegendItem, 'path' | 'playing'>; aggregate: string; specFor: (path: string) => StageSpec; unplaced: (path: string) => StageSpec; levelOf: (path: string) => LevelInput | undefined; step?: RecipeStep | undefined; want(wanted: StageSpec, paths: readonly string[]): boolean;
        /** How many recordings' answers are not in yet, of how many asked for. */ left: number; of: number }): void {
        const screen = overlayScreen;
        const { tracks, lines, sets, comparePath, allowed } = at, compareOf = comparePath ? sets.of(comparePath) : [], ofSet = sets.isSet(comparePath);
        const others = lines.filter(track => track.key !== comparePath && !allowed.includes(track.key));
        const slotted = others.filter(track => slotOf(track.key) !== undefined).sort((a, b) => (slotOf(a.key) ?? 0) - (slotOf(b.key) ?? 0));
        const compared = !!comparePath && !allowed.includes(comparePath);
        // Sounds have a Δ against one recording only (no median is taken of them).
        const canDiff = !at.images && !at.apart && !at.events && compared && allowed.length > 0 && (!at.signals || (allowed.length + at.unreadable.length === 1 && compareOf.length === 1));
        const withDiff = canDiff && state.showDiff;
        // (Of two sounds it is one sample's: said only beside their Δ, where it can be seen for what it is. A difference of two means names no point of its own accord: its numbers are read where the pointer is.)
        const said = at.signals ? withDiff : canDiff && !ofSet;
        root.dataset.figure = 'true';
        // (The base's line only where it is one recording. A group's median has no sound of its own: its nearest recording is heard; a mean has none.)
        const median = !!comparePath && !at.referencePath && !ofSet && at.spread?.bandOf !== 'interval' && (comparison.groupBase() || !comparison.slots()[0]);
        const near = median ? deps.nearest?.now('compare', comparePath, comparison.groupBase(), state.baseAllowed.has(state.gateKey ?? '')) : deps.nearest?.none('compare');
        basePath = allowed.length === 1 && !at.unreadable.length && !at.gated ? allowed[0] : null;
        // (Every slot is a row of the report, its track hidden or not; a base recording not counted yet is not known.)
        reported = {
            ...reported,
            sides: comparePath ? [...[...compareOf, ...allowed, ...(at.referencePath ? [at.referencePath] : [])].map(at.levelOf), ...(at.gated || at.unreadable.length ? [undefined] : [])] : [],
            slotted: comparison.slots().slice(1).filter((path): path is LineKey => path !== null && path !== comparePath && !allowed.includes(path)).flatMap(line => sets.of(line)).map(at.levelOf),
        };
        const trackOf = (path: string): StageTrack | undefined => lines.find(track => track.key === path) ?? tracks.find(track => track.key === path);
        const compareAs = (line: string): Array<string | ComparedSet> => (!sets.isSet(line) ? [line] : at.gated ? [] : [{ line, members: sets.declared(line) }]);
        const recordings: OverlayRecordings = {
            others: others.filter(track => slotOf(track.key) === undefined).map(track => track.key),
            // Every recording of the base group (the table's left-out ones too: asked for above, or not askable), judged by the service.
            // Images are of the recordings on screen only (a lane each): of the base, those that are tracks.
            // (A lane a recording likewise: of the recordings on screen.)
            base: at.images || at.apart ? allowed.filter(path => tracks.some(track => track.key === path)) : at.gated ? [] : [...allowed, ...at.unreadable],
            compare: [...(comparePath ? [comparePath] : []), ...slotted.map(track => track.key)].flatMap(compareAs),
            delta: withDiff,
            deltaSaid: said,
            ...(at.spread ? { spread: at.spread.shown, ...(at.spread.bandOf ? { bandOf: at.spread.bandOf } : {}) } : {}),
            // The Δ is of the compared recording, which is not always slot 1's (a tapped or held key, an empty slot 1).
            ...(comparePath && slotOf(comparePath) ? { comparedSlot: role(comparePath) ?? null } : {}),
            ...(at.signals ? { signals: true } : {}),
            ...(at.images ? { images: true } : {}),
            ...(at.apart ? { apart: tracks.map(track => track.key) } : {}),
            ...(at.events ? { events: at.events } : {}),
            ...(at.settling ? { settling: { seconds: SETTLING_S, words: strings.stageSettling.replace('{s}', String(SETTLING_S)) } } : {}),
        };
        const paint: OverlayPaint & { keyOf(path: string, specOf?: (path: string) => StageSpec): FigureKey } = {
            pending: at.left > 0,
            waiting: before => waitingText(strings, before, at.left, at.of),
            // A click on an event's line leaves it out of what follows the trigger, or puts it back (the Recipe's).
            eventPicked: (path, id, out) => toggleEvent({ id, source: path, out })?.(),
            eventRead: (event, moved) => { figureEvent = event; if (event && moved) deps.hint(event.out ? strings.stageEventClickIn : strings.stageEventClickOut); },
            recordingRead: path => { focus.read(path); const said = path === null ? null : focus.hintNow(); if (said) deps.hint(said); }, recordingAcross: (hz, px) => focus.across(hz, px), recordingPicked: (path, hz) => focus.pick(path, hz),
            // (`specOf`: of another scan of the same recordings, the spectrograms laid over one another.)
            keyOf(path: string, specOf: (path: string) => StageSpec = at.specFor): FigureKey {
                // Its kept values' key (the scan's data key, its version), or its state's while it has none.
                const wanted = specOf(path);
                // A base member is compared as the base's channel; any other recording as its own row's. With its file's
                // channel count, the service knows a recording without that channel (no-channel).
                const inBase = at.allowed.includes(path) || at.unreadable.includes(path);
                const channels = { channel: inBase ? at.baseChannel : at.channelOf(path), channels: deps.channelCount?.(path) };
                // Not askable at the step (its file could not be read, or has not the channel compared): failed, as no
                // picture of it can be had; the service says which (its file's state, or no-channel by the counts).
                if (at.unreadable.includes(path) || sets.unread.has(path)) return figureKey(`failed|${wanted.key}|${path}`, 'failed', '0', channels);
                const answer = source.answer(wanted, path);
                // Its values are over what the backend keeps (the scan said so): declared too large, and the service
                // leaves it out with that reason (the budget is a cap; nothing more is asked of it).
                if (source.result(wanted, path)?.stageDataTooLarge) return figureKey(`too-large|${wanted.key}|${path}`, 'too-large', '0', channels);
                // Not in under the file's basis now, but in under an earlier one (the file changed): stale, its key and
                // version the earlier answer's, so the picture stays and its line is not read until the new one comes.
                const earlier = answer.state === 'ready' ? undefined : source.previous(wanted, path);
                const data = answer.state === 'ready' ? answer.value.data : earlier?.stage?.data;
                // The compared recording's failure that is asked again after the pause (not lasting) is on its way:
                // pending, so the figure keeps waiting for it rather than matching without it until the retry and
                // back (members.py matches without a compared recording that failed for good: a region past its end).
                const passing = answer.state === 'failed' && answer.retryAt !== undefined && answer.retryAt !== Infinity && compareOf.includes(path);
                const freshness = data && earlier ? 'stale' : answer.state === 'ready' && !data ? 'failed' : passing ? 'pending' : answer.state;
                // What its levels are in: the earlier scan's for a stale one, else as the paint knows it (the step's own
                // scan, else its track, else the table's answer).
                const level = (data && earlier ? earlier.input : undefined) ?? at.levelOf(path);
                return figureKey(data ?? `${freshness}|${wanted.key}|${path}`, freshness, data ?? '0', {
                    ...(level ? { level: { unit: level.unit ?? '', ref: Number(level.ref ?? 1), label: level.levelReferenceLabel ?? '' } } : {}),
                    ...(level?.calibrationStatus ? { calibrated: level.calibrationStatus === 'calibrated' } : {}),
                    ...channels,
                });
            },
            name: path => named(path, role(path)).label,
            beside: path => { const slot = role(path); return `${slot === undefined ? '' : `${slot} `}${pairWords(deps.rowInfo?.(path)?.label ?? baseName(fileOfKey(path)))}`; },
            note: path => offsetNote(path, at.referencePath),
            failed: path => leftFailedText(strings, source.failure(at.specFor(path), path)),
            // The base's heading: its n and who it left out why, as the figure service counted them; the table's while a
            // picture is on its way.
            // Sounds of a base group, and its spectrograms or one lane each, are drawn each as it is: its heading counts its
            // files, and names no median.
            // Of a recording's own pair, the base is that pair too: its channel word says so ("ch2/ch1", #1027).
            baseName: (counts, mean) => (comparePath ? pairWords(deps.baseHeading(comparePath, comparison.groupBase(), counts && !at.gated ? countedSet(counts.used, counts.excluded) : null, (at.signals || at.images || at.apart) && at.count > 1 ? 'each' : mean || ofSet || at.spread?.bandOf === 'interval' ? 'mean' : undefined)) : ''),
            setWords: counts => (counts ? ` · ${setCountText(countedSet(counts.used, counts.excluded), strings, strings.entryBaseMean)}` : ''),
            style(path, line) {
                if (line === 'delta') return { colour: DIFF_COLOR, width: 1.5 };
                if (line === 'base' || line === 'member') return { colour: ROLE_COLORS[0], width: line === 'base' ? 2 : 1 };
                const own = (path ? trackOf(path)?.color : undefined) ?? ROLE_COLORS[1];
                if (line === 'compare1') return { colour: colorOf(role, path ?? '', own), width: 2.2 };
                return line === 'other' ? { colour: own, width: 1.2 } : { colour: colorOf(role, path ?? '', own), width: 1.8 };
            },
            legend({ baseTitle, word }) {
                const namedOnFigure = (path: string, slot: number | undefined): ReturnType<typeof named> => { const name = named(path, slot); const said = at.gated && sets.isSet(path) ? strings.stageBaseNoLine : word(path); return said ? { ...name, label: `${name.label}${said}` } : name; };
                const group = !!comparePath && (comparison.groupBase() || !comparison.slots()[0]);
                const moved = group ? allowed.filter(path => offsetOf(path)).length : 0;
                const items = overlayLegendItems({ comparePath, referencePath: at.referencePath, role, slot: slotOf, comparedColour: trackOf(comparePath ?? '')?.color, named: namedOnFigure, strings }, others, {
                    title: comparePath ? baseTitle : '',
                    group,
                    // Its role chip says "Base": the heading's own "Base · " is not said twice.
                    ...(allowed.length === 1 && role(allowed[0]) === 0 ? { recording: allowed[0], recordingTitle: baseTitle.startsWith(`${strings.entryBase} · `) ? baseTitle.slice(`${strings.entryBase} · `.length) : baseTitle } : {}),
                    // A group's recordings are not named here: how many of them stand at a time offset is said by the group.
                    ...(moved ? { offset: { text: strings.stageOffsetCount.replace('{n}', String(moved)), hint: strings.hintStageOffset } } : {}),
                    ...(near ? { near: { ...near, playing: near.state === 'ready' && deps.playing?.() === near.file } } : {}), aggregate: at.aggregate, gated: at.gated, count: at.count, held: state.held !== null, playable: at.playable,
                });
                legendWritten = writeStageLegend(query<HTMLElement>('[data-stage-legend]'), legendHtml(items, strings), legendWritten, document);
                // (Drawn with the legend's ■: whenever what plays changes.)
                syncDeltaListen();
                return items.filter(item => item.memo).length;
            },
        };
        // (While the picture before stays, so does what its sentence is of.)
        if (screen.show(recordings, paint)) {
            writeFigureTitle(query<HTMLElement>('[data-stage-figure-title]'), at.step ? stepChipLabel(at.step, strings, comparison.region()) : '');
            const region = comparison.region();
            // (Played by its file, every channel of it: a base that is no track, or another channel of the compared file, has no sound of its own. For a median its nearest recording is heard.)
            baseHeard = near?.state === 'ready' ? near.file : !near && !!comparePath && !!basePath && !!trackOf(basePath) && fileOfKey(basePath) !== fileOfKey(comparePath) ? basePath : null;
            conclusion.of(said && comparePath ? {
                compared: { name: named(comparePath, role(comparePath)).label, slot: slotOf(comparePath) ?? 1, colour: colorOf(role, comparePath, trackOf(comparePath)?.color ?? ROLE_COLORS[1]) },
                base: { name: basePath ? named(basePath, role(basePath)).label : at.spread?.bandOf === 'interval' ? strings.stageConclusionGroupMean : strings.stageConclusionGroup, heard: baseHeard !== null },
                step: at.step ? stepChipLabel(at.step, strings, region) : '',
                region: region ? `${strings.stepRegion} ${secondsSpanText(region.start, region.end)}` : null,
            } : null, !!state.heldStep);
        }
        syncDeltaListen();
        // The spectrograms of the sound the spectrum shown is of, where the step shown makes a spectrum of the sound itself:
        // of the recording whose line is touched, and of the base recording and the compared one laid over one another.
        const sound = at.step && spectrumOfSound(at.step) && !at.referencePath ? at.step : null, one = allowed.length === 1 && !at.unreadable.length && !at.gated ? allowed[0] : null;
        const entry = deps.recipe();
        const pictureOf = (path: string): StageSpec | undefined => { const own = sound ? spectrogramSpec(at.unplaced(path), sound.id, entry?.runRecipe ?? entry?.recipe) : undefined; return own && placedSpec(own, deps.offsets?.(), fileOfKey(path), undefined); };
        const pictured = (path: string): StageSpec => pictureOf(path) ?? at.specFor(path);
        const recording = (path: string, colour: string): StackRecording => ({ path, image: paint.keyOf(path, pictured), name: named(path, role(path)).label + offsetNote(path), short: paint.beside(path), colour });
        focus.paint(sound ? { lines: [...recordings.others, ...recordings.base, ...recordings.compare.flatMap(line => (typeof line === 'string' ? [line] : line.members))], of: path => { const own = pictureOf(path); if (!own || sets.isSet(path)) return null; at.want(own, [path]); return recording(path, paint.style(path, allowed.includes(path) ? 'base' : path === comparePath ? 'compare1' : 'compare').colour); } } : null);
        if (!sound) { stack.paint(null); return; }
        if (!compared || !comparePath || !(allowed.length + at.unreadable.length || at.gated)) { stack.paint({ none: 'roles' }); return; }
        // (One base recording that cannot be read is no group: the base's heading says why it is left out.)
        if (!one || ofSet) { stack.paint(!ofSet && !comparison.groupBase() && comparison.slots()[0] ? null : { none: 'group' }); return; }
        if (!pictureOf(one) || !pictureOf(comparePath)) { stack.paint(null); return; }
        // (Of other lengths, with no region that cuts them alike, or of other rates: the figure service would say so of their pictures.)
        const [ours, theirs] = [comparePath, one].map(path => deps.lengthOf?.(fileOfKey(path)));
        // (With a time offset they are laid over one another where both are, whatever their lengths.)
        const unlike = !!ours && !!theirs && (ours.rate !== theirs.rate || (!liveRegion() && !offsetOf(comparePath) && !offsetOf(one) && Math.abs(ours.seconds - theirs.seconds) > 0.05));
        if (stack.wants(unlike)) {
            // (One asking for both where they are scanned alike, as the comparison's own pictures are asked.)
            for (const { wanted, paths } of scannedAlike([one, comparePath], pictured)) at.want(wanted, paths);
        }
        const outside = [...slotted.map(track => track.key).filter(line => !sets.isSet(line)), ...recordings.others];
        stack.paint({ of: {
            base: recording(one, ROLE_COLORS[0]),
            compare: recording(comparePath, colorOf(role, comparePath, trackOf(comparePath)?.color ?? ROLE_COLORS[1])),
            fade: { compare: paint.keyOf(comparePath), base: [paint.keyOf(one)] },
            waiting: before => waitingText(strings, before, [one, comparePath].filter(path => source.result(pictured(path), path) === undefined).length, 2),
        }, unlike, missing: {
            recordings: outside.map(path => ({ path, name: paint.beside(path), slotted: slotOf(path) !== undefined })),
        } });
    }
    return {
        root,
        bar: stepBar.element, recipeName: stepBar.recipeName,
        whole: stepBar, chosenStep: () => state.stage,
        report,
        exportFigure,
        active: () => state.on,
        // A file's role, for its track beside the comparison: as its role chip reads it (compare slots before the base).
        role: filePath => roleSlot(comparison.slots(), filePath),
        showCompared(filePath, line) {
            const slot = slotShowing(comparison.slots(), filePath, line, comparison.compared());
            if (slot === undefined || slot === comparison.compared()) return;
            comparison.setCompared(slot);
            if (state.on) deps.rerender();
        },
        playTarget,
        play(line, at) {
            const path = line ?? playTarget();
            if (!path || !deps.play || isCondition(path)) return false;
            deps.play(path, null, false, at);
            return true;
        },
        hasRegion: () => liveRegion() !== null,
        open(next) {
            openStageState(state, next);
            comparison.opened();
            stack.wholeZoom();
            lanesScreen.reset();
            this.setActive(true);
        },
        openRecipe(recipe, said, region, file) {
            // Open first, so the bar holds the chain on screen and ↶ can bring it back.
            if (!state.on) this.open();
            // The screen redraws later: the bar is handed the chain on screen now, for ↶ to keep.
            paintNow();
            stepBar.edit(recipe, said, region, file);
            this.open(typeof recipe.output === 'string' ? recipe.output : undefined);
        },
        setActive(next) {
            state.on = next;
            root.hidden = !state.on;
            if (!state.on) {
                deps.showLanes(true);
                // The Figure lives while the comparison is shown: left, it is disposed and its holdings released (第 6 節), and its marks on the plain tracks go.
                leaveFigure(); unmarkLanes();
                document.querySelectorAll<HTMLElement>('[data-lane-label]').forEach(canvas => { canvas.setAttribute('aria-label', canvas.dataset.laneLabel ?? ''); delete canvas.dataset.laneLabel; });
            }
            deps.rerender();
        },
        paint() {
            lanesMarked = false;
            paintNow();
            overlayScreen.marks();
            stack.marks(); focus.marks();
            if (!lanesMarked) unmarkLanes();
        },
        handle: message => source.handle(message), soundMoved: () => focus.marks(),
        snapshot() {
            const view = shownCompare.view;
            return {
                open: state.on,
                // Files, as the host has them: a line (a channel row's key, #1027) is of its file.
                comparing: shownCompare.path ? fileOfKey(shownCompare.path) : null,
                comparingLine: shownCompare.path,
                base: comparison.slots()[0] ? fileOfKey(comparison.slots()[0] ?? '') : null,
                baseLine: comparison.slots()[0] ?? null,
                headline: query<HTMLElement>('[data-stage-headline]').textContent ?? '',
                stage: state.on ? chosen() : null,
                frame: view?.frame ?? null,
                kind: view ? (isSignal(view) ? 'line' : view.kind) : null,
                ...pictureSummary(overlayScreen.inspect()),
                invalidSteps: stepBar.element.querySelectorAll('.step-chip.is-invalid').length,
            };
        },
        filterCurve: () => filterCurve.paint(),
        dispose() { releaseTitles(); removeKeys(); removeViewKeys(); document.removeEventListener('pointerdown', outsideView, true); overlayScreen.hide(); lanesScreen.hide(); stack.dispose(); focus.dispose(); stepBar.dispose(); },
        attach() { /* nothing of the tracks' surface is the comparison's: the plots are the Figure's own, its gestures on its canvas */ },
    };
}
