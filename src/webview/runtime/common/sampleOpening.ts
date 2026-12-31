import type { SampleOpeningMessage } from '../../../shared/samples/sampleOpeningMessage';

/**
 * A sample set the user just opened shows what it was made to show (samples/sampleSet.ts SampleOpening): its tracks,
 * the cursor spectrum, the cursor where it shows, harmonic lines, a reference, the table's order and a comparison. The
 * page does it with the same setters the controls use, step by step as each thing it needs arrives (the tracks'
 * analyses, the table's stored session, the cursor spectrum's picture), and only once: a newer opening of a folder,
 * or the user's own press, key or wheel, ends what is left of it, and so does a minute without getting there once its
 * tracks are in (a set that could not open must not change the view long after).
 */
export interface SampleOpeningDeps {
    /** Shows these files as the tracks, in place of those shown before (each analysed if it is not yet). */
    showFiles(filePaths: readonly string[]): void;
    /** The track of a file once its analysis is in: its id and channels; 'failed' where it failed; undefined while it is coming. */
    track(filePath: string): { id: string; channels: number } | 'failed' | undefined;
    /**
     * Whether a track the page no longer asks for is still shown: the tracks shown before the set leave only when the
     * host's answer comes. (A track the page asks for besides the set's, such as a slot the folder's session brings
     * back, is not one of them.)
     */
    oldTracksShown(): boolean;
    /** Opens the cursor spectrum (as its ▴). */
    openSpectrum(): void;
    /** Makes the track's first channel the transfer function's reference (as its ◎ does when it is not one). */
    setReference(trackId: string): void;
    /** Moves the cursor to this time (s from the tracks' start), as a click on a lane does. */
    moveCursor(seconds: number): void;
    /**
     * Draws harmonic lines from the peak mark nearest `nearHz` on the track's first channel in the cursor spectrum's
     * picture: 'drawn', 'waiting' while that picture has not come, 'none' where no mark is near.
     */
    harmonicsNear(trackId: string, nearHz: number): 'drawn' | 'waiting' | 'none';
    /** Whether the table has settled on the folder just opened (its stored session came back): what is set before that is overwritten. */
    tableReady(): boolean;
    /** Sorts the table by the value it shows, highest first (as the value column's ▾ → descending). */
    sortByValue(): void;
    /** Shows every recording's picture, by name, with `basePath` as the base and nothing compared. */
    openPictures(basePath: string): void;
    /** Puts `basePath` in slot 0 and `comparedPath` in slot 1 alone, and opens the comparison on the chain's step of `operation` (its first step where the chain has none). */
    compare(basePath: string, comparedPath: string, operation: string): void;
    /** Groups by the beginning of the names, takes the group `base` as the base and compares the groups `compared`, on the chain's step of `operation`. */
    compareGroups(base: string, compared: readonly string[], operation: string): void;
    /** Where the user's own input is listened for. */
    events: Pick<Document, 'addEventListener' | 'removeEventListener'>;
    /** The opening showed all it set out to: the set's note, which says what is on screen, holds from now on. */
    shown?(message: SampleOpeningMessage): void;
    now(): number;
}

/**
 * How long an opening may wait, once its tracks are in, for what it still needs (the cursor spectrum's picture) before
 * it gives up (ms). Waiting for the tracks themselves is not counted: on a first visit to the browser version Python
 * is still being fetched, which can take longer; a user's own input or another folder ends that wait.
 */
export const SAMPLE_OPENING_GIVE_UP_MS = 60_000;

export interface SampleOpening {
    /** Starts showing what `message` asks for, ending an opening still on its way. */
    begin(message: SampleOpeningMessage): void;
    /** Does what can be done now that something arrived (an analysis, a picture). */
    progress(): void;
    /** Ends what is left of the opening (another folder, the user's own input). */
    cancel(): void;
    /** Whether an opening is on its way (for tests). */
    pending(): boolean;
}

export function createSampleOpening(deps: SampleOpeningDeps): SampleOpening {
    let opening: { message: SampleOpeningMessage; step: 'tracks' | 'table' | 'harmonics'; since: number } | null = null;
    // Only a person's own press, key or wheel ends it: the page's own events (isTrusted false) do not.
    const userInput = (event: Event): void => { if (event.isTrusted) cancel(); };
    const INPUTS = ['pointerdown', 'keydown', 'wheel'] as const;
    function listen(on: boolean): void {
        for (const type of INPUTS) {
            if (on) deps.events.addEventListener(type, userInput, true);
            else deps.events.removeEventListener(type, userInput, true);
        }
    }
    /** The track a file is shown as, once its analysis is in and it has a channel. */
    function idOf(filePath: string): string | undefined {
        const track = deps.track(filePath);
        return track && track !== 'failed' && track.channels > 0 ? track.id : undefined;
    }
    /** Ends the opening: `done` when it showed all it set out to, and the set's note may say so. */
    function end(done: boolean): void {
        if (!opening) return;
        const { message } = opening;
        opening = null;
        listen(false);
        if (done) deps.shown?.(message);
    }
    const cancel = (): void => end(false);
    const finish = (): void => end(true);
    function progress(): void {
        if (!opening) return;
        const { message } = opening;
        if (message.tour) {
            // The pictures need no track: they and what to do with them are there while Python still starts.
            if (!deps.tableReady()) return;
            deps.openPictures(message.tour.basePath);
            finish();
            return;
        }
        // An order of the table and a comparison need no track either: the comparison says itself what it still reads.
        if ((message.compare || message.groups) && !message.spectrum && !message.harmonics && message.reference === undefined && message.cursorSeconds === undefined) opening.step = 'table';
        if (opening.step !== 'tracks' && deps.now() - opening.since > SAMPLE_OPENING_GIVE_UP_MS) { cancel(); return; }
        if (opening.step === 'tracks') {
            const tracks = message.tracks.map(path => deps.track(path));
            // A track that failed leaves the view as it is: what the set shows needs them all.
            if (tracks.includes('failed')) { cancel(); return; }
            if (tracks.some(track => track === undefined)) return;
            // The tracks shown before must have left too: the cursor's time is measured on the tracks shown.
            if (deps.oldTracksShown()) return;
            opening.since = deps.now();
            if (message.spectrum) deps.openSpectrum();
            const reference = message.reference !== undefined ? idOf(message.reference) : undefined;
            if (reference !== undefined) deps.setReference(reference);
            if (message.cursorSeconds !== undefined) deps.moveCursor(message.cursorSeconds);
            opening.step = 'table';
        }
        if (opening.step === 'table') {
            if (message.sortByValue || message.compare || message.groups) {
                if (!deps.tableReady()) return;
                if (message.sortByValue) deps.sortByValue();
                if (message.compare) deps.compare(message.compare.basePath, message.compare.comparedPath, message.compare.operation);
                if (message.groups) deps.compareGroups(message.groups.base, message.groups.compared, message.groups.operation);
            }
            if (!message.harmonics) { finish(); return; }
            opening.step = 'harmonics';
        }
        const harmonics = message.harmonics;
        const trackId = harmonics ? idOf(harmonics.filePath) : undefined;
        if (!harmonics || trackId === undefined) { cancel(); return; }
        const drawn = deps.harmonicsNear(trackId, harmonics.nearHz);
        if (drawn === 'drawn') finish();
        else if (drawn === 'none') cancel();
    }
    return {
        begin(message) {
            // A newer opening takes the place of one on its way.
            if (opening) { opening = null; listen(false); }
            opening = { message, step: 'tracks', since: deps.now() };
            listen(true);
            // A set with no first tracks (the maintenance set: calibrating comes first) leaves the tracks as they are.
            if (message.tracks.length) deps.showFiles(message.tracks);
            progress();
        },
        progress,
        cancel,
        pending: () => opening !== null,
    };
}
