/**
 * Where the recordings of the distribution alone are seen (R4): at their values (screens/distributionFigure.ts), or,
 * where their pictures do not stand there, in the row under it (distributionRow.ts). It says which, writes the line
 * over the distribution, and ties the row to the table's chosen row and to the sound.
 */
import type { RowsShown } from '../../screens/distributionFigure';
import { uiNumber } from '../../../shared/utils/format';
import { inValueRange, type ValueRange } from '../../../shared/dataset/datasetTable';
import type { ThumbPlace, ThumbRow } from '../common/rowThumbs';
import { leavesIn, leftOutPast } from './distributionGroups';
import { createDistributionRow, type DistributionRow, type DistributionRowDeps, type LeafGroup, type LeafSize } from './distributionRow';

/** The sound of the row: a recording played whole, or from a part (0–1) of its time, and stopped as the row leaves it; what plays so (its file), and at which part. */
export interface RowSound { touchPlays(): boolean; play(row: ThumbRow, part?: number): void; stop(): void; playing(): string | null; part(): number | null }

export interface DistributionUnderDeps extends Omit<DistributionRowDeps, 'pictures' | 'left' | 'chosen' | 'pressed' | 'outside' | 'refused'> {
    /** Whether the distribution stands alone and its recordings are asked for as pictures. */
    asked(): boolean;
    /** The pictures never stand at their values (the Web version). */
    always: boolean;
    recording(key: string): ThumbRow | null;
    /** The pictures of the row are others: they are handed to the tile panel. */
    placed(): void;
    /** The row is there, or no longer: the distribution is laid out again. */
    changed(): void;
    /** The line over the distribution is another. */
    noted(): void;
    /** The range of the value drawn that the table is narrowed to; null: none is. */
    range(): ValueRange | null;
    /** What takes that range off: offered while the person is told that it leaves no recording where they went. */
    unfilter: HTMLElement;
    announce(text: string): void;
    /** The table goes to a recording, as one it was put on by the keys. */
    choose(key: string): void;
    sound: RowSound | undefined;
    /** The file that plays as a track. */
    playing(): string | null;
}

export interface DistributionUnder {
    row: DistributionRow;
    /** Whether the recordings are leafed through in the row. */
    shown(): boolean;
    /** The recording in the middle of the row; null: there is none. */
    at(): string | null;
    shownAs(shown: RowsShown): void;
    /** Shows the row of the recordings drawn that the range leaves (DistributionRow.show). */
    show(drawn: readonly LeafGroup[], chosen: string | null, size: LeafSize): void;
    /** A key's step along the row; past the last recording the range leaves, where it left out others, it says so. */
    step(by: number): void;
    /** The range is another, or off: what was said of it goes. */
    ranged(): void;
    /** The line over the distribution: what a press does, and how its recordings are shown and why. */
    words(): string[];
    /** The elements of pictures as the tile panel takes them. */
    places(items: Parameters<DistributionRowDeps['pictures']>[0]): ThumbPlace[];
    pictures(): readonly ThumbPlace[];
    /** Plays the recording in the middle; false: it is not `filePath`, or it plays already (its ▶ then stops it). */
    play(filePath: string): boolean;
    /** What plays went on or stopped: its line in the picture follows. It came to its end: the next of the row plays. */
    soundMoved(): void;
    soundEnded(key: string): void;
}

export function createDistributionUnder(deps: DistributionUnderDeps): DistributionUnder {
    const { strings, sound } = deps;
    let now: RowsShown = { as: 'counts', inView: 0 };
    /** The pictures do not stand at their values: too many in view, or too close together. */
    let crowded = false;
    let pictures: ThumbPlace[] = [];
    /** The recordings of the distribution, those the range leaves out too. */
    let all: readonly LeafGroup[] = [];
    const shown = (): boolean => deps.asked() && (deps.always || crowded);
    const at = (): string | null => (shown() ? row.at() : null);
    const places: DistributionUnder['places'] = items => items.flatMap(({ row: key, host, size }) => {
        const own = deps.recording(key);
        if (own) host.dataset.filePath = own.filePath;
        return own ? [{ row: own, host, size }] : [];
    });
    /** The range that leaves no recording where the person went, as text; null: nothing is said of it. */
    let refused: string | null = null;
    const rangeNow = (): string => JSON.stringify(deps.range());
    function refuse(now: boolean): void {
        const next = now ? rangeNow() : null;
        if (next === refused) return;
        refused = next;
        deps.unfilter.hidden = !now;
        if (now) deps.announce(strings.dsDistOutside);
        deps.noted();
    }
    const row = createDistributionRow({
        ...deps,
        outside(value) { const range = deps.range(); return !!range && !inValueRange(value, range); },
        refused: refuse,
        pictures: items => { pictures = places(items); deps.placed(); },
        left: () => sound?.stop(),
        chosen(key, next) {
            deps.choose(key);
            const own = deps.recording(key);
            if (own && sound && (next || sound.touchPlays()) && sound.playing() !== own.filePath) sound.play(own);
        },
        pressed(key, part) { const own = deps.recording(key); if (own && sound?.touchPlays()) sound.play(own, part); },
    });
    return {
        row, shown, at, places,
        shownAs(next) {
            now = next;
            // (With none in view there is nothing to tell it by: it stays as it was.)
            const more = next.as !== 'pictures' && (next.why !== undefined || crowded);
            if (more !== crowded) { crowded = more; deps.changed(); }
            deps.noted();
        },
        show(drawn, chosen, size) { all = drawn; row.show(leavesIn(all, deps.range()), chosen, size); },
        step(by) {
            const before = row.at();
            row.step(by);
            if (row.at() === before && leftOutPast(all, deps.range(), before, by)) refuse(true);
        },
        ranged() { if (refused !== null && (refused !== rangeNow() || !shown())) refuse(false); },
        words() {
            if (refused !== null) return [strings.dsDistOutside];
            const drawn = now.as === 'dots' ? strings.dsDistAsDots : strings.dsDistAsCounts;
            const why = now.why === 'many' ? strings.dsDistMany.replace('{n}', uiNumber(now.inView, strings.uiLocale)) : now.why === 'close' ? strings.dsDistClose : '';
            return [shown() ? strings.dsDistLeaf : now.as === 'dots' ? strings.dsDistDots : '', now.as === 'pictures' ? strings.dsDistPictures : why.replace('{as}', drawn)];
        },
        pictures: () => pictures,
        play(filePath) {
            const key = at(), own = key === null ? null : deps.recording(key);
            if (!own || !sound || own.filePath !== filePath || deps.playing() === filePath || sound.playing() === filePath) return false;
            sound.play(own);
            return true;
        },
        soundMoved() {
            const key = at(), part = sound?.part() ?? null;
            row.sounding(key !== null && part !== null && sound?.playing() === deps.recording(key)?.filePath ? { key, part } : null);
        },
        soundEnded(key) { if (at() === key) row.step(1, true); },
    };
}
