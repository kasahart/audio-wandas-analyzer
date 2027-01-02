/**
 * The entry screen: a folder's recordings, one row per recording and channel, with the attributes of the CSV
 * the user picked and what each file's header says. The user picks the value and the grouping, filters
 * and sorts each column like a spreadsheet, and puts rows in slots 0–3 to compare them. The entry analyses
 * nothing: a row put in a slot becomes a track, and the comparison asks for its pictures. Keys while a row has the focus: 0–3 (put the row in that slot), Space (play it),
 * M (its memo), Enter (open the slotted rows), ↑/↓ (move), Esc (close what is open, then leave). Keys on a
 * button or a field are that element's own.
 */
import type { EntryCalibrateAllMessage } from '../../../shared/protocol/panelMessages';
import { createLatestAnswers } from '../common/answerStore';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { rangePopoverStrings, type UiStrings } from '../../../shared/i18n/strings';
import { uiNumber } from '../../../shared/utils/format';
import type { EntryOpenMessage, EntryProbeCancelMessage, EntryProbeMessage, EntryProbePublication, EntryPublication, EntrySaveSessionMessage } from '../../../shared/analysis/entryScan';
import { csvColumnTitle, type ExclusionReason, type FigureSet } from '../common/figureModel';
import { batchBundle, batchCount } from '../../../shared/batch/batchBundle';
import { distributionGroups, distributionSizes, leafGroups } from './distributionGroups';
import { createDistributionUnder, type DistributionUnder, type RowSound } from './distributionUnder';
import { compareGroupNames, groupLabels } from '../../../shared/dataset/distribution';
import type { FigureAnswers } from '../../answers/figureRequests';
import { BINS_LANE_ID, createDistributionFigure } from '../../screens/distributionFigure';
import { createFilterPopover } from './entryFilterPopover';
import { createEntryConditions, folderStopOf, type FolderStop } from './entryConditions';
import { rowsInView, THUMB, THUMB_COLUMN_PX, THUMB_NAME_LEAST_PX, THUMB_REST_MS, type ThumbPlace, type ThumbRow } from '../common/rowThumbs';
import { channelOfRow, createEntryBase } from './entryBase';
import { HostRequests } from '../common/hostRequests';
import { LARGE_BASE } from '../common/unaskedLimit';
import { runnableRecipe, stepLimits } from '../steps/stepBar';
import type { ReportRows } from '../common/reportRow';
import { activeSlotReferenced, brokenStep, endsInEvents, isRecipeChain, recipeChain, recipeNodes } from '../../../shared/recipe/recipeSteps';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import { baseName, isMetadataCandidate } from '../../../shared/analysis/entryMetadata';
import { roleColorOf } from '../../../shared/gui/roleColors';
import { roleName } from '../../../shared/gui/roleNames';
import { csvErrorText } from '../../../shared/dataset/csvDiagnostics';
import { keyRouterFor } from '../../shell/keyRouter';
import { createHeaderProbe, readCost } from './entryHeaders';
import { createRedraw, createThrottle } from './entryRedraw';
import { createSessionSaver, createTableSession, withCsvToAttach } from './entrySession';
import { notListed, notListedCount, writeNotListedButton, type AttachedCsv, type NotListed } from './notListed';
import { createRowNotes } from './rowNotes';
import { comparedKeys, settledKey, restoredSlots, roleKey, roleSlot, slotFiles as filesOfSlots, slotsOfFile, slotsOfFolder, withoutFile, withSlot } from '../common/entrySlots';
import type { ComparisonState } from '../../state/comparison';
import type { StepsState } from '../../state/steps';
import { setHint } from '../common/hintFooter';
import { ENTRY_KEYS, keyAction } from '../common/shortcuts';
import {
    annotatedCsv, datasetRows, fileOfKey, folderLevels, groupOf as datasetGroupOf, isInfo, matchCsv, readDatasetCsv, tableCsv, valueOf, visibleRows,
    type ColumnId, type DatasetCsv, type DatasetFilter, type DatasetRow, type FileInfo, type GroupId, type LineKey, type ValueId,
    type ValueRange,
    lineKey, recordingKey, rowTitle,
} from '../../../shared/dataset/datasetTable';
import { recordingTitles } from '../../../shared/dataset/recordingTitles';
import { createEntryCompared, createRest } from './entryCompared';
import { fileNamed, recordingAt, rowKeyAt } from './entryNamed';
import { createEntryKept } from './entryKept';
import type { KeptOfFolder } from '../common/keptComparison';
import { createEntryLines } from './entryLines';
import { createEntryOpened, type EntryOpened } from './entryOpened';
import { createEntrySets, createSetActions } from './entrySets';
import { createBasePicker } from './entryBasePicker';
import { createLeftOut } from './entryUndo';
import { createEntryPools } from './entryPools';
import { createEntryBaseField, type BaseMedian } from './entryBaseField';
import { createEntryAtFigure, type EntryAtFigure } from './entryAtFigure';
import { isCondition, setOf, subjectOf } from '../../../shared/dataset/conditions';
import { roleCellName } from '../common/roleCells';
import { closesEntryDialog, rowTaken, filterChipText, focusedLine, neighbourOf, rowWindow, tableLines, datasetColsHtml, datasetHeadHtml, datasetRowsHtml, entryScreenHtml, filterChipsHtml, formatValue, leadHtml, markHtml, toolsHtml, distributionLegendHtml, batchPopHtml, infoColumns, groupOptionsHtml, memoPopHtml, slotMenuHtml, notListedRowsHtml, sortOptionsHtml, tracksConfirmHtml, valueOptionsHtml, type DatasetScreenView, type EntryStrings } from './entryTableHtml';
import { ENTRY_ROW_HEIGHT } from '../common/listSizes';
import { writeKeptRows } from './keptRows';
import type { TracksStand } from '../common/types';

/** Scan results are redrawn at most this often (entryRedraw.ts' createThrottle). */
const REDRAW_MS = 250;
/** From this width of the window the distribution stands beside the table without being asked for (docs/design-spec.md D02, D05). */
const DIST_BESIDE_FROM_PX = 1200;
/** The table's rows are this tall, exactly (CSS: .entry-table tr.entry-row), so only the rows on screen are drawn. */
const ROW_HEIGHT = ENTRY_ROW_HEIGHT;
/** A CSV larger than this is read but not kept for the next session (the webview's state would grow too large). */
const KEEP_CSV_BYTES = 2 * 1024 ** 2;
/** The session is saved this long after the last change, so typing or dragging saves once. */
const SESSION_SAVE_MS = 600;

/** What the user chose to see: the value, the grouping, the filters and order, and which list. */
interface EntryChoices {
    value: ValueId;
    group: GroupId;
    filters: DatasetFilter[];
    sort: DatasetScreenView['sort'];
    mode: DatasetScreenView['mode'];
    /** 「比較中のみ」: the table narrowed to the files on a track. */
    tracksOnly: boolean;
}

const defaultChoices = (): EntryChoices => ({ value: 'none', group: 'none', filters: [], sort: { column: 'name', descending: false }, mode: 'all', tracksOnly: false });

/** What the steps are checked against in a comparison: its recordings' (the fewest channels, the lowest and the highest rate), not the folder's. */
export interface ComparedLimits { channels?: number; sampleRate?: number; fastestRate?: number }

/** What a comparison of the slotted files needs of the entry table (the track view's steps mode, D and the report). */
export interface CompareData {
    slots: (string | null)[];
    /** The step bar's Recipe, and the one the comparison runs (invalid steps left out; undefined = the host's own). */
    recipe?: RecipeDocument | null;
    runRecipe?: RecipeDocument;
    /** Steps that failed on a file, left out of the chain run. */
    failed?: Readonly<Record<string, string>>;
    /** The step the comparison opens on; the chain's end without one. */
    stage?: string;
    /** How many times a file's calibration or the file itself changed while the folder is open: part of what its pictures are of (stageBasis). */
    fileEpoch?(path: string): string;
}

/**
 * Tiles group after group: each group's tiles gathered by the group's exact name (in the order they came), the groups
 * in the distribution's order (compareGroupNames; names it counts as equal, such as 1 and 01, stay groups apart, in
 * the order they first came).
 */
export function tilesByGroup<T extends { group: string }>(tiles: readonly T[]): T[] {
    const gathered = new Map<string, T[]>();
    for (const tile of tiles) {
        const group = gathered.get(tile.group);
        if (group) group.push(tile); else gathered.set(tile.group, [tile]);
    }
    const order = [...gathered.keys()];
    return order.map((name, index) => ({ name, index })).sort((a, b) => compareGroupNames(a.name, b.name) || a.index - b.index).flatMap(entry => gathered.get(entry.name) ?? []);
}

/**
 * A table row as a tile of the tile view (tilePanel.ts): its recording and channel (from 0), its caption's words, the
 * slot it is in (-1: none), its memo and its group's name in the table's group column ('' without one). (Its tools are asked for apart, for the picked tile alone: tileTools.)
 */
/** `line`: which row of the table it is (its first there), whatever order the tiles lie in; null: none of them. */
export interface EntryTile { key: LineKey; filePath: string; channel: number; line: number | null; name: string; value: string; slot: number; memo: string; group: string; seconds?: number }

export interface EntryScreenDeps {
    document: Document;
    /** The page's figure requests: for the distribution on the new path, shown to the tests only. */
    figures?: FigureAnswers;
    window: Pick<Window, 'addEventListener' | 'setTimeout' | 'clearTimeout' | 'requestAnimationFrame'> & { performance: Pick<Performance, 'now'> };
    strings: UiStrings;
    /** What is compared: its slots and base group are read and set here. */
    comparison: ComparisonState;
    /** The steps: kept with the folder's session here. */
    steps: StepsState<RecipeDocument>;
    /** The first rows of the folder's CSVs were read: which files are recordings. */
    csvsRead?(isRecording: (path: string) => boolean): void;
    /** The side panel's width (CSS px), as a drag of its edge sets it. */
    setListWidth?(width: number): void;
    post(message: EntryOpenMessage | EntryProbeMessage | EntryProbeCancelMessage | EntrySaveSessionMessage | EntryCalibrateAllMessage): void;
    loadSlots(): readonly (string | null)[] | undefined;
    saveSlots(slots: (string | null)[]): void;
    /** The attribute CSV the user picked (its name and text), kept for the next session; undefined forgets it. */
    loadCsv?(): { name: string; text: string } | undefined;
    saveCsv?(csv: { name: string; text: string } | undefined): void;
    /** The Recipe edited in the step bar; anything unreadable is dropped with a one-line warning. */
    loadRecipe?(): unknown;
    saveRecipe?(recipe: RecipeDocument | undefined): void;
    /** Leaves the entry screen for the comparison on these files. */
    openFiles(filePaths: string[], comparison: CompareData): void;
    /** New results or conditions while the comparison is open, so it can redraw. */
    compareChanged?(): void;
    /** `narrowedChanged`: the files the table is narrowed to (`narrowed()`) changed. `showTable`: what was pressed over another arrangement opens in the table. */
    narrowedChanged?(): void; showTable?(): void;
    /** The table was drawn again: its rows, their order or the row picked may have changed (the tile view follows). */
    painted?(): void;
    /** How many tiles the tile view shows in a row while it is open (the arrow keys then move among tiles); null: the table is shown. */
    tileColumns?(): number | null;
    /**
     * The table's rows in view, each with the element its small picture goes in (drawn by the tile panel from the
     * pictures it keeps); `rest`: the table has come to rest, so the pictures not kept are asked for. None: no pictures.
     */
    thumbs?(items: readonly ThumbPlace[], rest: boolean, most?: number): void;
    /** The distribution on its own has no pictures at their values (the Web version): its recordings are in the row under it. */
    distributionDots?: boolean;
    rowSound?: RowSound;
    /** A recording's picture on the distribution was pressed: it plays where a press on a picture does ("touch plays"); the answer takes it back. */
    pictureTouched?(row: ThumbRow): (() => void) | void;
    /** Whether the tile view lays the tiles in rows of their own for each group: the tiles are then given group after group. */
    tileGrouped?(): boolean;
    /** The tile above (-1) or under (+1) a tile as the tile view lays them; null where none is. */
    tileBeside?(key: string, step: -1 | 1): string | null;
    /** Closes the tile view's larger view where it is open (Esc): whether it was. */
    closeTileLarge?(): boolean;
    announce(text: string): void;
    download(csv: string, fileName: string): void;
    /** The recipe button's name of a chain, as a file can have it. */ recipeName(recipe: RecipeDocument | null): string;
    /** Saves the folder and says `said` of the name it was saved under, once it is. */
    saveFolder?(folder: string, files: Array<{ name: string; text: string }>, said: (saved: string) => string): void;
    /** Where the table sits while it is not maximized: the track view's side panel (the page's body without one). */
    dock?: HTMLElement | null;
    /** The table was widened to the whole window, or shrunk back into the side panel. */
    maximizedChanged?(maximized: boolean): void;
    /** Beside the figures on a narrow page: the list is done with (one was pressed), or has something to ask. */
    foldList?(folded: boolean): void;
    /** The list stands beside the tracks (Tracks is shown, not Compare): a press in it shows the recording there, and it comes into sight. */
    inTracks?(): boolean; revealTrack?(filePath: string): void;
    /** A step failed on a file: the step bar that shows the chain marks it. */
    stepsChanged?(): void;
    /** The files shown as tracks in the track view, each with whether it is hidden there (👁). */
    shownTracks?(): ReadonlyMap<string, boolean>;
    /** Shows a file as a track, or takes it off the track view. */
    setShown?(filePath: string, shown: boolean): void; /** Shows one for a look beside the tracks. */ look?(this: void, filePath: string): void;
    /** Shows many files as tracks at once (one analysis request), or takes them all off. */
    setShownMany?(filePaths: readonly string[], shown: boolean): void;
    /** How the tracks stand, and a change that puts some back as they stood. */
    tracksStand?(this: void): TracksStand;
    puttingBack?(this: void, stood: TracksStand, run: () => void): void;
    /** Hides a shown track in the track view, or shows it again. */
    setHidden?(filePath: string, hidden: boolean): void;
    /** ▶ on a row: plays the file alone, shown as a track while it plays; again stops it. */
    play?(filePath: string): void;
    /** Plays what Play in the bar plays; `chose`: a row was pressed, for it. */ playAtHand?(): void; chose?(filePath: string): void;
    playing?(): string | null;
    /** The numbers of a recording's findings, as the row's marks (html). */
    findingsOf?(this: void, filePath: string): string; /** Their words, for the table as CSV. */ findingWords?(this: void, filePath: string): string;
    /** The colour a file's track is drawn in (its role's, else its own); undefined for a file not shown as a track. */
    recordingColor?(filePath: string): string | undefined;
}

export interface EntryScreen extends ReportRows, EntryOpened, KeptOfFolder {
    /** Lists `filePaths` from the opened folder `rootPath`, below which tables name recordings by path; maximized unless told not to. */
    /** `csv`: an attribute CSV the folder brings, attached to it alone (else the CSV kept from last time comes back). */
    open(filePaths: string[], rootPath?: string, maximize?: boolean, csv?: { name: string; text: string }): void;
    /** Files added from elsewhere (＋ Add files, a drop): rows of the "added files" group, scanned like the rest. */
    addFiles(filePaths: string[]): void;
    /** Whether the table covers the window (maximized); in the side panel it is not "open" over the track view. */
    isOpen(): boolean;
    /** Whether a folder's recordings are listed at all (maximized or in the side panel). */
    isListed(): boolean;
    /** The recording of the row the user picked (a press, the arrow keys, a tile, a point of the distribution); null while none was. */
    pickedFile(): string | null;
    /**
     * Picks a recording chosen elsewhere (a track, the comparison shown): its row `line` where that is listed, else its
     * first listed row, brought on screen. A recording the filters hide is not picked: the filters stay.
     */
    pickFile(filePath: string, line?: string): void;
    /** The file of the recording Trend names by its path in the folder, or null when the table has none. */
    fileNamed(name: string): string | null;
    /** The recording at that very path ('/' between its parts), with its length (s) as its header says it, once read. */
    recordingAt(path: string): { filePath: string; seconds?: number } | null;
    /** Picks the row of the recording of that name in the folder, and of its channel (from 0) where it has a row. */
    pickNamed(name: string, channel: number): void;
    /** The picked row's line (its key: a recording, or one channel of it), or null while none is picked. */
    pickedLine(): string | null;
    /** Whether a recording is picked that no row listed now shows (a filter hides it): nothing on screen says it is the one. */
    pickHidden(): boolean;
    /** Plays `hand` where it is listed, else the picked row's recording (again stops it); false, and nothing done, while no row is picked either. */
    playPicked(hand?: string | null): boolean;
    /** The file playPicked plays, or null. */
    playTarget(hand?: string | null): string | null;
    /** The name of the recording in each role 0–3 as its row shows it (null: the role is empty). */
    roleNames(): Array<string | null>; baseCondition(): string | null; baseMedian(): BaseMedian | null;
    /** A file's name as every screen writes it: with its folder where another opened recording has the same name (recordingTitles.ts). */
    fileTitle(this: void, path: string): string;
    /** Maximized, shows the distribution alone over the whole window (the table hidden, its filters and picked row kept), or the table beside it again. */
    setDistributionOnly(only: boolean): void;
    /** The recordings leafed through under the distribution. */
    under: Pick<DistributionUnder, 'shown' | 'soundMoved' | 'soundEnded'>;
    distributionOnly(): boolean;
    /** Whether the recordings' small pictures are wanted (the choice of the folder). */
    picturesWanted(): boolean;
    /** The row of conditions is another of the folder's arrangements' while the switch's plate is dragged past half-way to it (null: its own again); that arrangement is not opened. */
    previewConditions(stop: FolderStop | null): void;
    /** Why no distribution can be drawn now (no CSV picked, no column of numbers), or null. */
    distributionRefusal(): string | null;
    /** Opens the comparison of the slots as Enter on the maximized table does; false, and nothing done, while nothing is compared. */
    openCompare(): boolean;
    /** Takes off its key context, its plots' gestures and its step bar's keys (the clean-up promise of keyRouter and attachPlotInteraction). */
    dispose(): void;
    /** Widens the table to the whole window, or shrinks it back into the side panel. */
    setMaximized(maximized: boolean): void;
    /** Whether the distribution stands beside the table, or the tiles, over the window. */
    distributionWith(view: 'table' | 'tiles'): boolean;
    /** The column whose values are on show (its id; 'none': no value). */
    valueColumn(): string;
    /** Whether the side panel's table has the keyboard (a key goes to it, not to the lanes). */
    hasFocus(): boolean;
    /** The track view's tracks changed (shown, hidden, taken off): the rows' ＋ / 👁 / × follow. */
    tracksChanged(): void;
    /** A track was taken off in the track view (its lane's ×): the file leaves its slot too. */
    trackRemoved(filePath: string): void;
    notAdded(filePaths: readonly string[], full?: readonly string[]): void; waiting(): string[]; makeRoom(): void; // Asked for, and no tracks after all: what is compared is as it was without them.
    /** Takes the host's entry messages; false for anything else. */
    handle(message: { type: string }): boolean;
    /** Shows the table again as it was, its slots too, without scanning (the comparison's way back). */
    show(): void;
    /** A step that failed on a file (a comparison scan's): it is left out of the chain run. */
    stepFailed(step: string, reason: string): void;
    /** What the comparison needs of the table: its slots and Recipes. */
    compareData(): CompareData;
    /** Whether the rows are grouped: with slot 0 empty, the base is then the compared file's group median. */
    grouped(): boolean;
    /** A track's role: the slot its file is in (1–3 first, then 0) and that row's channel (null: the channels together). */
    trackRole(filePath: string): { slot: number; ch: number | null } | undefined;
    /**
     * Puts a track's file in a slot (its slotted row if it has one, else its first row), or takes it out of every
     * slot (`from`: of that one alone); the track stays on the track view either way.
     */
    setTrackRole(filePath: string, slot: number | null, from?: number): void;
    /** The tracks without a number, and what takes them off. */
    looseTracks(): string[]; dropLoose(): void;
    /** The recordings of a condition compared, as lines (their rows' keys): those of its filters, one that could not be read among them. */
    members(condition: string): Array<{ key: string; read: boolean; channels?: number; rate?: number; seconds?: number }>;
    /** What a compared file is measured against: the slot-0 file, or the other files of its group. */
    basePaths(comparePath: string, group?: boolean): string[];
    /** The base's heading over a figure's set of its members (the figure service's counts); none yet: its name alone. */
    /** `each`: its waveforms drawn each, so the set's n is said as "n files" (entryBaseCount), not a median's. */
    baseHeading(comparePath: string, group: boolean, set: FigureSet | null, drawn?: 'each' | 'mean'): string;
    /** The base group's recordings the table knows cannot be drawn with it: fewer channels than the one compared, or a file that could not be read. */
    baseLeft(comparePath: string, group: boolean): Array<{ path: string; reason: ExclusionReason }>;
    /** How many channels a line's file has (its rows' count); undefined for a file the table does not list. */
    channelCount(line: string): number | undefined;
    /** The channel a line (a channel row's key or a file's path) is drawn with when `comparePath` is compared (null: its channels together). */
    stageChannel(this: void, path: string, comparePath: string | null, group?: boolean): number | null;
    /** How much audio these files are and about how long reading them takes, by the lengths their headers say. */
    cost(paths: readonly string[]): { seconds: number; ms: number };
    /** A compared file's name (with its channel), its value on show and its memo. */
    rowInfo(path: string): { label: string; value: string; memo: string };
    /** 「レシピをまとめて書き出す」 from the comparison: its choice of rows, then the bundle. */
    openBatch(): void;
    /** Asks for the CSV of values for the recordings (Add ▾). */
    pickCsv(): void;
    /** The table's exports, from Export ▾. */
    exportTable(): void;
    exportNotes(): void;
    /** What the table is narrowed to, for the report. */
    selection(): { value: string; group: string; filters: string[]; excluded: number };
    /**
     * The files left by the table's filters, exclusions and 「比較中のみ」, whichever list is shown, and the channels (from 0) left
     * of a file whose channels are not all left; null when neither takes a row out. The trend view draws these; `trendFiles`: the files alone, all of them where none is out.
     */
    narrowed(): Array<{ file: string; channels?: number[] }> | null; trendFiles(): string[];
    /**
     * The table's rows as the tile view shows them: in its order, a recording once (its first row there, whose
     * channel the tile shows), each with its name and the value on show as the table writes them; and the row picked. `recording`: one to play, left out by a filter or not.
     */
    tileRows(): { tiles: EntryTile[]; picked: string | null; grouping: string | null; slots: Array<EntryTile | null> };
    recording(filePath: string): EntryTile | undefined;
    /** A row's tools as the table writes them (markup of its own buttons: a press is the table's action on the row), for the picked tile. */
    tileTools(key: string): string;
    /** A tile was picked: its row takes the table's focus. */
    pickRow(key: string): void;
    /** The table is shown again after the tiles: the picked row is brought on screen. */
    revealRow(key: string): void;
    /** Turns the "Compared" filter on: the compared files and their base. */
    showCompared(): void;
    /** The base and what is compared, changed at the figure. */
    atFigure: EntryAtFigure;
    /** No base is chosen yet, and the base field asks for one. */
    asksBase(): boolean;
    /** The chain (the edited one, else the host's), the one that runs, and the steps that failed on a file (with why); `compared`: the recordings they run on, when not the table's. */
    recipes(compared?: ComparedLimits): { recipe: RecipeDocument; runRecipe?: RecipeDocument; failed?: Readonly<Record<string, string>> } | null;
    /** Whether the table has settled on the folder last opened: its stored session came back (what is set before is overwritten by it). */
    loaded(): boolean;
    /** Sorts the table by a column (as its ▾ → ascending / descending). */
    setSort(column: DatasetScreenView['sort']['column'], descending: boolean): void;
    /** What the table currently shows, for tests. */
    snapshot(): {
        open: boolean; docked: boolean; cols: number; rows: number; visible: number; slots: (string | null)[]; focused: string | null;
        value: string; group: string; filters: DatasetFilter[]; sort: { column: string; descending: boolean }; excluded: string[]; memo: Record<string, string>;
        mode: string; unmatched: number; csv: string | null; playing: string | null; visibleKeys: string[];
        dist: { groups: Array<{ name: string; n: number; inRange: number }>; missing: number; unit: string; low: number; high: number; range: { low: number; high: number } | null; base: string | null; strip: boolean } | null;
    };
}

export function createEntryScreen(deps: EntryScreenDeps): EntryScreen {
    const { document, window, strings } = deps;
    const text: EntryStrings = strings;
    const host = document.createElement('div');
    host.innerHTML = entryScreenHtml(text);
    const screen = host.firstElementChild as HTMLElement;
    (deps.dock ?? document.body).append(screen);
    const query = <T extends Element>(selector: string): T => {
        const element = screen.querySelector<T>(selector);
        if (!element) throw new Error(`entry screen: no ${selector}`);
        return element;
    };
    const head = query<HTMLElement>('[data-entry-head]');
    const body = query<HTMLElement>('[data-entry-rows]');
    const cols = query<HTMLElement>('[data-entry-cols]');
    const table = query<HTMLElement>('[data-entry-table]');
    const chipsBox = query<HTMLElement>('[data-entry-chips]');
    const probeBox = query<HTMLElement>('[data-entry-probe]');
    const valueSelect = query<HTMLSelectElement>('[data-action="entry-value"]');
    const groupSelect = query<HTMLSelectElement>('[data-action="entry-group"]');
    const baseSelect = query<HTMLSelectElement>('[data-action="entry-base"]');
    const sortSelect = query<HTMLSelectElement>('[data-action="entry-sort"]');
    const countBox = query<HTMLElement>('[data-entry-count]');
    const confirmBox = query<HTMLElement>('[data-entry-confirm]');
    const picturesPick = query<HTMLElement>('[data-entry-pictures]');
    const picturesInput = query<HTMLInputElement>('[data-action="entry-pictures"]');
    const besideInput = query<HTMLInputElement>('[data-action="entry-dist-beside"]');
    const thumbsLayer = query<HTMLElement>('[data-entry-thumbs]');
    const csvInput = query<HTMLInputElement>('[data-entry-csv-input]');
    const tableWrap = query<HTMLElement>('.entry-table-wrap');
    /** The distribution is drawn on the next frame after a change, once however many changes ask. */
    let distributionAsked = false;
    const scheduleDistribution = (): void => {
        if (distributionAsked) return;
        distributionAsked = true;
        window.requestAnimationFrame(() => { distributionAsked = false; paintColumn(); });
    };
    // A range of the value picked on the distribution: a chip, which narrows the table.
    const pickValueRange = ({ low, high, closed }: ValueRange): (() => void) => {
        const back = tableNow();
        focus.picked = false;
        choose({ filters: [...chosen.filters.filter(filter => filter.column !== chosen.value), { column: chosen.value, kind: 'range', low, high, ...(closed ? { closed: true } : {}) }], mode: 'all' }, true);
        deps.announce(strings.dsDistPicked.replace('{n}', uiNumber(shownRows.length, strings.uiLocale)));
        return back;
    };
    const pickDistributionRow = (key: string, picture: boolean): (() => void) => {
        const back = tableNow(), touched = picture ? thumbRowOf(key) : null;
        if (under.shown()) { under.row.toRow(key); return back; }
        focusRecording(key);
        const quiet = touched ? deps.pictureTouched?.(touched) : undefined;
        return () => { quiet?.(); back(); };
    };
    /** The table goes to a recording picked on the distribution. */
    const focusRecording = (key: string): void => {
        // The very row the readout read (R7, R13), filters off if they hide it: never another row of its file. A
        // dot of a recording (a value of the file, not of a channel) goes to the file's row (focusFile).
        if (rows.some(row => row.key === key)) {
            if (!shownRows.some(row => row.key === key)) choose({ mode: 'all', filters: [], tracksOnly: false });
            focusRow(lineKey(key), true);
        } else focusFile(fileOfKey(key));
    };
    const thumbRowOf = (key: string): ThumbRow | null => { const row = rowOf(key); return row ? { key, filePath: row.filePath, channel: row.ch - 1, name: rowName(key), seconds: headers.info.get(row.filePath)?.durationS } : null; };
    /** The recordings the distribution alone shows as pictures, where each is. */
    let distPictures: ThumbPlace[] = [];
    const writeDistNote = (): void => {
        const ways = [...under.words(), valueRange() || screen.classList.contains('is-dist-strip') ? '' : strings.dsDistDrag];
        const note = query<HTMLElement>('[data-entry-dist-note]'), text = ways.filter(Boolean).join(strings.dsDistNoteJoin);
        if (note.textContent !== text) note.textContent = text;
    };
    // The distribution of a CSV column of numbers is the Figure's (screens/distributionFigure.ts): the figure service
    // bins, counts and reads it, in the distribution's own box. The entry computes no value of its own.
    const distBox = query<HTMLElement>('[data-entry-dist]');
    const distHost = query<HTMLElement>('[data-entry-dist-figure]');
    const distReadout = distBox.querySelector<HTMLElement>('.entry-dist-note > [data-plot-readout]');
    const distEmpty = query<HTMLElement>('[data-entry-dist-empty]');
    /** Nothing to draw: the Figure off, and why in its place (nothing said while folded above the table). */
    const noDistribution = (why: string): false => {
        distFigure?.hide();
        under.row.hide();
        distHost.hidden = true;
        for (const part of ['count', 'legend', 'note']) query<HTMLElement>(`[data-entry-dist-${part}]`).textContent = '';
        distEmpty.textContent = why;
        distEmpty.hidden = screen.classList.contains('is-dist-strip');
        return false;
    };
    /** Just folded above the table: its lanes in view go to the compared row's group, once its picture is drawn. */
    let distToSlot = false;
    const distFigure = deps.figures ? createDistributionFigure({
        document, host: distHost, ...(distReadout ? { readout: distReadout } : {}), answers: deps.figures, words: { ...strings, range: rangePopoverStrings(strings) },
        pickRange: range => pickValueRange(range), pickRow: pickDistributionRow, roleColour: role => roleColorOf(role) ?? unnumberedColour(slots()[Number(role?.slice('compare'.length))]),
        pictures: items => {
            if (!items.length && !distPictures.length) return;
            distPictures = under.places(items);
            placeThumbs();
        },
        goTo: ({ group, value, row, done }) => { const back = tableNow(), stood = under.row.toValue(group, value, row, done); return () => { stood(); back(); }; },
        shownAs: shown => under.shownAs(shown),
        drawn: () => {
            under.row.marks();
            if (!distToSlot || !screen.classList.contains('is-dist-strip')) return;
            distToSlot = false;
            const lane = distFigure?.inspect()?.lanes.find(item => item.bins?.marks.length);
            if (lane) distHost.scrollTop = Math.max(0, lane.frame.top - 10);
        },
    }) : null;
    const under = createDistributionUnder({
        document, window, host: query<HTMLElement>('[data-entry-dist-row]'), plot: distHost, strings, always: deps.distributionDots === true, sound: deps.rowSound,
        asked: () => !screen.hidden && distributionOnly && pictures && !!deps.thumbs, playing: () => deps.playing?.() ?? null, recording: key => thumbRowOf(key),
        nameOf: key => rowName(key), valueOf: item => `${valueLabel(chosen.value)} ${formatValue(item.value)}`, place: key => distFigure?.place(key) ?? null,
        colourOf: key => { const slot = slots().findIndex(own => !!own && subjectOf(own) === fileOfKey(key)); return slot < 0 ? undefined : roleColorOf(slot === 0 ? 'base' : `compare${slot}`) ?? unnumberedColour(slots()[slot]); },
        placed: () => placeThumbs(), changed: scheduleDistribution, noted: () => writeDistNote(),
        range: () => valueRange(), unfilter: query<HTMLElement>('[data-entry-dist-unfilter]'), announce: text => deps.announce(text),
        choose: key => { if (focus.key !== lineKey(key)) focusRecording(key); deps.announce(rowName(key)); },
    });
    /** The column last handed to the figure service, as text, and its version: another text is another version (compared whole, never by a hash of it). */
    let columnText = '', columnVersion = 0;
    /**
     * The CSV column the distribution shows, through the figure service: the column's value per table row, each
     * group's recordings (one row a recording) and the slots' rows. What is drawn and counted of them is the
     * service's. Whether the Figure shows it (not: no figure service here, no CSV column of numbers, or no number at
     * all, which its place then says).
     */
    const paintColumn = (): boolean => {
        const value = chosen.value;
        if (screen.hidden || !withDistribution()) { distFigure?.hide(); under.row.hide(); return false; }
        if (value === 'none') return noDistribution(attached.csv ? strings.dsDistNoNumber : strings.dsDistNoCsv);
        if (!distFigure) return noDistribution(strings.dsDistEmpty);
        const poolRows = distributionRows();
        const values = poolRows.map(row => valueOf(row, value));
        // The column's version: its rows and values as text (a table edited or filtered is another version).
        const text = [value, poolRows.map(row => row.key).join('\n'), values.join(',')].join('\u0000');
        if (text !== columnText) { columnText = text; columnVersion += 1; }
        const { shown, standIn } = distributionGroups(poolRows, row => datasetGroupOf(row, chosen.group), row => valueOf(row, value));
        if (!shown.length) return noDistribution(strings.dsDistEmpty);
        distEmpty.hidden = true;
        const range = valueRange();
        const strip = screen.classList.contains('is-dist-strip');
        // The heading: each lane says its own n (the service's count); many groups are said, as before.
        query<HTMLElement>('[data-entry-dist-count]').textContent = shown.length > 4 ? strings.dsDistGroups.replace('{n}', String(shown.length)) : '';
        const legend = query<HTMLElement>('[data-entry-dist-legend]');
        const legendHtml = distributionLegendHtml(slots(), key => ({ name: rowName(key), colour: unnumberedColour(key) }), strings);
        if (legend.innerHTML !== legendHtml) legend.innerHTML = legendHtml;
        under.ranged(); writeDistNote();
        const labels = groupLabels(shown.map(group => group.name));
        const prefix = chosen.group === 'ch' ? `${strings.dsCh} ` : '';
        // On the right the groups share the height; above the table they stay low, two of them in view (the rest scroll),
        // so the table under it is where it was.
        distHost.hidden = false;
        // (On its own it leaves less room under it: the bar of controls stands right below, and its lanes keep their height.)
        const room = Math.max(0, query<HTMLElement>('[data-entry-dist-area]').clientHeight - distHost.offsetTop - (distributionOnly ? 4 : 16));
        const width = Math.max(240, distHost.clientWidth || distBox.clientWidth || 400);
        const { leaves, lane, pictureLane, height, maxHeight } = distributionSizes(room, distBox.clientWidth || width, shown.length, { strip, alone: distributionOnly, under: under.shown() });
        Object.assign(distHost.style, { height, maxHeight });
        const groupLabel = (name: string): string => (chosen.group === 'none' ? strings.dsDistAll : `${prefix}${labels.get(name) ?? name}` || strings.dsFilterBlank);
        const middle = standIn.get(focus.key ?? '') ?? null;
        distFigure.show({
            column: { key: `column:${value}`, version: `v${columnVersion}`, rows: poolRows.map(row => row.key), values },
            columnName: csvColumnTitle(value.slice(4), strings),
            groups: shown,
            groupLabel,
            roles: slots().flatMap((key, slot) => { const row = key ? standIn.get(key) : undefined; return row ? [{ row, role: slot === 0 ? 'base' : `compare${slot}` }] : []; }),
            rowName, selection: range, axes: `${value}|${chosen.group}`, pictures: distributionOnly && pictures && !!deps.thumbs && !deps.distributionDots, pictureLane, goes: leaves !== null, chosen: middle,
        }, width, lane);
        if (leaves) under.show(leafGroups(shown, groupLabel, key => { const row = rowOf(key); return row ? valueOf(row, value) : null; }), middle, leaves); else under.row.hide();
        return true;
    };
    // The chain is edited where the analysis is decided: the track view's steps (trackStageMode.ts). The table
    // only keeps it over an opening (the folder's session, the webview's own state) and writes its bundle.
    const { steps } = deps;

    /** Every file the host lists, and the recordings among them: a CSV is one once its first rows say so (entryHeaders.ts). */
    let listing: string[] = [], filePaths: string[] = [];
    /** The names with a folder before them, of the files as listed. */
    let titled: { of: readonly string[]; names: ReadonlyMap<string, string> } | null = null;
    /** What the table asked the host for at open: the folder's session and the host's Recipe (only the latest asking is answered). */
    const requests = new HostRequests<undefined>();
    /** Whether the chain cannot run (a step that cannot, and so nothing after it). */
    const broken = (): boolean => { const recipe = steps.current(); return !!recipe && !!brokenStep(recipe, limits()); };
    /** How many times each file's calibration changed while the folder is open (the host says so). */
    const calibrations = createLatestAnswers<number>();
    const calibrationEpoch = (path: string): number => calibrations.get(path) ?? 0;
    /** How many times each file was written on disk while the folder is open (the host's watcher says so). */
    const sources = createLatestAnswers<number>();
    const sourceEpoch = (path: string): number => sources.get(path) ?? 0;
    /** What a file's pictures are asked under beyond the chain: its calibration's and its own changes. */
    const fileEpoch = (path: string): string => `${calibrationEpoch(path)}.${sourceEpoch(path)}`;
    /** The files' headers (channels, length, sample rate), read at open: the entry reads nothing else of a file. */
    // A header that could not be read is read again once its pause is over (the folder's files as they are then).
    const headers = createHeaderProbe(sourceEpoch, undefined, () => probe(listing));
    let rootPath = '';

    // ---- the dataset: the CSV the user picked, and what the user chose to see
    const attached: AttachedCsv = { csv: null, match: null, fromBefore: false };
    /** The CSV the open folder brought with it (the samples' scores): its session keeps that one, not the user's kept CSV. */
    let brought: { name: string; text: string } | undefined;
    const chosen: EntryChoices = defaultChoices();
    const rowNotes = createRowNotes();
    const { memo, excluded } = rowNotes;
    const tracks: {
        /** The files a click on the head would show, waiting for the count to be confirmed (more than LARGE_BASE). */
        pending: string[] | null;
        /** The listed files the head last tried to show all of: a second click while they are not all on takes them off. */
        tried: string | null;
        /** The file whose row and lane are lit under the mouse. */
        linked: string | null;
    } = { pending: null, tried: null, linked: null };
    let rows: DatasetRow[] = [];
    let shownRows: DatasetRow[] = [];
    const popovers: {
        /** The slot menu and the memo open (the column filter is filterPop's). */
        slotMenu: string | null;
        memoKey: string | null;
        /** 「レシピをまとめて書き出す」 open: for the filtered rows or all. */
        batch: 'filtered' | 'all' | null;
    } = { slotMenu: null, memoKey: null, batch: null };

    let requestCount = 0;
    const { comparison } = deps;
    const { slots } = comparison;
    /** The colour of a compared recording without a number: its track's own. */
    const unnumberedColour = (key: string | null | undefined): string | undefined => (key ? deps.recordingColor?.(fileOfKey(key)) : undefined);
    /** The focused row; until the user picks one (`picked`), the focus follows the top of the table. */
    const focus: { key: LineKey | null; picked: boolean; inSet?: string } = { key: null, picked: false };
    /** The folder's session, kept by the host: saved a moment after each change once the stored one is back. */
    const session = createSessionSaver(window, SESSION_SAVE_MS, () => tableSession.now(),
        (stored, csvToSave) => deps.post({ type: 'entry-save-session', rootPath, session: stored, ...(csvToSave !== undefined ? { csv: csvToSave } : {}) }));
    /** The table's condition columns: the CSV's attributes, then the subfolder levels (as the grouping offers them). */
    const conditionColumns = (): string[] => [
        ...(attached.csv?.attributes ?? []),
        ...Array.from({ length: rows.reduce((most, row) => Math.max(most, row.folders.length), 0) }, (_, index) => strings.entryFolderLevel.replace('{n}', String(index + 1))),
    ];
    /** Whether a recording's header was read: an unreadable one is no row of the table. */
    const readable = (path: string): boolean => !headers.errors.has(path);
    /** How many times a folder was opened: what was compared in one is not put back in another. */
    let opening = 0;
    /** The rows are made again only when the files, their headers or the CSV change, not on every redraw. */
    let rowsDirty = true;
    const slotFiles = (): (string | null)[] => filesOfSlots(slots());
    let byKey = new Map<string, DatasetRow>();
    const rowOf = (key: string | null): DatasetRow | undefined => (key ? byKey.get(key) ?? entryLines.row(key) : undefined);
    const pools = createEntryPools({
        rows: () => rows, filters: () => chosen.filters, value: () => chosen.value, excluded, listsConditions: () => entryLines.grouping() !== null,
        unread: () => filePaths.filter(path => !readable(path)), rootPath: () => rootPath, attributes: () => attached.match?.attributes ?? new Map(), channels: headers.channels,
    });
    const { distributionPool } = pools;
    /** What the table lists: its recordings, or the conditions they make (entryLines.ts). */
    const entrySets = createEntrySets({ rowOf: key => byKey.get(key), unread: () => pools.unreadRows(), excluded, rows: () => rows });
    const entryLines = createEntryLines({
        sets: entrySets, baseCondition: () => picking.baseCondition(), chosen: () => chosen, all: () => rows, unread: () => pools.unreadRows(), filtered: () => pools.filteredPool(), pool: () => pools.conditionPool(), shown: () => shownRows, slots, blank: strings.dsFilterBlank,
    });
    /** What ↑ and ↓ go through: the table's lines, or the recordings the tiles are of. */
    const listedRows = (): readonly DatasetRow[] => (deps.tileColumns?.() != null ? null : entryLines.lines()) ?? shownRows;
    /** Headers as they arrive: a big table takes longer to draw, so it waits longer. */
    const resultsRedraw = createThrottle(window, () => window.performance.now(), REDRAW_MS, () => rebuild());
    /**
     * The table drawn again (the bar, the head, the rows, the slots) and the comparison told its data changed:
     * once per click, key or change however many things it changes.
     */
    const redraw = createRedraw([['paint', () => paint()], ['compare', () => deps.compareChanged?.()]] as const);
    const render = (): void => redraw.request('paint');
    /** A change from the track view (a lane shown, taken off) redraws the table only while it is on screen. */
    const renderIfOpen = (): void => { if (!screen.hidden) render(); };
    /** The comparison follows the table's data only while the table is in the side panel beside it. */
    const tellCompare = (): void => { if (!maximized) redraw.request('compare'); };
    /** What the user chose to see changed: the rows are listed again (from the top for a new order or filter). */
    function choose(patch: Partial<EntryChoices>, toTop = false): void {
        Object.assign(chosen, patch);
        if (toTop) tableWrap.scrollTop = 0;
        rebuild();
    }
    /**
     * The table as it is now (its choices, the focused row, where it is scrolled) and how to put it back: what a click
     * on a plot changed is taken back by a double click's second press, so a double click resets the zoom only (R13).
     */
    function tableNow(): () => void {
        const before = { chosen: { ...chosen, filters: [...chosen.filters], sort: { ...chosen.sort } }, focus: { ...focus }, scrollTop: tableWrap.scrollTop, compare: picking.asNow() };
        return () => {
            Object.assign(focus, before.focus);
            before.compare();
            // The choices are built again only when the click changed them (a bin's range chip): a row gone to is the focus alone.
            if (JSON.stringify(before.chosen) !== JSON.stringify(chosen)) choose(before.chosen); else render();
            tableWrap.scrollTop = before.scrollTop;
        };
    }
    /** The row a tile (every row of its recording) is compared by: the one compared now, else the first in a slot, else the tile's own. */
    const tileLine = (key: LineKey): LineKey => [slots()[comparison.compared()], ...slots().slice(1), slots()[0]].find(own => own && subjectOf(own) === subjectOf(key)) ?? key;
    /** The row the keys and the bar act on, only while it is listed: one a filter hides plays nothing and takes no role. */
    const listedFocus = (): LineKey | null => (focus.key && listedRows().some(row => row.key === focus.key) ? focus.key : null);
    /** The same, or with the recordings leafed through under the distribution the one in the middle. */
    const atHand = (): LineKey | null => { const key = under.at(); return key === null ? listedFocus() : lineKey(key); };
    /** A row the user picked takes the focus; `inSet`: as it is listed under that set, not its own line. */
    function focusOn(key: LineKey | null, inSet?: string): void {
        Object.assign(focus, { key, picked: true, inSet });
        render();
    }
    /** Pressed: chosen also where it was the one picked already. */
    const pressed = (key: LineKey, inSet?: string): void => { focusOn(key, inSet); if (!isCondition(key)) deps.chose?.(fileOfKey(key)); };
    /** What is compared, as it is chosen here (entryCompared.ts). */
    const picking = createEntryCompared({
        comparison, saveSlots: next => deps.saveSlots(next), shownFiles: () => shownFiles(),
        setShown: (paths, shown) => { if (paths.length > 1 && deps.setShownMany) deps.setShownMany(paths, shown); else for (const path of paths) deps.setShown?.(path, shown); },
        stand: deps.tracksStand, puttingBack: deps.puttingBack, look: deps.look,
        rowOf: key => (chosen.mode === 'all' ? rowOf(key) ?? null : null), listed: () => entryLines.grouping(),
        // (「比較中のみ」 lists the recordings of the conditions compared: a condition is no track, whose change would say so.)
        changed: () => { if (chosen.tracksOnly) rebuild(); else { render(); tellCompare(); } },
    });
    const setSlots = picking.set, besideTracks = (): boolean => !maximized && chosen.mode === 'all' && !!deps.inTracks?.(), rest = createRest(key => { if (besideTracks() && picking.restOn(key)) deps.revealTrack?.(subjectOf(key)); });
    /**
     * Slots that came back at open (the webview's kept state, the folder's stored session) show their files as tracks,
     * as a slot set by hand does: the comparison then has its recordings, and a slot pressed again takes off a track
     * that is there (#883). restoredSlots keeps them to what may be read unasked.
     */
    function showSlotted(): void {
        const files = notShown(Array.from(new Set(slotFiles().filter((path): path is string => !!path && listing.includes(path)))));
        if (files.length) deps.setShownMany?.(files, true);
    }
    /** The values the table can show: the CSV's columns of numbers (the entry computes none). */
    function valueOptions(): Array<{ id: ValueId; label: string }> {
        const csv = attached.csv;
        return (csv?.attributes ?? []).filter(column => csv?.numeric[column]).map(column => ({ id: `csv:${column}` as ValueId, label: column }));
    }
    /** A row's file information: what the header says, and whether the host has a calibration for the row's channel (any channel, while the header has not said how many there are), in the screen's word. */
    const infoOf = (filePath: string, channel?: number): FileInfo => {
        const { calibrated: channels, ...info } = headers.info.get(filePath) ?? {};
        const calibrated = channels && (channel === undefined ? channels.length > 0 : channels.some(item => item.channelIndex === channel));
        return { ...info, ...(calibrated !== undefined ? { calibrated, calibration: calibrated ? strings.entryCalibrated : strings.entryUncalibrated } : {}) };
    };
    function groupOptions(): Array<{ id: GroupId; label: string }> {
        const folders = rows.reduce((most, row) => Math.max(most, row.folders.length), folderLevels(listing.filter(headers.isUnread), rootPath));
        return [
            ...(attached.csv?.attributes ?? []).map(column => ({ id: `csv:${column}` as GroupId, label: column })),
            ...Array.from({ length: folders }, (_, index) => ({ id: `folder:${index + 1}` as GroupId, label: strings.entryFolderLevel.replace('{n}', String(index + 1)) })),
            ...(rows.some(row => row.name.includes('_')) ? [{ id: 'prefix' as const, label: strings.dsGroupPrefix }] : []),
            { id: 'ch', label: strings.dsCh },
            { id: 'none', label: strings.dsGroupNone },
        ];
    }
    const valueLabel = (id: ValueId): string => (id === 'none' ? strings.dsValueNone : id.slice(4));
    const groupLabel = (id: GroupId): string => groupOptions().find(option => option.id === id)?.label ?? id;
    const columnLabel = (column: ColumnId): string => (column === 'name' ? strings.entryColFile : column === 'ch' ? strings.dsCh
        : column === 'none' ? strings.dsGroupNone : isInfo(column) ? (infoColumns(strings).find(item => item.id === column)?.label ?? column)
            : column.startsWith('csv:') ? column.slice(4) : groupLabel(column));
    /** A column of numbers (a range filter, numeric order): a CSV column of numbers, a file's length or sample rate. */
    const numericColumn = (column: ColumnId): boolean => (column.startsWith('csv:') ? !!attached.csv?.numeric[column.slice(4)] : column === 'duration' || column === 'fs');
    const formatColumn = (_column: ColumnId, number: number): string => formatValue(number);
    function datasetView(): DatasetScreenView {
        return {
            rows: shownRows, ...(entryLines.lines() ? { lines: entryLines.lines() ?? [], byCondition: entryLines.byCondition(), conditions: entryLines.grouping() !== null } : {}), group: chosen.group, value: chosen.value, filters: chosen.filters, sort: chosen.sort, slots: [picking.baseCondition() ?? slots()[0], ...slots().slice(1)], current: slots()[comparison.compared()] ?? null, colour: path => deps.recordingColor?.(path), focused: focus.key, focusedInSet: focus.inSet, playing: deps.playing?.() ?? null, memo, mode: chosen.mode, shown: shownFiles(), findingsOf: deps.findingsOf, tracksAllOff: tracks.tried !== null && tracks.tried === listedFiles().join('\n'),
            unmatched: attached.match?.unmatched ?? [], filtered: new Set(chosen.filters.map(filter => filter.column)), pictures: picturesOn(),
            columns: {
                name: { id: 'name', label: strings.entryColFile, numeric: false },
                ch: { id: 'ch', label: strings.dsCh, numeric: true },
                info: infoColumns(strings),
                ...(chosen.group === 'none' ? {} : { group: { id: chosen.group, label: groupLabel(chosen.group), numeric: false } }),
                ...(chosen.value === 'none' ? {} : { value: { id: chosen.value, label: valueLabel(chosen.value), numeric: true } }),
            },
        };
    }
    const leftOut = (): NotListed => notListed(listing, headers, attached);
    /** The row a key taken before is now that its file's channels are known; null: it has none. */
    const settled = (key: LineKey): LineKey | null => (headers.isTable(subjectOf(key)) ? null : settledKey(key, byKey, headers.channels));
    /**
     * A row taken (slotted, left out, noted, focused) before its file's channels were known follows it to its ch 1
     * once they are. A channel the file no longer has (rewritten with fewer) leaves its slot and is no longer left
     * out: ch 1 is never compared in its place. Its memo stays stored, shown again if the channel comes back.
     */
    function followChannels(): void {
        const settledText = (key: string): string | null => settled(lineKey(key));
        comparison.quietly(() => comparison.setSlots(slots().map(key => (key ? settled(key) : key))));
        rowNotes.settle(settledText); entrySets.settle(settledText);
        if (focus.key) focus.key = settled(focus.key) ?? focus.key;
    }
    /** The recordings of the listing, as its CSVs are read. */
    function listRecordings(): void {
        const recordings = listing.filter(headers.isRecording);
        if (recordings.length === filePaths.length && recordings.every((path, at) => path === filePaths[at])) return;
        filePaths = recordings;
        attached.match = attached.csv && matchCsv(attached.csv, filePaths, rootPath);
        deps.csvsRead?.(headers.isRecording);
    }
    function rebuild(): void {
        pools.reset();
        entryLines.reset();
        if (rowsDirty) {
            rowsDirty = false;
            listRecordings();
            rows = datasetRows(filePaths, rootPath, attached.match?.attributes ?? new Map(), headers.channels, infoOf)
                .filter(row => readable(row.filePath));
            byKey = new Map(rows.map(row => [row.key, row]));
            followChannels();
        }
        // A value or grouping the data no longer has (another CSV, no subfolders) gives way to the first it has; a
        // filter or an order on a column the table no longer has (a session of an earlier version) is dropped.
        const values = valueOptions();
        if (!values.some(option => option.id === chosen.value)) chosen.value = values[0]?.id ?? 'none';
        const known = (column: string): boolean => column === 'name' || column === 'ch' || column === 'none' || isInfo(column) || column === 'prefix' || column.startsWith('folder:') || (column.startsWith('csv:') && !!attached.csv?.columns.includes(column.slice(4)));
        if (!chosen.filters.every(filter => known(filter.column))) chosen.filters = chosen.filters.filter(filter => known(filter.column));
        if (!['name', 'ch', 'group', 'value'].includes(chosen.sort.column) && !isInfo(chosen.sort.column)) chosen.sort = { column: 'name', descending: false };
        const groups = groupOptions();
        if (!groups.some(option => option.id === chosen.group)) chosen.group = groups.find(option => option.id.startsWith('csv:') && !attached.csv?.numeric[option.id.slice(4)])?.id ?? 'none';
        if (chosen.mode === 'unmatched' && !notListedCount(leftOut())) chosen.mode = 'all';
        comparison.quietly(() => dropGone(groups.map(option => option.id)));
        const onTracks = chosen.tracksOnly ? comparedFiles() : null;
        shownRows = chosen.mode === 'excluded' ? visibleRows({ rows: rows.filter(row => excluded.has(row.key)), group: chosen.group, value: chosen.value, filters: [], sort: chosen.sort, excluded: new Set() })
            : visibleRows({ rows, group: chosen.group, value: chosen.value, filters: chosen.filters, sort: chosen.sort, excluded }).filter(row => !onTracks || onTracks.has(row.filePath));
        entryLines.reset();
        if (!focus.picked || !focus.key || (isCondition(focus.key) ? !listedFocus() : !byKey.has(focus.key))) focus.key = listedRows()[0]?.key ?? null;
        // An open question about showing the listed files counts the rows listed now.
        if (tracks.pending) { const adding = chosen.mode === 'all' ? notShown(listedFiles()) : []; tracks.pending = adding.length ? adding : null; }
        render();
        tellCompare();
        // Only for a screen that follows the narrowing (the trend view, where the host keeps a summary).
        if (deps.narrowedChanged) {
            const now = JSON.stringify(narrowed());
            if (now !== narrowedTold) { narrowedTold = now; deps.narrowedChanged(); }
        }
    }
    /** The files 「比較中のみ」 leaves: those on a track, and those of a condition compared or the base. */
    function comparedFiles(): Set<string> {
        const files = shownFiles();
        for (const key of [picking.baseCondition(), ...slots()]) if (key && isCondition(key)) for (const row of entryLines.members(key)) files.add(row.filePath);
        return files;
    }
    /** Conditions the folder no longer makes (its CSV taken off, another folder) are compared no more, nor the base. */
    function dropGone(groups: readonly GroupId[]): void {
        if (!rows.length) return;
        if (slots().some(key => key && entryLines.gone(key, groups))) setSlots(slots().map(key => (key && entryLines.gone(key, groups) ? null : key)));
        // (Also one a recording stands over as the base: that recording gone, it is not to come back.)
        const base = picking.groupBase();
        if (base && entryLines.gone(base, groups)) comparison.setBaseGroup(null);
    }
    let narrowedTold = 'null';
    function narrowed(): Array<{ file: string; channels?: number[] }> | null {
        if (!chosen.filters.length && !excluded.size && !chosen.tracksOnly) return null;
        // As the table's own list (rebuild), in no order: the filters, the exclusions and 「比較中のみ」.
        const onTracks = chosen.tracksOnly ? comparedFiles() : null, left = pools.filteredPool().filter(row => !onTracks || onTracks.has(row.filePath));
        if (left.length === rows.length) return null;
        // A row is a channel of its file where the file's channels are known; else the one row is the whole file.
        const files = new Map<string, { all: number; channels: number[] }>();
        for (const row of left) {
            const of = files.get(row.filePath) ?? { all: row.channels ?? 1, channels: [] };
            of.channels.push(row.ch - 1);
            files.set(row.filePath, of);
        }
        return [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([file, of]) => (of.channels.length >= of.all ? { file } : { file, channels: of.channels.sort((a, b) => a - b) }));
    }
    /** Redraws the bar, the head and the rows; popovers that are open stay as they are (what is typed in them is kept). */
    function paint(): void {
        const view = datasetView();
        const values = valueOptions();
        if (!values.some(option => option.id === chosen.value)) chosen.value = values[0]?.id ?? 'none';
        const valueHtml = valueOptionsHtml(values, chosen.value, text);
        if (valueSelect.innerHTML !== valueHtml) valueSelect.innerHTML = valueHtml;
        valueSelect.value = chosen.value;
        const groupHtml = groupOptionsHtml(groupOptions(), chosen.group);
        if (groupSelect.innerHTML !== groupHtml) groupSelect.innerHTML = groupHtml;
        groupSelect.value = chosen.group;
        const sortHtml = sortOptionsHtml([view.columns.name, view.columns.ch, ...view.columns.info, ...(view.columns.group ? [{ ...view.columns.group, id: 'group' as const }] : []), ...(view.columns.value ? [{ ...view.columns.value, id: 'value' as const }] : [])]
            .map(column => ({ id: column.id as DatasetScreenView['sort']['column'], label: column.label })), view.sort);
        if (written.get(sortSelect) !== sortHtml) { sortSelect.innerHTML = sortHtml; written.set(sortSelect, sortHtml); }
        sortSelect.value = `${view.sort.column}:${view.sort.descending ? 'down' : 'up'}`;
        // How many recordings are listed, of how many the folder has where the list is narrowed.
        const listed = new Set(shownRows.map(row => row.filePath)).size, folder = new Set(rows.map(row => row.filePath)).size;
        const countText = (listed < folder ? strings.condCountOf : strings.condCount).replace('{n}', uiNumber(listed, strings.uiLocale)).replace('{total}', uiNumber(folder, strings.uiLocale));
        if (countBox.textContent !== countText) countBox.textContent = countText;
        // Recordings are listed, and the conditions leave none of them: said in every arrangement of the table, with the way back.
        query<HTMLElement>('[data-entry-none]').hidden = !folder || listed > 0 || chosen.mode === 'unmatched' || !session.loaded;
        // The pictures have room only while the table has the window.
        picturesPick.hidden = !maximized || !picturesOffered();
        picturesInput.checked = pictures;
        syncDistribution();
        // Asked for but with no room: the choice stays, greyed, and says why.
        picturesInput.disabled = pictures && !picturesFit && !distributionOnly;
        const picturesHint = picturesInput.disabled ? strings.hintCondPicturesNoRoom : distributionOnly ? (deps.distributionDots ? strings.hintCondPicturesRow : strings.hintCondPicturesDist) : strings.hintCondPictures;
        if (picturesPick.dataset.hint !== picturesHint) setHint(picturesPick, picturesHint);
        const chips = filterChipsHtml(chosen.filters, columnLabel, formatColumn, text, chosen.mode === 'all' ? { count: new Set(rows.filter(row => view.shown?.has(row.filePath)).map(row => row.filePath)).size + slots().filter(key => key && isCondition(key)).length, only: chosen.tracksOnly } : undefined);
        if (chipsBox.innerHTML !== chips) chipsBox.innerHTML = chips;
        writeHtml(confirmBox, chosen.mode === 'all' ? tracksConfirmHtml(tracks.pending?.length, text) : '');
        renderProbing();
        writeNotListedButton(query('[data-action="entry-view-unmatched"]'), leftOut(), !!attached.csv, chosen.mode === 'unmatched', strings);
        const excludedButton = query<HTMLButtonElement>('[data-action="entry-view-excluded"]');
        // Shown only when something is taken out (or its list is open, to come back from it).
        excludedButton.hidden = excluded.size === 0 && chosen.mode !== 'excluded';
        excludedButton.textContent = strings.dsExcluded.replace('{n}', String(excluded.size));
        excludedButton.setAttribute('aria-pressed', String(chosen.mode === 'excluded'));
        // Brought back another way, or another folder opened: nothing left to undo.
        takenOut.sync();
        // Calibrate all acts on the recordings of the table itself: not on the excluded or unmatched lists.
        query<HTMLButtonElement>('[data-action="entry-calibrate-all"]').disabled = chosen.mode !== 'all';
        const source = document.querySelector('[data-entry-source]');
        if (source) source.textContent = attached.csv && attached.match ? strings.dsCsvSource.replace('{name}', attached.csv.name).replace('{matched}', String(attached.match.attributes.size)).replace('{total}', String(filePaths.length)) : strings.dsPickCsv;
        writeHtml(cols, datasetColsHtml(view));
        // The head is drawn again only when it changed; then a focus on its ＋/× stays there.
        const headFocused = !!document.activeElement?.closest?.('[data-action="entry-tracks-all"]') && head.contains(document.activeElement);
        const sortFocused = head.contains(document.activeElement) ? document.activeElement?.closest?.('[data-action="entry-fsort"]')?.getAttribute('data-sort') : undefined;
        screen.classList.toggle('is-one-channel', rows.every(row => (row.channels ?? 1) === 1));
        if (writeHtml(head, datasetHeadHtml(view, text))) {
            if (headFocused) focusHeadMark();
            else if (sortFocused) head.querySelector<HTMLElement>(`[data-action="entry-fsort"][data-sort="${CSS.escape(sortFocused)}"]`)?.focus();
        }
        renderRows(view);
        fitPictures();
        markOpenable(); baseField.paint();
        screen.dataset.mode = chosen.mode;
        scheduleDistribution();
        session.schedule();
        conditions.layout();
        deps.painted?.();
    }
    /** A row as a tile wherever the table shows it, or not at all (left out by a filter). */
    function tileOf(row: DatasetRow, slot = -1): EntryTile {
        // The recording's length as its header says it: the tiles' common time range runs to the longest.
        const seconds = headers.info.get(row.filePath)?.durationS;
        return { key: row.key, filePath: row.filePath, channel: row.ch - 1, line: null, name: rowName(row.key), value: '', slot, memo: memo.get(row.key) ?? '', group: '', ...(seconds !== undefined ? { seconds } : {}) };
    }
    /** The table's rows for the tile view: a recording once, in the table's order (the excluded list is the table's too). */
    function tileRows(): { tiles: EntryTile[]; picked: string | null; grouping: string | null; slots: Array<EntryTile | null> } {
        const seen = new Set<string>();
        const grouping = chosen.group === 'none' ? null : groupLabel(chosen.group);
        const named = (chosen.mode === 'unmatched' ? [] : shownRows).flatMap((row, line) => {
            if (seen.has(row.filePath)) return [];
            seen.add(row.filePath);
            const number = valueOf(row, chosen.value);
            const group = grouping === null ? '' : datasetGroupOf(row, chosen.group);
            return [{ ...tileOf(row, slots().indexOf(tileLine(row.key))), line, value: number === null ? '' : formatValue(number), group }];
        });
        // Rows of their own for each group: group after group (in the distribution's order of groups), the table's
        // order kept inside a group. The groups' names are shown as the distribution shows them.
        const tiles = grouping !== null && deps.tileGrouped?.() ? tilesByGroup(named) : named;
        if (grouping !== null) {
            const labels = groupLabels([...new Set(tiles.map(tile => tile.group))]);
            const prefix = chosen.group === 'ch' ? `${strings.dsCh} ` : '';
            for (const tile of tiles) tile.group = tile.group ? `${prefix}${labels.get(tile.group) ?? tile.group}` : '';
        }
        // The picked row's recording, as the tile that stands for it.
        const pickedFile = focus.key ? byKey.get(focus.key)?.filePath : undefined;
        // The slots' rows, shown among the tiles or not (each can be played by its own button above the tiles).
        const slotted = slots().map((key, slot) => { const row = key ? byKey.get(key) : undefined; return row ? tileOf(row, slot) : null; });
        return { tiles, picked: tiles.find(tile => tile.filePath === pickedFile)?.key ?? null, grouping, slots: slotted };
    }
    /** Markup last written to an element by writeHtml, which writes it again only when it changes. */
    const written = new WeakMap<Element, string>();
    function writeHtml(element: Element, html: string): boolean {
        if (written.get(element) === html) return false;
        element.innerHTML = html;
        written.set(element, html);
        return true;
    }
    /** The view the rows on screen were drawn from: scrolling and resizing draw more of it instead of building it again. */
    let rowsView: DatasetScreenView | null = null;
    /** The ＋ lit to show where a recording goes, and when (performance.now()); FLASH_MS is the .is-flash animation's length. */
    let flash: { key: string; at: number } | null = null;
    const FLASH_MS = 900;
    /** Whether each row has a small picture at its left: asked for, and only while the table has the window (its column has no room beside the tracks). */
    let pictures = true;
    /**
     * Whether the distribution stands with the table or the tiles too, as chosen; null while it was not chosen: it is
     * then beside a table that has room for both. The recordings come first: beside the tracks and in a narrow window
     * the list has the room, and the distribution has an arrangement of its own.
     */
    let distBeside: boolean | null = null;
    const distributionWith = (view: 'table' | 'tiles'): boolean => distBeside ?? (view === 'table' && document.documentElement.clientWidth >= DIST_BESIDE_FROM_PX);
    const withDistribution = (): boolean => distributionOnly || (maximized ? distributionWith(screen.classList.contains('is-tiles') ? 'tiles' : 'table') : distBeside === true);
    function syncDistribution(): void {
        const shown = withDistribution();
        besideInput.checked = shown;
        if (screen.classList.contains('is-dist-beside') === shown) return;
        screen.classList.toggle('is-dist-beside', shown);
        if (shown) scheduleDistribution();
        else distFigure?.hide();
    }
    /** Whether the arrangement on screen can show the pictures at all. */
    const picturesOffered = (): boolean => !!deps.thumbs;
    /** Whether the table is wide enough for them: the file's name keeps THUMB_NAME_LEAST_PX beside the pictures' column. */
    let picturesFit = true;
    const picturesOn = (): boolean => pictures && picturesFit && maximized && !!deps.thumbs && chosen.mode !== 'unmatched';
    /** The table's width, and its columns, at which the pictures were last found to have no room. */
    let noRoomAt = '';
    /**
     * Measures whether the pictures have room, from the width the name's column and the pictures' column have together;
     * a table not laid out yet (no width) is taken as wide enough. In a narrow table the two columns do not measure
     * the same with the pictures and without them, so "no room" stands for the width and the columns it was found at:
     * the table is measured anew only at another width or with other columns, and never goes back and forth between the two at one.
     */
    function fitPictures(): void {
        const name = head.querySelector<HTMLElement>('th[data-column="name"]');
        const width = (name?.offsetWidth ?? 0) + (head.querySelector<HTMLElement>('[data-entry-thumb-head]')?.offsetWidth ?? 0);
        const fit = width === 0 || width >= THUMB_NAME_LEAST_PX + THUMB_COLUMN_PX;
        if (fit === picturesFit) return;
        const wide = [tableWrap.clientWidth, ...[...head.querySelectorAll<HTMLElement>('th[data-column]:not([data-entry-thumb-head])')].map(cell => cell.dataset.column)].join(' ');
        if (fit && wide === noRoomAt) return;
        if (!fit) noRoomAt = wide;
        picturesFit = fit;
        render();
    }
    /** The elements the rows' pictures are drawn in, by line of the table: laid over the pictures' column, so a row drawn again keeps its picture. */
    const thumbHosts = new Map<string, HTMLElement>();
    let thumbsRest: number | undefined;
    /**
     * Lays an element over each row in view for its picture and hands them to the tile panel; once the table has
     * rested (no scroll, no new rows for THUMB_REST_MS) the pictures not kept are asked for: the rows in view only.
     */
    function placeThumbs(rest = false): void {
        if (thumbsRest !== undefined) { window.clearTimeout(thumbsRest); thumbsRest = undefined; }
        const headCell = picturesOn() && !screen.hidden && !screen.classList.contains('is-tiles') && !screen.classList.contains('is-trend') && !distributionOnly
            ? head.querySelector<HTMLElement>('[data-entry-thumb-head]') : null;
        const lines = headCell && rowsView ? tableLines(rowsView) : [];
        const headHeight = head.offsetHeight;
        const { first, last } = rowsInView(tableWrap.scrollTop, tableWrap.clientHeight, headHeight, ROW_HEIGHT, lines.length);
        thumbsLayer.hidden = !headCell;
        const items: ThumbPlace[] = [];
        const keep = new Set<string>();
        for (let index = first; index < last; index++) {
            const row = lines[index];
            // (A condition's own line is no recording: no picture is its.)
            if (row.condition) continue;
            // A recording under a set the user made has a line there and one of its own: a place on each.
            const line = row.inSet === undefined ? row.key : `${row.inSet}\u0000${row.key}`;
            keep.add(line);
            let host = thumbHosts.get(line);
            if (!host) {
                host = document.createElement('div');
                host.className = 'entry-thumb';
                host.dataset.key = row.key;
                host.dataset.filePath = row.filePath;
                thumbHosts.set(line, host);
                thumbsLayer.append(host);
            }
            const top = `${headHeight + index * ROW_HEIGHT + Math.floor((ROW_HEIGHT - THUMB.height) / 2)}px`, left = `${headCell?.offsetLeft ?? 0}px`;
            if (host.style.top !== top) host.style.top = top;
            if (host.style.left !== left) host.style.left = left;
            items.push({ row: { key: row.key, filePath: row.filePath, channel: row.ch - 1, name: rowName(row.key), seconds: headers.info.get(row.filePath)?.durationS }, line, host });
        }
        for (const [key, host] of [...thumbHosts]) if (!keep.has(key)) { host.remove(); thumbHosts.delete(key); }
        // The distribution on its own: its pictures are what was gone to, so all it shows are asked for (as the tiles are);
        // of the row under it, which passes by many, as few unasked as of the table.
        if (distributionOnly && !screen.hidden) items.push(...(under.shown() ? under.pictures() : distPictures));
        // Whether the person turned the pictures off is in the folder's session: nothing is asked for before it is back.
        deps.thumbs?.(items, rest && session.loaded, distributionOnly && !under.shown() ? items.length : undefined);
        if (!rest && items.length) thumbsRest = window.setTimeout(() => { thumbsRest = undefined; placeThumbs(true); }, THUMB_REST_MS);
    }
    /** Only the rows on screen are drawn (rowWindow): the rest are spacers. */
    function renderRows(view = rowsView ?? datasetView()): void {
        rowsView = view;
        if (chosen.mode === 'unmatched') { writeKeptRows(body, notListedRowsHtml(leftOut(), text)); placeThumbs(); return; }
        const { first, last } = rowWindow(tableWrap.scrollTop, tableWrap.clientHeight, tableLines(view).length, ROW_HEIGHT);
        // The rows are drawn again: a focus on a row's ＋/× stays on a mark, so a second Space toggles it back
        // instead of falling to the body (and, docked, to the lanes' playback). It follows the focused row, so after
        // ↑/↓ the next Space or Enter takes the row that is lit, not the one the keys left.
        const focusedMark = document.activeElement?.closest?.('[data-action="entry-row-track"]');
        const markKey = focusedMark && body.contains(focusedMark) ? focusedMark.getAttribute('data-key') : null;
        // The rows still drawn keep their cells: a header that arrives changes its cells' text only (#781).
        writeKeptRows(body, datasetRowsHtml(view, first, last, ROW_HEIGHT, text));
        if (markKey !== null) body.querySelector<HTMLElement>(`[data-action="entry-row-track"][data-key="${CSS.escape(focus.key ?? markKey)}"]`)?.focus({ preventScroll: true });
        // A cell still lighting up (openSlotted) goes on with its light where it was: the rows are drawn again on
        // any change of size (a footer line, a header landing), which would put it out at once.
        if (flash) {
            const elapsed = performance.now() - flash.at;
            const button = elapsed < FLASH_MS ? body.querySelector<HTMLElement>(`tr[data-key="${CSS.escape(flash.key)}"] .role-cell.slot-1`) : null;
            if (elapsed >= FLASH_MS) flash = null;
            else if (button) { button.style.animationDelay = `${-Math.round(elapsed)}ms`; button.classList.add('is-flash'); }
        }
        // Redrawn rows keep the light of the lane under the mouse.
        if (tracks.linked && document.querySelector(`.track-row[data-file-path="${CSS.escape(tracks.linked)}"]`)) {
            body.querySelectorAll(`tr.entry-row[data-file-path="${CSS.escape(tracks.linked)}"]`).forEach(row => row.classList.add('is-linked'));
        }
        placeThumbs();
    }
    /** A file's name as every screen writes it, listed here or not. */
    function fileTitle(path: string): string {
        if (titled?.of !== filePaths) titled = { of: filePaths, names: recordingTitles(filePaths) };
        return titled.names.get(path) ?? baseName(path);
    }
    function rowName(key: string): string {
        const row = rowOf(key);
        if (row?.condition) return rowTitle(row) + entryLines.channel(key);
        return row ? ((row.channels ?? 1) > 1 ? `${rowTitle(row)} ch${row.ch}` : rowTitle(row)) : fileTitle(fileOfKey(key));
    }
    /** The rows a recipe bundle is for: those the table shows through its filters, or every row not excluded. */
    function batchRows(choice: 'filtered' | 'all'): DatasetRow[] {
        return choice === 'filtered' ? visibleRows({ rows, group: chosen.group, value: chosen.value, filters: chosen.filters, sort: chosen.sort, excluded }) : rows.filter(row => !excluded.has(row.key));
    }
    function openBatch(): void {
        shutAll();
        popovers.batch = chosen.filters.length ? 'filtered' : 'all';
        renderPopovers();
    }
    /** The bundle: the Recipe as it runs (per channel when the rows are channels), targets.csv, run_recipe.py, README. */
    function exportBatch(): void {
        const choice = (screen.querySelector<HTMLInputElement>('[data-entry-batch-scope]:checked')?.value as 'filtered' | 'all' | undefined) ?? popovers.batch ?? 'all';
        const recipe = runRecipe() ?? steps.standard();
        if (!recipe || broken()) { deps.announce(strings.entryChainBroken); return; }
        if (endsInEvents(recipe, limits())) { deps.announce(strings.entryBatchEvents); return; }
        // A step measured against the base slot needs that one recording beside each: not a bundle of single files.
        if (activeSlotReferenced(steps.edited()).length) { deps.announce(strings.entryBatchNoBase); return; }
        const targets = batchRows(choice);
        const idColumn = attached.csv && attached.csv.idColumn && attached.csv.idColumn !== attached.csv.audioColumn ? attached.csv.idColumn : undefined;
        // The Web host lists a picked folder as /sources/<name>: the README then asks for the folder instead.
        const runRoot = rootPath.startsWith('/sources/') ? '' : rootPath;
        const { folder, files } = batchBundle({ recipe, recipeName: deps.recipeName(steps.edited() ?? steps.standard()), rows: targets, allRows: rows, rootPath, runRoot, idColumn, now: new Date(), calibrations: path => headers.info.get(path)?.calibrated });
        closePopovers();
        deps.saveFolder?.(folder, files, saved => strings.dsBatchSaved.replace('{n}', String(batchCount(targets).recordings)).replace('{folder}', () => saved));
    }
    const slotsFrom = slotsOfFolder();
    /** The stored session, as it came back at open: anything that no longer fits these files is left out. */
    function applySession(stored: Record<string, unknown> | undefined, storedCsv: { name: string; text: string } | undefined): void {
        try { if (storedCsv) applyCsv(readDatasetCsv(new TextEncoder().encode(storedCsv.text), storedCsv.name), undefined, stored?.csvFromBefore === true); } catch { /* A CSV that no longer reads is dropped. */ }
        tableSession.apply(stored);
    }
    /** The comparisons kept under a name (entryKept.ts). */
    const kept = createEntryKept({
        comparison, sets: entrySets, excluded, rows: () => rows, through: filters => pools.through(filters), isListed: filePath => listing.includes(filePath),
        settled: key => settled(lineKey(key)), groups: () => groupOptions().map(option => option.id),
        table: () => ({ value: chosen.value, group: chosen.group, groupPicked: entryLines.picked(), filters: [...chosen.filters] }),
        list(table) {
            if (!table) { rebuild(); return; }
            // (Grouped so already, the conditions opened in the list stay open.)
            const { groupPicked, ...choices } = table, as = choices.group === chosen.group && groupPicked === entryLines.picked();
            choose({ ...choices, ...(as ? {} : { group: entryLines.pick(choices.group, groupPicked) }) });
        },
        compare: (next, compared) => picking.restore(next, compared),
        conditionFiles: key => entryLines.members(key).map(row => row.filePath), baseFiles: line => entryBase.resolve(line, comparison.groupBase()).members.map(fileOfKey),
        nameOf: rowName, fileTitle, blank: strings.dsFilterBlank, changed: render,
    });
    const tableSession = createTableSession({
        chosen, comparison, lines: entryLines, sets: entrySets, kept, notes: rowNotes, steps, files: () => listing, csvFromBefore: () => attached.fromBefore,
        looks: () => ({ pictures, distBeside }), setLooks: (...next) => { [pictures, distBeside] = next; },
        slotsBack: own => slotsFrom.back(own), saveSlots: next => deps.saveSlots(next), saveRecipe: recipe => deps.saveRecipe?.(recipe),
    });
    const chipText = (filter: DatasetFilter): string => filterChipText(filter, columnLabel, formatColumn, text);
    /** What a compared row is measured against: the slot-0 recording, else a group's recordings. */
    const entryBase = createEntryBase({
        strings, slots, rows: () => rows, rowOf, members: key => entryLines.members(key), setRows: key => entrySets.channelRows(key), pool: pools.basePool, group: () => chosen.group, baseGroup: comparison.baseGroup, baseOwn: comparison.baseOwn, listsConditions: () => entryLines.grouping() !== null,
        narrowedBy: () => pools.baseFilters().map(chipText),
        groupLabel, rowName: key => rowName(key), fileName: fileTitle,
    });
    const baseField = createEntryBaseField({
        select: baseSelect, strings, comparison, base: entryBase, group: () => chosen.group, groupLabel, listsConditions: () => entryLines.grouping() !== null, pool: distributionPool, listed: () => shownRows, rowName: key => rowName(key),
        sets: () => entrySets.keys(), makeBase: key => picking.makeBase(lineKey(key)), noRecording: () => setSlot(0, null), pick: () => { deps.foldList?.(false); shutAll(); basePicker.open(); }, toTick: () => rows.some(row => !excluded.has(row.key)), changed: () => rebuild(), announce: message => deps.announce(message),
        setGroup: id => choose({ group: entryLines.pick(id) }), gone: (text, back) => takenOut.baseGone(text, back),
    });
    /** A line's row in the table's words: a channel row's key names that row (#1027), a path its slot's or first row. */
    function rowInfo(line: string): { label: string; value: string; memo: string } {
        const path = fileOfKey(line);
        if (isCondition(line)) return { label: rowName(line), value: '', memo: '' };
        const row = (line !== path ? rowOf(line) : undefined) ?? entryBase.slotRowOf(path) ?? rows.find(item => item.filePath === path);
        if (!row) return { label: fileTitle(path), value: '', memo: '' };
        const number = valueOf(row, chosen.value);
        return { label: rowName(row.key), value: number === null ? '' : `${valueLabel(chosen.value)} ${formatValue(number)}`, memo: memo.get(row.key) ?? '' };
    }
    /** The rows the distribution counts: the pool, and with "Tracks only" on, its rows on the tracks, as the table lists. */
    function distributionRows(): DatasetRow[] {
        if (!chosen.tracksOnly) return distributionPool();
        const onTracks = comparedFiles();
        return distributionPool().filter(row => onTracks.has(row.filePath));
    }
    /** The range picked on the value drawn: it marks the distribution and narrows the table. */
    function valueRange(): ValueRange | null {
        const filter = chosen.filters.find(item => item.column === chosen.value);
        return filter?.kind === 'range' ? { low: filter.low, high: filter.high, ...(filter.closed ? { closed: true } : {}) } : null;
    }
    const rangeOff = (): void => choose({ filters: chosen.filters.filter(filter => filter.column !== chosen.value) });
    /** Reading the headers: quick, but a large folder takes a moment, and it can be stopped. */
    function renderProbing(): void {
        const probing = headers.progress();
        const html = probing ? `<span class="awa-tag" data-entry-probing>${escapeHtml(strings.dsProbing.replace('{done}', String(probing.done)).replace('{n}', String(probing.total)))}</span>`
            + `<button type="button" data-action="entry-probe-cancel">${escapeHtml(strings.entryScanCancel)}</button>` : '';
        if (probeBox.innerHTML !== html) probeBox.innerHTML = html;
    }
    /**
     * The highest sample rate of the files whose headers were read, which the steps of a folder handed over are checked
     * against. Not the lowest, as in a comparison: the bundle runs each recording by itself and says which failed, so
     * one recording of a low rate must not keep the chain from all the others.
     */
    function sampleRate(): number | undefined {
        return filePaths.reduce<number | undefined>((highest, path) => { const rate = headers.info.get(path)?.sampleRate; return rate ? Math.max(highest ?? 0, rate) : highest; }, undefined);
    }
    /**
     * What the steps are checked against: the folder's rate and channels, or those of the recordings compared. No
     * file's length is among them: a recording too short for a step says so itself, and the others go on.
     */
    function limits(compared?: ComparedLimits) {
        const known = stepLimits({ sampleRate: compared?.sampleRate ?? sampleRate(), fastestRate: compared?.fastestRate, channels: compared?.channels ?? channelCounts()?.fewest, failed: steps.failed() });
        return compared ? known : { ...known, mostChannels: channelCounts()?.most };
    }
    /** The fewest and the most channels of the files whose headers were read (`StepLimits.mostChannels` says which bounds what). */
    function channelCounts(): { fewest: number; most: number } | undefined {
        // (Not Math.min(...counts): a folder may hold more files than a call takes arguments.)
        let counts: { fewest: number; most: number } | undefined;
        for (const channels of headers.channels.values()) counts = { fewest: Math.min(counts?.fewest ?? channels, channels), most: Math.max(counts?.most ?? channels, channels) };
        return counts;
    }
    /** The Recipe that runs; undefined is the host's own, unchanged (nothing edited, no step left out). */
    function runRecipe(compared?: ComparedLimits): RecipeDocument | undefined {
        const recipe = steps.edited() ?? (Object.keys(steps.failed()).length ? steps.standard() : null);
        return recipe ? runnableRecipe(recipe, limits(compared)) : undefined;
    }
    function compareData(stage?: string): CompareData {
        return { slots: slotFiles(), recipe: steps.current(), runRecipe: runRecipe(), failed: steps.failed(), fileEpoch, ...(stage ? { stage } : {}) };
    }
    /**
     * A step that failed on a file breaks the chain (⚠ on its chip and on every step after it) until the steps
     * change; a step already marked, or one this Recipe does not have, changes nothing.
     */
    function stepFailed(step: string, reason: string): void {
        const recipe = steps.current();
        const known = recipeNodes(recipe).some(node => node.id === step);
        if (!known || steps.failed()[step] !== undefined) return;
        steps.fail(step, reason);
        rebuild();
        deps.stepsChanged?.();
    }
    // A new chain, from the comparison's step bar or a file: kept, and the rows built for it.
    steps.onEdit(recipe => {
        deps.saveRecipe?.(recipe);
        rebuild();
    });
    /** The files shown as tracks now (a hidden track is not). */
    const shownFiles = (): Set<string> => new Set([...deps.shownTracks?.() ?? []].filter(([, hidden]) => !hidden).map(([filePath]) => filePath));
    const focusHeadMark = (): void => { head.querySelector<HTMLElement>('[data-action="entry-tracks-all"]')?.focus(); };
    /** Opens the question about showing many files as tracks (`adding`), or closes it (null); the focus follows. */
    function askTracks(adding: string[] | null): void {
        tracks.pending = adding;
        render();
        redraw.after(adding ? () => screen.querySelector<HTMLElement>('[data-action="entry-tracks-all-go"]')?.focus() : focusHeadMark);
    }
    function toggleTrack(key: LineKey): void {
        tracks.tried = null;
        picking.toggle(key);
    }
    /** A row pressed: beside the tracks its recording is shown there for a look (Enter, `keep`: as a track from then on) and comes into sight; elsewhere it is only chosen (D11). */
    function pressRow(key: LineKey, any = false, keep = false): ReturnType<typeof picking.press> {
        const tracksHere = besideTracks(), done = picking.press(key, any, tracksHere && (keep ? 'keep' : 'look')), name = rowName(key); rest.stop();
        if (done === 'added' || done === 'there' || done === 'looked') { deps.revealTrack?.(subjectOf(key)); deps.announce((done === 'added' ? strings.entryAdded : done === 'looked' ? strings.entryLooked : strings.entryThere).replace('{name}', () => name)); }
        else if (done === 'chosen' && !maximized && !tracksHere && chosen.mode === 'all') deps.announce(strings.entryChosenOnly.replace('{name}', () => name));
        return done;
    }
    /** The head's ＋/×: adds every listed file to what is compared (many only once confirmed), or takes them all off. */
    function toggleAllTracks(): void {
        const lines = entryLines.lines();
        if (lines && entryLines.byCondition()) { picking.toggleConditions(lines.filter(line => line.condition).map(line => line.key)); return; }
        const listed = listedFiles();
        const missing = notShown(listed);
        // Only a partial result of that try turns into taking them off; with none on, ＋ adds them again.
        const tried = tracks.tried === listed.join('\n') && missing.length < listed.length;
        const adding = tried ? [] : missing;
        tracks.pending = null;
        tracks.tried = null;
        if (adding.length > LARGE_BASE) {
            askTracks(adding);
            return;
        }
        if (adding.length) { showAll(listed, adding); return; }
        // Off the tracks is out of the slots too, as a row's × does; Tracks only would be left with no rows.
        const off = new Set(listed);
        comparison.changing();
        setSlots(slots().map(item => (item && off.has(subjectOf(item)) ? null : item)));
        const wasOnly = chosen.tracksOnly;
        chosen.tracksOnly = false;
        deps.setShownMany?.(listed, false);
        if (wasOnly) rebuild();
    }
    function showAll(listed: readonly string[], adding: readonly string[]): void {
        tracks.tried = listed.join('\n');
        picking.addAll(adding);
    }
    const listedFiles = (): string[] => [...new Set(shownRows.map(row => row.filePath))];
    const notShown = (filePaths: readonly string[]): string[] => { const shown = shownFiles(); return filePaths.filter(filePath => !shown.has(filePath)); };
    /** A row's number given by its cell or its key, or taken off where it has it (the base's only says that it stays). The comparison open follows, and stays open. */
    function setSlot(slot: number, key: LineKey | null): void {
        const done = picking.put(slot, key), role = roleCellName(slot, strings);
        if (key) deps.announce((done === 'base' ? strings.roleStays : done === 'taken' ? strings.roleTaken : strings.roleGiven).replace('{role}', role).replace('{name}', () => rowName(key)));
    }
    /** Asks the host for the folder's session and its Recipe: nothing of a file is read for it. */
    function askSession(): void {
        requests.ask('open', `entry-${++requestCount}`, rootPath, undefined, ({ requestId }) => deps.post({ type: 'entry-open', requestId, rootPath }));
    }
    /** Reads the files' headers: their channels (rows split by channel), length and sample rate. */
    function probe(paths: readonly string[]): void {
        const message = headers.start(paths, () => `probe-${++requestCount}`);
        if (message) deps.post(message);
    }
    function cancelProbe(): void {
        if (!headers.progress()) return;
        deps.post({ type: 'entry-probe-cancel' });
        headers.cancel();
        rowsDirty = true;
        rebuild();
    }
    /** Moves the focus to a row and brings it on screen (the rows are drawn only where they are seen). */
    function focusRow(key: LineKey | null, center = false, inSet?: string): void {
        if (!key) return;
        // (A recording in a condition not opened: it is, to show the row.)
        if (!listedRows().some(row => row.key === key)) entryLines.reveal(byKey.get(key));
        const index = tableLines(datasetView()).findIndex(line => line.key === key && line.inSet === inSet);
        if (index >= 0) {
            const top = index * ROW_HEIGHT, bottom = top + ROW_HEIGHT, view = tableWrap.clientHeight - ROW_HEIGHT;
            if (center) tableWrap.scrollTop = Math.max(0, top - view / 2);
            else if (top < tableWrap.scrollTop) tableWrap.scrollTop = top;
            else if (bottom > tableWrap.scrollTop + view) tableWrap.scrollTop = bottom - view;
        }
        focusOn(key, inSet);
    }
    /** A file picked elsewhere (a point on the scatter, the strip): its first row, filters off if they hide it. */
    function focusFile(filePath: string): void {
        const key = shownRows.find(row => row.filePath === filePath)?.key ?? rows.find(row => row.filePath === filePath)?.key;
        if (!key) return;
        if (!shownRows.some(row => row.key === key)) choose({ mode: 'all', filters: [], tracksOnly: false });
        focusRow(key, true);
    }
    /** In the tile view: the focus moves `step` tiles on; it stays at the first or last. */
    function moveTile(step: number): void {
        const { tiles, picked } = tileRows();
        if (!tiles.length) return;
        const index = picked === null ? -1 : tiles.findIndex(tile => tile.key === picked);
        const to = index < 0 ? 0 : index + step;
        if (to < 0 || to >= tiles.length) return;
        focusOn(tiles[to].key);
    }
    /**
     * Excludes what is picked and moves the focus on to what comes after it (what comes before, at the end): for
     * going down a list by ear. In the table that is the focused row (a recording's channel) and the row after it; in
     * the tile view a tile is a recording, so every row of the recording shown goes, and the next tile is picked.
     */
    function excludeFocused(): void {
        if (chosen.mode !== 'all' || !focus.key) return;
        if (setOf(focus.key) !== null) { setActions.dissolve(focus.key); return; }
        // (Under a set a recording is listed though the filters leave it out: it is taken out there as anywhere.)
        const own = shownRows.find(row => row.key === focus.key) ?? listedRows().find(row => row.key === focus.key && byKey.has(row.key));
        if (!own) return;
        const file = own.filePath;
        const inTiles = deps.tileColumns?.() != null;
        const going = inTiles ? shownRows.filter(row => row.filePath === file) : [own];
        const gone = new Set(going.map(row => row.key));
        // The neighbour is the next of what is shown: a tile in the tile view (a recording's other channel may be
        // listed far from its tile when the rows are sorted by a value), a row in the table.
        const listed: readonly { key: LineKey; filePath: string; inSet?: string }[] = inTiles ? tileRows().tiles : listedRows();
        const beside = neighbourOf(listed, inTiles ? listed.findIndex(item => item.filePath === file) : focusedLine(listed, focus.key, focus.inSet), gone), next = beside?.key ?? null;
        takenOut.leaveOut({ keys: [...gone], focus: { key: focus.key, inSet: focus.inSet } });
        Object.assign(focus, { key: next, inSet: beside?.inSet });
        rebuild();
        handOver(gone);
    }
    const handOver = (gone: ReadonlySet<string>): void => picking.handOver(gone, [...new Set([...gone].map(key => subjectOf(lineKey(key))))].filter(file => rows.every(row => row.filePath !== file || excluded.has(row.key))));
    const takenOut = createLeftOut({
        bar: query<HTMLElement>('[data-entry-undo]'), strings, excluded, chosen, changing: () => comparison.changing(), settled: key => settled(lineKey(key)), rebuild, baseNow: () => JSON.stringify([slots()[0], comparison.baseGroup(), comparison.baseOwn(), chosen.group]),
        // One channel's row of a file is named with its channel: the file's other rows are still there.
        nameOf: keys => (keys.length === 1 ? rowName(keys[0]) : keys.length ? fileTitle(fileOfKey(keys[0])) : ''),
    });
    function moveFocus(step: number): void {
        const listed = listedRows(); if (!listed.length) return;
        const index = focusedLine(listed, focus.key, focus.inSet);
        const to = listed[Math.min(listed.length - 1, Math.max(0, index + step))];
        focusRow(to.key, false, to.inSet); if (besideTracks()) rest.on(to.key);
    }
    /**
     * The table is one: in the track view's side panel, or maximized over the whole window. Its width decides what
     * it shows (data-cols 1–6); maximized shows everything, the side plots too.
     */
    let maximized = false;
    /** Maximized, the distribution may stand alone: the table gives it the whole window (the switch's Distribution). */
    let distributionOnly = false;
    const COLUMN_WIDTHS = [0, 310, 420, 480, 560, 900];
    function syncColumns(): void {
        const width = screen.clientWidth;
        const columns = maximized ? 6 : COLUMN_WIDTHS.filter(edge => width >= edge).length;
        if (screen.dataset.cols !== String(columns)) {
            screen.dataset.cols = String(columns);
            if (columns >= 6) scheduleDistribution();
        }
        syncDistribution();
    }
    const Observer = (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (Observer) new Observer(() => { syncColumns(); renderRows(); fitPictures(); }).observe(screen);
    // The distribution's Figure takes its width of its box and its lanes' height of the room beside the table: asked
    // again when either is another (a window resized).
    const distArea = query<HTMLElement>('[data-entry-dist-area]');
    let distWidth = distBox.clientWidth, distRoom = distArea.clientHeight;
    if (Observer) {
        const resized = new Observer(() => {
            const width = distBox.clientWidth, room = distArea.clientHeight;
            if (width === distWidth && room === distRoom) return;
            distWidth = width;
            distRoom = room;
            if (distFigure?.shown()) scheduleDistribution();
        });
        resized.observe(distBox);
        resized.observe(distArea);
    }
    /** Choosing, the distribution fills the right side; while a comparison is open it folds above the table. */
    function placeDistribution(max: boolean): void {
        const entryBody = query<HTMLElement>('.entry-body');
        if (max) { if (distBox.parentElement !== distArea) distArea.prepend(distBox); }
        else if (distBox.nextElementSibling !== entryBody) entryBody.before(distBox);
        screen.classList.toggle('is-dist-strip', !max);
    }
    const conditions = createEntryConditions({
        document, screen, ...(Observer ? { ResizeObserver: Observer } : {}),
        ...((globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver ? { MutationObserver: (globalThis as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver } : {}),
        stop: () => folderStopOf({ trend: screen.classList.contains('is-trend'), distributionOnly, tiles: screen.classList.contains('is-tiles') }),
        // Another arrangement: the table's small pictures are there only while the table is.
        stopChanged: stop => {
            placeThumbs();
            // The table's words are not said over the trend, which has no table to widen.
            query('[data-entry-conds]').setAttribute('data-hint', stop === 'trend' ? '' : strings.hintEntryMaximize);
        },
        filtersBrief: () => { const on = chosen.filters.length + (chosen.tracksOnly ? 1 : 0); return on ? strings.condFilters.replace('{n}', String(on)) : strings.dsFilterAdd; },
    });
    placeDistribution(maximized);
    function setMaximized(next: boolean): void {
        if (!next) conditions.closeMore();
        maximized = next;
        if (!next) distToSlot = true;
        // Beside the tracks the distribution is the strip over the table again.
        if (!next) setDistributionOnly(false);
        placeDistribution(maximized);
        screen.classList.toggle('is-max', next);
        syncColumns();
        deps.maximizedChanged?.(next);
        render();
        scheduleDistribution();
        // Maximized, the table takes the keys; shrunk, they go back to the track view (its lanes, its comparison).
        redraw.after(() => {
            if (next) table.focus?.();
            else if (screen.contains(document.activeElement)) (document.activeElement as HTMLElement | null)?.blur?.();
        });
    }
    function setDistributionOnly(next: boolean): void {
        if (next === distributionOnly) return;
        distributionOnly = next;
        screen.classList.toggle('is-dist-only', next);
        conditions.layout();
        render();
    }
    /** Why no distribution can be drawn (no CSV, no column of numbers, no figure service), in the words its own place says it; null when one can. */
    function distributionRefusal(): string | null {
        if (chosen.value === 'none') return attached.csv ? strings.dsDistNoNumber : strings.dsDistNoCsv;
        return distFigure ? null : strings.dsDistEmpty;
    }
    // A double click on the bar's empty part widens the table over the window or puts it back beside the tracks (its hint says so).
    query('.entry-bar').addEventListener('dblclick', event => {
        // (The trend has no table to widen: it is over the whole window.)
        if (screen.classList.contains('is-trend') || (event.target as Element).closest('button, select, input, label, details')) return;
        setMaximized(!maximized);
    });
    const hasCompared = (): boolean => comparedKeys(slots()).some(key => !!rowOf(key));
    /** Open Compare looks unavailable while nothing is compared, and its hint says how to begin; a press still flashes the selected row's 1. */
    function markOpenable(): void {
        const open = query<HTMLButtonElement>('[data-action="entry-open"]');
        const ready = hasCompared(), why = strings.compareRefuseSlot;
        open.setAttribute('aria-disabled', String(!ready));
        setHint(open, ready ? strings.entryOpen : why);
        // The reason a press was refused goes once it no longer holds.
        const footer = ready ? document.getElementById('hint-footer') : null;
        if (footer?.textContent === why) footer.textContent = '';
    }
    function openSlotted(stage?: string): void {
        // Slot 0 alone has nothing to compare against.
        if (!hasCompared()) {
            deps.announce(stage ? strings.stepOpenCompare : strings.compareRefuseSlot);
            if (!stage) document.getElementById('hint-footer')?.replaceChildren(strings.compareRefuseSlot);
            // The selected row's 1 lights up: that is where a recording is compared.
            // A selected row scrolled out of the drawn window is brought back first.
            const slotButton = (): HTMLElement | null => (focus.key ? body.querySelector<HTMLElement>(`tr[data-key="${CSS.escape(focus.key)}"] .role-cell.slot-1`) : null);
            if (focus.key && !slotButton()) focusRow(focus.key, true);
            redraw.after(() => {
                const button = slotButton();
                flash = focus.key ? { key: focus.key, at: performance.now() } : null;
                if (button) button.style.animationDelay = '';
                button?.classList.remove('is-flash'); void button?.offsetWidth; button?.classList.add('is-flash');
            });
            return;
        }
        const files = slotFiles().filter((path): path is string => !!path && filePaths.includes(path));
        // The tracks are compared in the track view; the table goes back into the side panel beside them.
        setMaximized(false);
        redraw.after(() => deps.openFiles(Array.from(new Set(files)), compareData(stage)));
    }
    /** The table as a CSV: every row with its file's information, the CSV's columns, its slot, its memo, whether it is left out and its findings. */
    function exportCsv(): void {
        // (A condition's role is its recordings'.)
        const holders = slots().map(key => new Set(key && isCondition(key) ? entryLines.members(key).map(row => row.key) : [key]));
        deps.download(tableCsv(rows, attached.csv?.attributes ?? [], {
            file: strings.entryColFile, ch: strings.dsCh, duration: strings.entryColDuration, rate: strings.entryColRate, calibration: strings.entryColCalibration,
            slot: strings.entryCsvSlot, memo: strings.entryCsvMemo, excluded: strings.entryCsvExcluded, findings: strings.entryCsvFindings,
        }, key => holders.flatMap((held, slot) => (held.has(lineKey(key)) ? [roleName(slot, strings)] : [])).join(' '), memo, excluded, filePath => deps.findingWords?.(filePath) ?? ''), 'entry-table.csv');
    }

    // ---- the CSV: picked (or dropped) by the user, read by asd-insight's rules; nothing is looked for by itself.
    function applyCsv(next: DatasetCsv | null, keep?: { name: string; text: string }, fromBefore = false): void {
        const had = attached.csv !== null;
        Object.assign(attached, { csv: next, fromBefore });
        attached.match = next ? matchCsv(next, filePaths, rootPath) : null;
        rowsDirty = true;
        chosen.filters = chosen.filters.filter(filter => !filter.column.startsWith('csv:') || !!next?.columns.includes(filter.column.slice(4)));
        // A new CSV opens on its first numeric column, grouped by its first column that is not a number.
        if (next) {
            const numeric = next.attributes.find(column => next.numeric[column]);
            chosen.value = numeric ? `csv:${numeric}` : 'none';
            const category = next.attributes.find(column => !next.numeric[column]);
            if (category && (chosen.group === 'none' || chosen.group.startsWith('csv:') || !groupOptions().some(option => option.id === chosen.group))) chosen.group = `csv:${category}`;
        } else {
            chosen.value = 'none';
            if (chosen.group.startsWith('csv:')) chosen.group = 'none';
        }
        if (keep !== undefined) { deps.saveCsv?.(keep.text.length <= KEEP_CSV_BYTES ? keep : undefined); session.keepCsv(keep); }
        if (next === null) { deps.saveCsv?.(undefined); if (had) session.keepCsv(null); }
        rebuild();
    }
    function readCsvFile(file: File): void {
        void file.arrayBuffer().then(buffer => {
            const bytes = new Uint8Array(buffer);
            try {
                const read = readDatasetCsv(bytes, file.name);
                applyCsv(read, { name: file.name, text: new TextDecoder('utf-8').decode(bytes) });
                deps.announce(strings.dsCsvRead.replace('{name}', file.name).replace('{matched}', String(attached.match?.attributes.size ?? 0)).replace('{total}', String(filePaths.length)));
            } catch (error) {
                deps.announce(strings.dsCsvError.replace('{reason}', () => csvErrorText(error, strings)));
            }
        });
    }
    csvInput.addEventListener('change', () => {
        const file = csvInput.files?.[0];
        if (file) readCsvFile(file);
        csvInput.value = '';
    });

    // ---- the column filter: like a spreadsheet's ▾ (sort, clear, search + a check list or a range, OK / Cancel)
    const filterPop = createFilterPopover({
        screen, head, chipsBox, text, rows: () => rows, excluded, infoColumns: () => infoColumns(strings), csv: () => attached.csv, groupOptions,
        filters: () => chosen.filters, sort: () => chosen.sort, group: () => chosen.group, value: () => chosen.value,
        columnLabel, numericColumn, formatColumn, choose, after: fn => redraw.after(fn), renderPopovers: () => renderPopovers(),
        announce: message => deps.announce(message), shownCount: () => shownRows.length, through: filters => pools.through(filters), makeSet: (name, of) => setActions.make(name, of),
    });
    const setActions = createSetActions({ sets: entrySets, changing: () => comparison.changing(), strings, picking, rowName, rebuild, focusRow: key => focusRow(lineKey(key)), focusList: () => focusList(), announce: message => deps.announce(message) });
    const basePicker = createBasePicker({
        screen, text, rows: () => rows.filter(row => !excluded.has(row.key)), renderPopovers, chosen: (of, name) => setActions.makeBase(name, of),
        now: () => { const base = slots()[0] ?? picking.baseCondition(); return !base ? [] : isCondition(base) ? entryLines.members(base).map(row => row.key) : [base]; },
    });
    /** One popover is open at a time: whatever is, before another opens (a memo's text kept). */
    const shutAll = (): void => { if (popovers.memoKey) { saveMemo(); render(); } filterPop.close(); basePicker.close(); popovers.slotMenu = popovers.memoKey = popovers.batch = null; };
    function openFilter(column: ColumnId, anchored: boolean): void {
        shutAll();
        filterPop.open(column, anchored);
        renderPopovers();
    }
    const popoverOpen = (): boolean => !!(basePicker.isOpen() || filterPop.draft() || popovers.slotMenu || popovers.memoKey || popovers.batch);
    function popAnchor(): HTMLElement | null {
        if (basePicker.isOpen()) return baseSelect;
        // The filters in the "…" menu (a narrow row): their popover opens under the short word that stands for them.
        if (filterPop.draft()) { const anchor = filterPop.anchor(); return anchor && !anchor.getClientRects().length ? query<HTMLElement>('[data-action="entry-filters-brief"]') : anchor; }
        // In the tile view the row's tools are under its tile.
        const tiles = deps.tileColumns?.() != null;
        if (popovers.slotMenu) return tiles ? screen.querySelector<HTMLElement>(`.entry-tile[data-key="${CSS.escape(popovers.slotMenu)}"] [data-action="entry-row-slotmenu"]`) : body.querySelector<HTMLElement>(`tr[data-key="${CSS.escape(popovers.slotMenu)}"] [data-action="entry-row-slotmenu"]`);
        if (popovers.memoKey) return tiles ? screen.querySelector<HTMLElement>(`.entry-tile[data-key="${CSS.escape(popovers.memoKey)}"] .entry-tile-name`) : body.querySelector<HTMLElement>(`tr[data-key="${CSS.escape(popovers.memoKey)}"] .entry-nm`);
        // The bundle is offered from Export ▾ of the top row; beside the table's bar when that is not on screen.
        if (popovers.batch) return document.querySelector<HTMLElement>('#export-menu > summary') ?? query<HTMLElement>('.entry-bar');
        return null;
    }
    /** The keys go on from the table (or the tiles): what had the focus is gone. */
    const focusList = (): void => query<HTMLElement>(deps.tileColumns?.() != null ? '[data-entry-tiles]' : '[data-entry-table]').focus({ preventScroll: true });
    /** The open popover, drawn only when it opens or changes, so what is typed in it is kept while the table redraws. */
    function renderPopovers(): void {
        const old = screen.querySelector('[data-entry-pop]'), at = document.activeElement, hadFocus = !!old && (!at || at === document.body || old.contains(at));
        old?.remove();
        if (!popoverOpen()) { if (hadFocus) focusList(); return; }
        const pop = document.createElement('div');
        pop.className = 'entry-pop';
        pop.setAttribute('data-entry-pop', '');
        if (basePicker.isOpen()) pop.innerHTML = basePicker.html();
        else if (filterPop.draft()) pop.innerHTML = filterPop.html();
        else if (popovers.slotMenu) pop.innerHTML = slotMenuHtml(popovers.slotMenu, text, rowOf(popovers.slotMenu)?.channels ?? 1);
        else if (popovers.memoKey) pop.innerHTML = memoPopHtml(rowName(popovers.memoKey), memo.get(popovers.memoKey) ?? '', text);
        else if (popovers.batch) pop.innerHTML = batchPopHtml(batchCount(batchRows('filtered')), batchCount(batchRows('all')), popovers.batch, text);
        screen.append(pop);
        const anchor = popAnchor();
        const outer = screen.getBoundingClientRect();
        const box = anchor?.getBoundingClientRect();
        const left = box ? box.left - outer.left : 40;
        pop.style.left = `${Math.max(4, Math.min(left, screen.clientWidth - pop.offsetWidth - 4))}px`;
        const below = box ? box.bottom - outer.top + 2 : 80;
        pop.style.top = `${below + pop.offsetHeight > screen.clientHeight - 4 && box ? Math.max(4, box.top - outer.top - pop.offsetHeight - 2) : below}px`;
        (pop.querySelector<HTMLElement>('[data-entry-memo-text], [data-entry-fsearch], [data-entry-bsearch], [data-entry-flow], .entry-mi, [data-entry-batch-scope]:checked') ?? pop).focus?.();
    }
    function closePopovers(): boolean {
        if (!popoverOpen()) return false;
        filterPop.close(); basePicker.close(); popovers.slotMenu = null; popovers.batch = null;
        if (popovers.memoKey) closeMemo(); else renderPopovers();
        return true;
    }
    /** The memo popover closes with its text kept, which shows on its row (✎ lit, its text as the hint). */
    function closeMemo(): void {
        saveMemo();
        popovers.memoKey = null;
        renderPopovers();
        render();
    }
    function saveMemo(): void {
        const textarea = screen.querySelector<HTMLTextAreaElement>('[data-entry-memo-text]');
        if (!popovers.memoKey || !textarea) return;
        const note = textarea.value.trim();
        if (note) memo.set(popovers.memoKey, note); else memo.delete(popovers.memoKey);
    }
    function openMemo(key: LineKey): void {
        shutAll();
        popovers.memoKey = focus.key = key; focus.picked = true;
        renderPopovers();
    }

    /** A row's button: its action on the row's key. */
    const withKey = (act: (key: LineKey, target: HTMLElement) => void) => (target: HTMLElement): void => {
        const key = target.getAttribute('data-key'), line = target.closest<HTMLElement>('tr[data-key]'), inSet = line?.dataset.inSet;
        if (key) act(lineKey(key), target);
        // (The focus is on the line pressed, that under a set or the recording's own.)
        if (line && focus.key === key && focus.inSet !== inSet) { focus.inSet = inSet; render(); }
    };
    const actions: Record<string, (target: HTMLElement) => void> = {
        'entry-leaf-back': () => under.row.page(-1), 'entry-leaf-on': () => under.row.page(1),
        'entry-filters-clear': () => { choose({ mode: 'all', filters: [], tracksOnly: false }, true); query<HTMLElement>('[data-entry-table]').focus({ preventScroll: true }); },
        'entry-list-width': target => deps.setListWidth?.(Number(target.dataset.width)),
        'entry-view-unmatched': () => { const open = chosen.mode === 'unmatched' && conditions.inspect().stop === 'table'; choose({ mode: open ? 'all' : 'unmatched' }, true); if (!open) deps.showTable?.(); },
        'entry-view-excluded': () => choose({ mode: chosen.mode === 'excluded' ? 'all' : 'excluded' }, true),
        'entry-probe-cancel': () => cancelProbe(),
        'entry-export-csv': exportCsv,
        // The rows listed now; the host asks the rest (channel, values, confirmation) and the column follows its writes.
        'entry-calibrate-all': () => { if (chosen.mode === 'all') deps.post({ type: 'entry-calibrate-all', filePaths: listedFiles() }); },
        'entry-export-notes': () => {
            const name = attached.csv ? attached.csv.name.replace(/\.(csv|tsv)$/i, '') : 'recordings';
            deps.download(annotatedCsv(attached.csv, attached.match, filePaths, rootPath, rows, memo, excluded), `${name}-notes.csv`);
        },
        'entry-open': () => openSlotted(),
        'entry-filters-brief': () => conditions.openMore(),
        'entry-fhead': target => { const column = target.getAttribute('data-column') as ColumnId; if (filterPop.draft()?.column === column) closePopovers(); else openFilter(column, true); },
        'entry-fadd': () => openFilter(filterPop.nextColumn(), false),
        'entry-fchip': target => openFilter(target.getAttribute('data-column') as ColumnId, false),
        'entry-fchip-clear': target => filterPop.clear(target.getAttribute('data-column') as ColumnId),
        'entry-fsort': target => filterPop.setSort(target.getAttribute('data-sort') as DatasetScreenView['sort']['column'], target.getAttribute('data-descending') === 'true'),
        'entry-fclear': () => { const draft = filterPop.draft(); if (draft) filterPop.clear(draft.column); },
        'entry-fok': () => filterPop.apply(),
        'entry-base-pick': () => basePicker.apply(), 'entry-fset': () => filterPop.makeSet(), 'entry-set-dissolve': withKey(key => { closePopovers(); setActions.dissolve(key); }),
        'entry-fcancel': () => closePopovers(),
        'entry-row-play': withKey(key => deps.play?.(subjectOf(key))),
        'entry-row-track': withKey(key => { pressed(key); toggleTrack(key); }),
        'entry-condition-open': withKey(key => { entryLines.toggle(key); focusOn(key); }),
        'entry-tracks-all': () => { if (chosen.mode === 'all') toggleAllTracks(); },
        // The rows listed now: a filter changed while the question was open counts.
        'entry-tracks-all-go': () => { askTracks(null); const listed = listedFiles(); const files = notShown(listed); if (files.length) showAll(listed, files); },
        'entry-tracks-all-cancel': () => askTracks(null),
        'entry-tracks-only': () => choose({ tracksOnly: !chosen.tracksOnly }, true),
        'entry-row-slotmenu': withKey(key => { const other = popovers.slotMenu !== key; shutAll(); popovers.slotMenu = other ? key : null; focusOn(key); redraw.after(renderPopovers); }),
        'entry-row-slot': withKey((key, target) => { pressed(key); setSlot(Number(target.getAttribute('data-slot')), key); }),
        // A file's two channels side by side (#1027): its ch1 is the base, its ch2 Compare 1, each a line of its own.
        'entry-row-slot-pair': withKey(key => {
            popovers.slotMenu = null; renderPopovers();
            const path = subjectOf(key), of = (ch: number): LineKey | undefined => rows.find(row => row.filePath === path && row.ch === ch)?.key;
            const [first, second] = [of(1), of(2)];
            if (!first || !second) return;
            // Set, never toggled (withSlot takes a row out of the slot it is already in): pressed again, or with ch1
            // already the base, the pair stays. Each row leaves any other slot it was in.
            const next = slots().map(item => (item === first || item === second ? null : item));
            next[0] = first;
            next[1] = second;
            setSlots(next);
        }),
        'entry-row-memo': withKey(openMemo),
        'entry-memo-close': closeMemo,
        // Under a tile the button is the tile's, as Delete is: the recording goes (every row of it) and the tile
        // beside is picked. In the table it takes its own row and leaves the picked row alone.
        'entry-row-exclude': withKey((key, target) => {
            if (popovers.slotMenu) { popovers.slotMenu = null; renderPopovers(); }
            // (The picked row's own: the pick goes on to its neighbour, as with Delete, and ▶ plays no recording taken out.)
            if (deps.tileColumns?.() != null || (chosen.mode === 'all' && ((focus.picked && key === focus.key) || key === slots()[comparison.compared()]))) { Object.assign(focus, { key, inSet: target.closest('tr')?.dataset.inSet }); excludeFocused(); return; }
            takenOut.leaveOut({ keys: [key], focus: { key: focus.key, inSet: focus.inSet } }); rebuild(); handOver(new Set([key]));
        }),
        'entry-dist-unfilter': () => { rangeOff(); focusList(); }, 'entry-undo-base': () => { takenOut.baseBack(); focusList(); },
        'entry-undo-exclude': () => {
            const back = takenOut.takeBack(); if (!back) return;
            Object.assign(focus, back.focus);
            rebuild();
            picking.takeBack();
            focusList();
        },
        // Under a tile the button is the tile's: every row of the recording comes back (as every row of it went).
        'entry-row-restore': withKey(key => {
            const file = deps.tileColumns?.() != null ? byKey.get(key)?.filePath : undefined;
            takenOut.restore([key, ...rows.filter(row => row.filePath === file).map(row => row.key)]);
            rebuild();
        }),
        'entry-batch': () => openBatch(),
        'entry-batch-go': () => exportBatch(),
        'entry-batch-cancel': () => closePopovers(),
    };
    tableWrap.addEventListener('scroll', () => { renderRows(); });
    screen.addEventListener('click', event => redraw.batch(() => {
        const target = event.target as HTMLElement;
        const action = target.closest<HTMLElement>('[data-action]');
        // A choice in the "…" menu closes it, the focus back on its summary; a condition that waits there for room
        // in the row (a select, a switch) stays to be set again, but a filter's popover opens in the menu's place.
        if (action?.closest('.entry-more-group') || action?.closest('[data-entry-more-over] [data-entry-chips]')) conditions.closeMore();
        // The second click of a double click on ＋ does not take it off again.
        const repeated = event.detail > 1;
        const name = action?.getAttribute('data-action') ?? '';
        const act = actions[name];
        if (action && action.tagName !== 'SELECT' && action.tagName !== 'INPUT' && act) {
            if (!(repeated && name === 'entry-row-track')) act(action);
            return;
        }
        if (target.closest('[data-entry-pop]')) return;
        // (A tile was picked as the press began, tilePanel.ts; it stands for every row of its recording.)
        const row = target.closest('button') ? null : target.closest<HTMLElement>('tr[data-key], .entry-tile[data-key]'), line = lineKey(row?.getAttribute('data-key') ?? '');
        if (!row || !line || repeated) return;
        pressed(line, row.dataset.inSet);
        if (event.ctrlKey || event.metaKey) { toggleTrack(line); return; }
        // (Over a narrow window the list gives way to what a press shows; ＋ and the numbers leave it, so the next is a press away.)
        const done = pressRow(line, row.tagName !== 'TR'); if (!maximized && (done === 'there' || done === 'looked' || done === 'compared') && !entryBase.asked()) deps.foldList?.(true);
    }));
    /** The "…" menu at the end of the conditions: closed by a press outside it and by Esc, like the toolbar's menus. */
    const moreMenu = query<HTMLDetailsElement>('#entry-more');
    const closeExportMenu = (): boolean => conditions.closeMore();
    // A row and its file's lane light up together under the mouse (only a file on a track has a lane).
    document.addEventListener('mouseover', event => {
        const filePath = (event.target as Element).closest?.('tr.entry-row[data-file-path], .track-row[data-file-path]')?.getAttribute('data-file-path') ?? null;
        if (filePath === tracks.linked) return;
        document.querySelectorAll('.entry-row.is-linked, .track-row.is-linked').forEach(element => element.classList.remove('is-linked'));
        const path = filePath && CSS.escape(filePath);
        const lane = path ? document.querySelector(`.track-row[data-file-path="${path}"]`) : null;
        // Remembered only once lit: a row whose track is still being read lights up at the next move.
        tracks.linked = lane ? filePath : null;
        if (!lane) return;
        lane.classList.add('is-linked');
        screen.querySelectorAll(`tr.entry-row[data-file-path="${path}"]`).forEach(row => row.classList.add('is-linked'));
    });
    // A press outside an open popover closes it (a memo is kept).
    document.addEventListener('pointerdown', event => {
        const target = event.target as Element;
        if (!moreMenu.contains(target) && !target.closest?.('[data-entry-pop], #entry-tiles-range-popover')) closeExportMenu();
        if (screen.hidden || target.closest?.('[data-entry-pop], [data-action="entry-fhead"], [data-action="entry-fadd"], [data-action="entry-fchip"], [data-action="entry-row-slotmenu"], [data-action="entry-row-memo"], [data-action="entry-batch"], #tb-export-menu, #entry-more')) return;
        closePopovers();
    }, true);
    screen.addEventListener('change', event => redraw.batch(() => {
        const target = event.target as HTMLElement;
        if (target === valueSelect) {
            choose({ value: valueSelect.value as ValueId }, chosen.sort.column === 'value');
            return;
        }
        if (target === groupSelect) {
            baseField.regroup(() => choose({ group: entryLines.pick(groupSelect.value as GroupId) }));
            return;
        }
        if (target === sortSelect) {
            const [column, way] = sortSelect.value.split(':');
            filterPop.setSort(column as DatasetScreenView['sort']['column'], way === 'down');
            return;
        }
        if (target === picturesInput) {
            pictures = picturesInput.checked;
            render();
            return;
        }
        if (target === besideInput) {
            distBeside = besideInput.checked;
            render();
            scheduleDistribution();
            return;
        }
        if (target === baseSelect) { baseField.chosen(); return; }
        if (target.matches('[data-entry-batch-scope]')) { popovers.batch = (target as HTMLInputElement).value as 'filtered' | 'all'; return; }
        if (!basePicker.change(target)) filterPop.change(target);
    }));
    screen.addEventListener('input', event => { const target = event.target as HTMLInputElement; if (!basePicker.input(target)) filterPop.input(target); });
    // A CSV dropped onto the screen is read like one picked with 「CSV を選ぶ」.
    screen.addEventListener('dragover', event => {
        if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
    });
    screen.addEventListener('drop', event => {
        const file = Array.from(event.dataTransfer?.files ?? []).find(item => isMetadataCandidate(item.name));
        if (!file) return;
        event.preventDefault();
        event.stopPropagation();
        readCsvFile(file);
    });
    /** Maximized, the table takes the keys; in the side panel, only keys pressed while it has the focus. */
    const keysHere = (event: Event): boolean => !screen.hidden && (maximized || screen.contains(event.target as Node));
    /** A button, a field or a popover takes its own keys (Enter, Space, digits): the table's keys act on rows only. */
    const ownKeys = (event: Event): boolean => !!(event.target as Element | null)?.closest?.('button, summary, select, input, textarea, [data-entry-pop], [data-step-bar], #entry-range-popover');
    /** The name of the recording picked in the trend's list has the focus after its press: it stands for the picked row (Space plays it), and Enter lets go of it. */
    const pickedInTrend = (event: KeyboardEvent): boolean => event.key !== 'Enter' && !!(event.target as Element | null)?.closest?.('[data-trend-far-row] button[aria-pressed="true"]');
    /** The switch's name just pressed has the focus a moment longer, and no use for a digit: a role is the picked row's. */
    const slotOnRuler = (event: KeyboardEvent): boolean => keyAction(ENTRY_KEYS, event.key) === 'slot' && !!(event.target as Element | null)?.closest?.('[data-action="arrange-stop"]');
    // In front of the comparison and the lanes: a key the table is given goes no further, so one that just
    // switched screens does not act on the other one too.
    const removeKeys = keyRouterFor(window).add({
        layer: 'entry',
        keydown: event => redraw.batch(() => {
            if (!keysHere(event)) return false;
            if ((event.target as Element | null)?.closest?.('[data-step-bar], #entry-range-popover')) return false;
            if (closesEntryDialog(event)) {
                event.preventDefault();
                // Esc closes the innermost thing: a popover, the step bar's form, the unmatched or excluded list;
                // then the maximized table shrinks into the side panel, and the side panel hands the keys back.
                if (closePopovers()) return true;
                if (tracks.pending) { askTracks(null); return true; }
                if (closeExportMenu()) return true;
                if (deps.closeTileLarge?.()) return true;
                if (chosen.mode !== 'all') { choose({ mode: 'all' }); return true; }
                // The range picked on the distribution goes before the table shrinks.
                if (maximized && valueRange()) { rangeOff(); return true; }
                if (maximized) { setMaximized(false); return true; }
                (document.activeElement as HTMLElement | null)?.blur?.();
                return true;
            }
            // A row's ＋/× takes Enter and Space as its press.
            const mark = (event.target as Element | null)?.closest?.<HTMLElement>('[data-action="entry-row-track"]');
            if (mark && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                actions['entry-row-track'](mark);
                return true;
            }
            if ((ownKeys(event) && !slotOnRuler(event) && !pickedInTrend(event)) || event.ctrlKey || event.metaKey || event.altKey) return true;
            const action = keyAction(ENTRY_KEYS, event.key);
            const columns = deps.tileColumns?.() ?? null;
            if ((action === 'tile-left' || action === 'tile-right') && columns === null && under.shown()) { event.preventDefault(); under.step(action === 'tile-right' ? 1 : -1); return true; }
            // ← and → are the tile view's and the distribution's row's: in the table they stay the browser's (its sideways scroll).
            if ((action === 'tile-left' || action === 'tile-right') && columns === null) return true;
            if (action) event.preventDefault();
            // In the tile view a tile is a recording, shown by its first listed row: the keys act on that row, the one the
            // tile's caption and tools are of (the table may have left the focus on another channel's row).
            if (action && columns !== null) { const tile = tileRows().picked; if (tile !== null) focus.key = lineKey(tile); }
            if (action === 'slot') {
                const key = atHand(), slot = Number(event.key);
                if (!event.repeat && key) setSlot(slot, key);
            }
            else if (action === 'open') { const key = listedFocus(); if (!maximized && deps.inTracks?.() && key && !isCondition(key)) pressRow(key, false, true); else openSlotted(); }
            // (A condition's recordings are heard one at a time: Space lists them, as the button in ▶'s place does.)
            else if (action === 'play') { const key = atHand(); if (key && isCondition(key)) { entryLines.toggle(key); render(); } else if (deps.playAtHand && !deps.playing?.()) deps.playAtHand(); else if (key && !under.play(subjectOf(key))) deps.play?.(subjectOf(key)); }
            else if (action === 'memo') { const key = listedFocus(); if (key && !isCondition(key)) openMemo(key); }
            else if (action === 'track') { const key = listedFocus(); if (key && chosen.mode === 'all') { toggleTrack(columns === null ? key : tileLine(key)); render(); } }
            else if (action === 'exclude') { if (!event.repeat) excludeFocused(); }
            else if (action === 'tile-left' || action === 'tile-right') moveTile(action === 'tile-right' ? 1 : -1);
            else if ((action === 'row-up' || action === 'row-down') && columns !== null) {
                // The tile above or under, as the tile view lays them (a group's last line may be short).
                // (From the picked TILE, as ← → go: the picked row may be another channel's row of the recording.)
                const { tiles, picked } = tileRows();
                const to = picked !== null ? deps.tileBeside?.(picked, action === 'row-down' ? 1 : -1) ?? null : tiles[0]?.key ?? null;
                if (to !== null) focusOn(lineKey(to));
            }
            else if (action === 'row-up' || action === 'row-down') moveFocus(action === 'row-down' ? 1 : -1);
            return true;
        }),
    });

    return {
        dispose() { removeKeys(); rest.stop(); if (thumbsRest !== undefined) window.clearTimeout(thumbsRest); deps.thumbs?.([], false); conditions.dispose(); distFigure?.dispose(); under.row.dispose(); },
        open(paths: string[], root = '', maximize = false, csv?: { name: string; text: string }): void {
            opening += 1;
            headers.clear();
            filePaths = (listing = paths).filter(headers.isRecording);
            rootPath = root;
            // The counts of a file's changes are kept over an opening: the comparison's pictures outlive it, and a
            // count that began again at 0 would name a picture taken before the file was rewritten as the file's now.
            requests.clear();
            rowsDirty = true;
            rowNotes.clear(); entrySets.clear(); kept.restore([]);
            chosen.filters = [];
            chosen.tracksOnly = false;
            pictures = true;
            distBeside = null;
            tracks.pending = null;
            chosen.mode = 'all';
            filterPop.close(); basePicker.close(); popovers.slotMenu = null; popovers.memoKey = null;
            comparison.quietly(() => comparison.setBaseGroup(null));
            session.reset();
            slotsFrom.folder = null;
            comparison.quietly(() => comparison.setSlots(restoredSlots(deps.loadSlots() ?? [], path => listing.includes(path))));
            focus.key = null; focus.picked = false;
            const savedRecipe = deps.loadRecipe?.();
            steps.restore(isRecipeChain(savedRecipe) ? savedRecipe : null);
            if (savedRecipe !== undefined && savedRecipe !== null && !steps.edited()) { deps.saveRecipe?.(undefined); deps.announce(strings.stepRecipeWarning); }
            // The CSV picked last time comes back if it still reads (and matches these recordings by its own rules).
            attached.csv = null; attached.match = null; chosen.value = 'none'; chosen.group = rootPath && listing.some(path => path.replaceAll('\\', '/').slice(rootPath.length + 1).includes('/')) ? 'folder:1' : 'none';
            // A CSV the folder brings is the folder's own: it is not kept as the CSV picked last time, so it never
            // replaces the user's kept CSV nor attaches to the next folder opened.
            brought = csv;
            const picked = csv ?? deps.loadCsv?.();
            try { attached.csv = picked ? readDatasetCsv(new TextEncoder().encode(picked.text), picked.name) : null; } catch { attached.csv = null; deps.saveCsv?.(undefined); }
            screen.hidden = false;
            // A folder just opened keeps the table beside the tracks; the switch's Table widens it when asked.
            setMaximized(maximize);
            applyCsv(attached.csv, undefined, !csv);
            // The folder's session comes back; the headers say each file's channels, length and sample rate. Nothing is computed.
            askSession();
            probe(listing);
            table.setAttribute('tabindex', '0');
            table.focus?.();
        },
        isOpen: () => !screen.hidden && maximized,
        isListed: () => !screen.hidden,
        pickedFile: () => { const key = focus.picked ? listedFocus() : null; return !screen.hidden && key !== null ? byKey.get(key)?.filePath ?? null : null; },
        pickFile(filePath, line) {
            if (screen.hidden) return;
            if (focus.picked && focus.key && byKey.get(focus.key)?.filePath === filePath && (!line || line === focus.key || !shownRows.some(row => row.key === line))) return;
            const key = listedRows().find(row => row.key === line)?.key ?? shownRows.find(row => row.key === line)?.key ?? shownRows.find(row => row.filePath === filePath)?.key;
            if (key) focusRow(key);
        },
        fileNamed: name => fileNamed(rows, name),
        recordingAt: path => recordingAt(rows, path, filePath => headers.info.get(filePath)?.durationS),
        pickNamed(name, channel) {
            if (screen.hidden) return;
            const file = this.fileNamed(name);
            const of = shownRows.filter(row => row.filePath === file);
            const row = of.find(item => item.ch === channel + 1) ?? of[0];
            if (row) focusOn(row.key);
        },
        pickedLine: () => (!screen.hidden && focus.picked ? listedFocus() : null),
        pickHidden: () => !screen.hidden && focus.picked && listedFocus() === null,
        playTarget(hand) {
            if (!screen.hidden && hand && shownRows.some(row => row.filePath === hand)) return hand; // (Else, in the tile view, the picked tile's row, as the keys there take it.)
            const key = (deps.tileColumns?.() ?? null) !== null ? tileRows().picked ?? listedFocus() : atHand();
            return screen.hidden || !key || isCondition(key) ? null : fileOfKey(key);
        },
        playPicked(hand) {
            const filePath = this.playTarget(hand);
            if (filePath !== null && !under.play(filePath)) deps.play?.(filePath);
            return filePath !== null;
        },
        fileTitle,
        roleNames: () => [slots()[0] ?? picking.baseCondition(), ...slots().slice(1)].map(key => (key ? rowName(key) : null)), baseCondition: picking.baseCondition, baseMedian: baseField.median,
        under,
        setDistributionOnly: next => { if (!screen.hidden) setDistributionOnly(next); },
        distributionOnly: () => !screen.hidden && maximized && distributionOnly,
        picturesWanted: () => pictures,
        previewConditions: stop => conditions.preview(stop),
        distributionRefusal,
        openCompare() {
            if (screen.hidden || !hasCompared()) return false;
            openSlotted();
            return true;
        },
        setMaximized: next => { if (!screen.hidden) setMaximized(next); },
        distributionWith,
        hasFocus: () => !screen.hidden && screen.contains(document.activeElement),
        addFiles(paths) {
            const fresh = paths.filter(path => !listing.includes(path));
            if (!fresh.length) return;
            if (screen.hidden) { this.open(fresh, '', false); return; }
            listing = [...listing, ...fresh];
            rowsDirty = true;
            rowNotes.filesCame(fresh);
            // A new probe replaces one still running, so it asks again for every header not read yet.
            probe(listing);
            rebuild();
        },
        // With "tracks only" on, the rows follow the tracks.
        tracksChanged: () => { if (chosen.tracksOnly) rebuild(); else renderIfOpen(); },
        trackRemoved: filePath => redraw.batch(() => {
            tracks.tried = null;
            // (Every slot its channels hold: with one left, it would still be compared, with no track.)
            if (slotsOfFile(slots(), filePath).length) setSlots(withoutFile(slots(), filePath)); else renderIfOpen();
            // With 「比較中のみ」 on, the row leaves with its lane.
            if (chosen.tracksOnly) rebuild();
        }),
        notAdded: (files, full) => { picking.notAdded(files, full); }, waiting: picking.waiting, makeRoom: () => redraw.batch(() => { deps.announce(strings.looseTaken.replace('{n}', uiNumber(picking.makeRoom(), strings.uiLocale))); }),
        stepFailed,
        show(): void {
            screen.hidden = false;
            setMaximized(true);
        },
        handle(message): boolean {
            if (!message.type.startsWith('entry-')) return false;
            if (message.type === 'entry-calibration-changed') {
                const { filePath, calibrated } = message as Extract<EntryPublication, { type: 'entry-calibration-changed' }>;
                if (!listing.includes(filePath)) return true;
                // The calibration column says it at once (the file's header is as it was: not read again).
                if (calibrated !== undefined) headers.calibrated(filePath, calibrated);
                calibrations.set(filePath, calibrationEpoch(filePath) + 1);
                rowsDirty = true;
                resultsRedraw.schedule();
                return true;
            }
            if (message.type === 'entry-calibration-mark') {
                const { filePath, calibrated } = message as Extract<EntryPublication, { type: 'entry-calibration-mark' }>;
                if (!listing.includes(filePath)) return true;
                // Only the mark (#901): the calibration epoch stays, so no picture of the file is asked for again.
                headers.calibrated(filePath, calibrated);
                rowsDirty = true;
                resultsRedraw.schedule();
                return true;
            }
            if (message.type === 'entry-source-changed') {
                const { filePath } = message as Extract<EntryPublication, { type: 'entry-source-changed' }>;
                if (!listing.includes(filePath)) return true;
                // The file was written on disk: its header is read again (its rows stay as they were until it is in).
                sources.set(filePath, sourceEpoch(filePath) + 1);
                probe(listing);
                rowsDirty = true;
                resultsRedraw.schedule();
                return true;
            }
            if (message.type === 'entry-probe-result' || message.type === 'entry-probe-done') {
                const taken = headers.take(message as EntryProbePublication);
                if (taken === 'stale') return true;
                if (taken === 'done') { rebuild(); return true; }
                rowsDirty = true;
                resultsRedraw.schedule();
                return true;
            }
            if (message.type !== 'entry-conditions') return true;
            const publication = withCsvToAttach(message as Extract<EntryPublication, { type: 'entry-conditions' }>, brought !== undefined);
            // Only the latest asking's answer counts (a folder opened again meanwhile).
            if (!requests.answering('open', publication.requestId)) return true;
            requests.settle(publication.requestId);
            if (publication.recipe) steps.setStandard(publication.recipe);
            // At open the folder's session comes back; from then on, changes are saved.
            const loading = !session.loaded;
            if (loading) {
                comparison.quietly(() => applySession(publication.session, publication.csv));
                // A CSV kept by the webview alone (before sessions) goes to the host's store with the next save.
                if (!publication.csv && attached.csv) session.keepCsv(brought ?? deps.loadCsv?.() ?? undefined);
                showSlotted();
            }
            rebuild();
            // What the table settled on at open is what is stored: only a change after it is saved.
            if (loading) session.markLoaded();
            return true;
        },
        kept, batch: fn => redraw.batch(fn), opened: () => opening, leftOut: takenOut,
        compareData: () => compareData(),
        loaded: () => session.loaded,
        setSort: (column, descending) => filterPop.setSort(column, descending),
        ...createEntryOpened({
            comparison, slotsFrom, saveSlots: next => deps.saveSlots(next), setSlots, listAnew: group => choose({ ...defaultChoices(), value: chosen.value, ...(group ? { group: entryLines.pick(group) } : {}) }, true), rowKey: (path, channel = null) => rowKeyAt(rows, path, channel),
            openOn: operation => { const recipe = steps.current(); openSlotted(recipe ? recipeChain(recipe).find(node => node.operation === operation)?.id : undefined); },
        }),
        grouped: () => chosen.group !== 'none',
        trackRole(filePath) {
            const slot = roleSlot(slots(), filePath);
            return slot === undefined ? undefined : { slot, ch: channelOfRow(rowOf(slots()[slot])) };
        },
        looseTracks: () => picking.loose(), dropLoose: () => redraw.batch(() => { const files = picking.loose(); picking.drop(files); deps.announce(strings.looseTaken.replace('{n}', uiNumber(files.length, strings.uiLocale))); }),
        setTrackRole(named, slot, from) {
            const line = lineKey(named);
            // A comparison line's chip names its row (#1027: a channel row's key), so it moves that row; a track's
            // chip names its file, and moves the row trackRole shows (compare slots first).
            const filePath = subjectOf(line);
            const of = slots().find((key, at) => key && at === from && subjectOf(key) === filePath), own = of ?? (slots().includes(line) ? line : roleKey(slots(), filePath) ?? slots().find(key => key && subjectOf(key) === filePath));
            if (slot === null) {
                if (!own) return;
                deps.announce(strings.roleTaken.replace('{name}', () => rowName(own)));
                setSlots(own === of || (own === line && line !== filePath) ? withSlot(slots(), -1, own) : withoutFile(slots(), filePath));
                return;
            }
            // (A channel's row named by its key is that row, whichever of the recording's others has a role.)
            const exact = line !== filePath && rows.some(row => row.key === line) ? line : undefined;
            const key = exact ?? own ?? rows.find(row => row.filePath === filePath)?.key ?? lineKey(filePath);
            if (slots()[slot] === key) { if (slot === 0) setSlot(0, key); return; }
            setSlot(slot, key);
        },
        members: condition => entryLines.members(condition).map(row => ({ key: row.key, read: readable(row.filePath), channels: row.channels, rate: headers.info.get(row.filePath)?.sampleRate, seconds: headers.info.get(row.filePath)?.durationS })),
        // A member whose file could not be read is not asked for at a step (no picture of it can be had): baseLeft says it failed.
        basePaths: (comparePath, byGroup = false) => entryBase.resolve(comparePath, byGroup).members.filter(line => readable(fileOfKey(line))),
        channelCount: line => { const path = fileOfKey(line); const own = rows.filter(row => row.filePath === path); return own.length ? Math.max(...own.map(row => row.channels ?? 1)) : undefined; },
        baseLeft: (comparePath, byGroup) => {
            const base = entryBase.resolve(comparePath, byGroup);
            return [...base.fewer.map(path => ({ path, reason: 'no-channel' as const })), ...base.members.filter(line => !readable(fileOfKey(line))).map(path => ({ path, reason: 'failed' as const }))];
        },
        baseHeading: (comparePath, byGroup, set, drawn) => {
            const base = entryBase.resolve(comparePath, byGroup);
            return set ? base.heading(set, drawn === 'each' ? strings.entryBaseCount : drawn === 'mean' ? strings.entryBaseMean : undefined) : base.name;
        },
        stageChannel: (path, comparePath, byGroup = false) => entryBase.stageChannel(path, comparePath, byGroup),
        reportRow: (line, byGroup = false, against = null) => {
            // A slot's row key is that row (#1027); a file's path, its slot's row else its first.
            const path = fileOfKey(line);
            const row = (line !== path || isCondition(line) ? rowOf(line) : undefined) ?? entryBase.slotRowOf(path) ?? rows.find(item => item.filePath === path);
            const columns = attached.csv?.attributes ?? [], base = entryBase.resolve(against ?? line, byGroup);
            return {
                ...rowInfo(line), channel: entryBase.stageChannel(line, against ?? line, byGroup), base: base.definition, calibrations: headers.calibrations([line, ...base.members].map(fileOfKey)),
                cells: row ? [...columns.map(column => row.attributes?.[column] ?? ''), ...row.folders] : [],
            };
        },
        nameBelow: filePath => recordingKey(filePath, rootPath),
        conditionColumns,
        rowInfo: path => rowInfo(path),
        cost: paths => readCost(paths, path => headers.info.get(path)?.durationS),
        selection: () => ({
            // Over rows of several references: each value names its own (rowInfo), the heading none.
            value: valueLabel(chosen.value), group: chosen.group === 'none' ? strings.dsGroupNone : groupLabel(chosen.group),
            filters: chosen.filters.map(filter => chipText(filter)), excluded: excluded.size,
        }),
        openBatch: () => openBatch(),
        pickCsv: () => csvInput.click(),
        exportTable: () => actions['entry-export-csv'](screen),
        exportNotes: () => actions['entry-export-notes'](screen),
        narrowed, trendFiles: () => (narrowed() ?? rows.map(row => ({ file: row.filePath }))).map(own => own.file), tileRows, recording: filePath => { const row = rows.find(own => own.filePath === filePath); return row && tileOf(row); },
        valueColumn: () => chosen.value,
        tileTools(key) {
            const row = byKey.get(tileLine(lineKey(key)));
            const view = { mode: chosen.mode, playing: deps.playing?.() ?? null, slots: [picking.baseCondition() ?? slots()[0], ...slots().slice(1)], memo, colour: (path: string) => deps.recordingColor?.(path) };
            return !row ? '' : (chosen.mode === 'excluded' ? '' : markHtml(row, rowTaken(row, slots(), !!deps.shownTracks?.().has(row.filePath)), text) + leadHtml(row, view, true, text)) + toolsHtml(row, view, text);
        },
        pickRow: key => { if (byKey.has(key)) focusOn(lineKey(key)); },
        revealRow: key => { if (byKey.has(key)) focusRow(lineKey(key), true); },
        atFigure: createEntryAtFigure({ strings, baseSelect, listed: () => !screen.hidden, slots, baseCondition: picking.baseCondition, lines: () => (entryLines.lines() ?? shownRows).map(row => row.key), nameOf: rowName, replace: (slot, key) => picking.replace(slot, lineKey(key)) }),
        asksBase: () => entryBase.asked(),
        showCompared() {
            const compared = comparedKeys(slots());
            if (!compared.length) return;
            // The compared rows and their base: as a filter on the file column, which a chip shows and × takes off.
            const wanted = new Set(compared.flatMap(key => [...(isCondition(key) ? entryLines.members(key).map(row => row.filePath) : [fileOfKey(key)]), ...this.basePaths(key).map(fileOfKey)]));
            choose({ filters: [{ column: 'name', kind: 'values', values: [...new Set(rows.filter(row => wanted.has(row.filePath)).map(row => row.name))] }], mode: 'all', tracksOnly: false }, true);
        },
        recipes(compared) {
            const recipe = steps.current();
            return recipe ? { recipe, runRecipe: runRecipe(compared), failed: steps.failed() } : null;
        },
        snapshot: () => {
            // A table column's distribution, as the Figure drew it: its groups, their n and how many a selected range
            // takes are the picture's counts (the service's), its axis the picture's whole one.
            const seen = distFigure?.shown() ? distFigure.inspect() : null;
            const lanes = seen?.pictureId ? seen.lanes.flatMap(lane => (lane.bins ? [{ id: lane.id, bins: lane.bins }] : [])) : [];
            return {
                open: !screen.hidden && maximized, docked: !screen.hidden && !maximized, cols: Number(screen.dataset.cols ?? 0), rows: rows.length, visible: shownRows.length,
                slots: slots().slice(), focused: focus.key, value: chosen.value, group: chosen.group, filters: chosen.filters.map(filter => ({ ...filter })),
                sort: { ...chosen.sort }, excluded: [...excluded], memo: Object.fromEntries(memo), mode: chosen.mode, unmatched: notListedCount(leftOut()),
                csv: attached.csv?.name ?? null, playing: deps.playing?.() ?? null, visibleKeys: shownRows.slice(0, 200).map(row => row.key),
                dist: seen ? {
                    // (No group until its picture is drawn: `waiting` says so.)
                    groups: lanes.map(lane => ({ name: lane.id.slice(BINS_LANE_ID.length), n: lane.bins.n, inRange: lane.bins.nPicked ?? lane.bins.n })),
                    missing: 0, unit: 'recording', low: seen.whole?.[0] ?? 0, high: seen.whole?.[1] ?? 0, range: valueRange(), base: entryBase.groupName(),
                    strip: !maximized, figure: true, waiting: seen.waiting || !seen.pictureId, failure: seen.failure,
                } : null,
            };
        },
    };
}
