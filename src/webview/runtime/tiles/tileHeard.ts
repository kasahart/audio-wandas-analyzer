/**
 * What a tile's sound is of: the parts of the page's one frame that are listened through, else the time shown.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import type { PictureGestures } from '../../screens/pictureFrame';
import type { ComparisonState } from '../../state/comparison';
import type { BandClip, BandClipAsk, HeardBand, ListenBand } from '../playback/bandAudio';
import { endMargin, LEAST_HEARD_SECONDS } from '../playback/playback';
import type { ListenBandState } from '../playback/listenBand';
import type { LoopRegion } from '../common/types';
import type { TileEnds } from './tileRanges';

/**
 * The page's one frame (the region and the band ▶ plays through) as the tiles have it: every tile shows it at the same
 * time of its own recording as Tracks does (a recording moved in time there is moved here too), and plays it alone.
 */
export interface TileFrame {
    /** How far a recording is moved on the tracks' shared time (s). */
    offsetOf(filePath: string): number;
    /** The region in a recording's own seconds; null: none is placed. */
    region(filePath: string): { start: number; end: number } | null;
    band(): ListenBand | null;
    /** The parts of it listened through: null where none is placed, or it is switched off. */
    heardRegion(filePath: string): { start: number; end: number } | null;
    /** (Of a recording about to sound, or sounding: listenBand.ts heardOn.) */
    heardBand(filePath: string): HeardBand | null;
    /** Places it as a drag on that recording's tile gives it; null: that part stays as it is. */
    place(filePath: string, region: { start: number; end: number } | null, band: readonly [number, number] | null): void;
    /** A press on a tile, with the frequency of the sound it began, null where it began none (playback/bandMissed.ts); returns how to take back what it said. */
    pressed(hz: number | null): () => void;
    /** Takes the region away (the band stays), as a click outside it does; returns how to put it back. */
    lift(): () => void;
    /** A recording's stretch through the band (bandAudio.ts). */
    clip(ask: BandClipAsk): Promise<BandClip>;
    paint: PictureGestures['paint'];
}

export interface TileFrameDeps {
    /** How far a recording is moved on the tracks' shared time (s). */
    offsetOf(filePath: string): number;
    comparison: Pick<ComparisonState, 'region' | 'setRegion'>;
    band: Pick<ListenBandState, 'now' | 'heardOn' | 'pick'>;
    /** The region's switch (regionInView.ts). */
    regionOff(): boolean;
    clip: TileFrame['clip'];
    paint: TileFrame['paint'];
    pressed: TileFrame['pressed'];
    redraw(): void;
}

/** The page's frame, whose region is on the tracks' shared time, in each recording's own seconds. */
export function createTileFrame(deps: TileFrameDeps): TileFrame {
    const { comparison, band } = deps;
    const inFile = (filePath: string, region: LoopRegion | null): LoopRegion | null => {
        const at = deps.offsetOf(filePath);
        return region && { start: region.start - at, end: region.end - at };
    };
    return {
        offsetOf: filePath => deps.offsetOf(filePath),
        region: filePath => inFile(filePath, comparison.region()),
        band: () => band.now(),
        heardRegion: filePath => inFile(filePath, deps.regionOff() ? null : comparison.region()),
        heardBand: filePath => band.heardOn(filePath),
        place(filePath, region, hz) {
            const at = deps.offsetOf(filePath);
            if (region) comparison.setRegion({ start: region.start + at, end: region.end + at });
            if (hz) band.pick(hz);
            deps.redraw();
        },
        lift() {
            const was = comparison.region();
            comparison.setRegion(null);
            deps.redraw();
            return () => { comparison.setRegion(was); deps.redraw(); };
        },
        clip: deps.clip,
        pressed: deps.pressed,
        paint: deps.paint,
    };
}

interface Heard { filePath: string; name: string }

export interface TileHeardDeps<Row extends Heard> {
    strings: Pick<UiStrings, 'nothingInFrame' | 'tilesNothingShown'>;
    frame: TileFrame | undefined;
    /** A recording's length (s); null: not known. */
    lengthOf(this: void, row: Row): number | null;
    /** The range typed for all tiles' time where one is drawn; null: none, or this row is not among the tiles. */
    typed(this: void, row: Row): TileEnds;
    /** The longest recording shown (s). */
    longest(this: void): number | null;
}

export function createTileHeard<Row extends Heard>({ strings, frame, lengthOf, typed, longest }: TileHeardDeps<Row>) {
    /** The band a tile is heard through. */
    const bandOf = (row: Row): HeardBand | null => frame?.heardBand(row.filePath) ?? null;

    /**
     * The time a tile's sound plays: the page's frame where one is listened through, else the range typed for all tiles
     * where one is drawn (its blank end the screen's own), else the whole recording (null). 'none': the recording ends
     * before that range begins.
     */
    const shownSpan = (row: Row): readonly [number, number | null] | 'none' | null => {
        const seconds = lengthOf(row);
        // The frame's stretch alone, where there is one: whatever time the tiles are shown over (as a track plays it).
        const region = frame?.heardRegion(row.filePath) ?? null;
        if (region) {
            if (region.end <= 0 || (seconds !== null && region.start >= seconds)) return 'none';
            return [Math.max(0, region.start), seconds === null || region.end < seconds ? region.end : null];
        }
        const ends = typed(row);
        if (!ends) return null;
        // A blank end is the screen's (0, the longest recording); with no tile to say it, the recording's own.
        const whole = longest() ?? seconds;
        const start = ends[0] ?? 0;
        const end = ends[1] ?? whole;
        // (Before anything else: a start at or past the recording's end leaves none of it to play.)
        if (seconds !== null && start >= seconds) return 'none';
        if (end !== null && end <= start) return null;
        // An end at or past the recording's own end: it plays to its end (its own end is the sound's end).
        return [start, end !== null && (seconds === null || end < seconds) ? end : null];
    };
    /** Whether what is played of the recording has a sound at that second of it; null: its length is not known yet. */
    const hasSoundAt = (row: Row, at: number): boolean | null => {
        const seconds = lengthOf(row), span = shownSpan(row);
        if (span === 'none') return false;
        if (seconds === null) return null;
        // (Within a rounding of its first second counts as in it; its last moments are too short to be heard.)
        return at >= (span?.[0] ?? 0) - 1e-6 && at < (span?.[1] ?? seconds - endMargin(seconds));
    };
    /** Whether less than LEAST_HEARD_SECONDS of what is played is left from there (hasSoundAt is true). */
    const littleAt = (row: Row, at: number): boolean => {
        const seconds = lengthOf(row), span = shownSpan(row), end = span === 'none' ? null : span?.[1] ?? seconds;
        return end !== null && end - at < LEAST_HEARD_SECONDS - 1e-6;
    };
    /** What a tile's sound is of, as set: neither a recording's length found out later nor another tile's picture changes it. */
    const shownKey = (row: Row): string => JSON.stringify([frame?.heardRegion(row.filePath) ?? typed(row), bandOf(row)]);
    const nothingShown = (row: Row): string => (frame?.heardRegion(row.filePath) ? strings.nothingInFrame : strings.tilesNothingShown).replace('{name}', () => row.name);
    return { bandOf, shownSpan, shownKey, hasSoundAt, littleAt, nothingShown };
}
