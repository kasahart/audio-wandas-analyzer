/**
 * How much of a recording's name stays in sight at its end when the place is narrow (the folder table's name, a
 * tile's caption): the part where names listed together differ (#943). Names of recordings by date and time
 * (fan_1500rpm_20260901_080000.wav, fan_1500rpm_20260902_080000.wav) share their end (_080000.wav): a fixed tail of
 * the last ten characters showed the same for each. The tail starts at the word (between separators) of the last
 * character where the names differ, so the date stays in sight; the head gives way first.
 */
import { FOLDER_JOIN } from '../../../shared/dataset/recordingTitles';
import { graphemes } from '../../../shared/utils/graphemes';

/** The least of a name kept at its end: the run number and the extension. */
export const NAME_TAIL = 10;
/** The most: a long word at the end gives way at its own start beyond it. */
const TAIL_MOST = 24;
/** The least head a cut name keeps (shorter, the name is shown whole). */
export const HEAD_LEAST = 4;
const SEPARATOR = /^[_\-\s.]$/u;

/** The most of a name with its folder kept in sight, and of that folder's own end. */
const TITLE_MOST = 32;
const FOLDER_TAIL = 6;

/**
 * How many last characters of a name with its folder before it (line-A / fan-01.wav, recordingTitles.ts) stay in
 * sight: from the end of the outermost folder, which is what tells two such names apart. 0 for another name, and for
 * one too long to keep so.
 */
export function titleTail(characters: readonly string[]): number {
    const at = characters.findIndex((_, index) => characters.slice(index, index + FOLDER_JOIN.length).join('') === FOLDER_JOIN);
    if (at < 0) return 0;
    const tail = characters.length - Math.max(0, at - FOLDER_TAIL);
    return tail <= TITLE_MOST ? tail : 0;
}

/** Letters that are each a character as seen: ASCII, kana (not its combining marks), kanji and full-width forms. */
const SINGLE = /^[ -~\u3041-\u3096\u309B-\u30FF\u4E00-\u9FFF\uFF01-\uFF9D]*$/u;
/** Characters as seen (graphemes); most names need no segmenting, which a list of thousands would wait for. */
const charactersOf = (name: string): readonly string[] => (SINGLE.test(name) ? name.split('') : graphemes(name));

/** How many characters (as seen) every one of `names` ends with: 0 for fewer than two different names. */
export function sharedEnd(names: Iterable<string>): number {
    return sharedEndOf(Array.from(names, charactersOf));
}

function sharedEndOf(names: ReadonlyArray<readonly string[]>): number {
    let shared: readonly string[] | null = null;
    let different = false;
    for (const characters of names) {
        if (shared === null) { shared = characters; continue; }
        if (!different && (characters.length !== shared.length || characters.some((character, index) => character !== shared?.[index]))) different = true;
        let same = 0;
        while (same < shared.length && same < characters.length && shared[shared.length - 1 - same] === characters[characters.length - 1 - same]) same++;
        shared = shared.slice(shared.length - same);
    }
    return different && shared ? shared.length : 0;
}

/**
 * How many of `characters`' last characters stay in sight, beside names that all end with the same `shared` characters.
 * The word of the last difference when it fits (at most TAIL_MOST, and a head left to cut); else from that character
 * itself; else, where even that is too long (the names differ only far from their end) or leaves no head, the fixed
 * NAME_TAIL, whose head keeps the difference in sight as it did.
 */
export function tailLength(characters: readonly string[], shared: number): number {
    const length = characters.length;
    const titled = titleTail(characters);
    if (titled) return titled;
    const lastDifferent = length - shared - 1;
    const fits = (tail: number): boolean => tail <= TAIL_MOST && length - tail > HEAD_LEAST;
    if (lastDifferent >= 0) {
        let start = lastDifferent;
        while (start > 0 && !SEPARATOR.test(characters[start - 1])) start--;
        for (const tail of [length - start, length - lastDifferent]) if (fits(Math.max(NAME_TAIL, tail))) return Math.max(NAME_TAIL, tail);
    }
    return Math.min(length, NAME_TAIL);
}

/**
 * As tailLength, for a name too short to keep NAME_TAIL and a head: cut at its end it would read as every other one
 * ("fan-…" for fan-01.wav to fan-12.wav), so the word of the last difference and the shared end ("01.wav") stay in
 * sight and what stands before gives way. 0 where the names listed say nothing of where they differ, or no head is left.
 */
export function shortTailLength(characters: readonly string[], shared: number): number {
    if (shared <= 0) return 0;
    let start = characters.length - shared - 1;
    while (start > 0 && !SEPARATOR.test(characters[start - 1])) start--;
    return start > 0 ? characters.length - start : 0;
}

/** What names listed together share: how many characters every one ends with, and for the names whose tails read the same, how many they begin with. */
export interface ListedNames { shared: number; begun: ReadonlyMap<string, number> }
export const NO_NAMES: ListedNames = { shared: 0, begun: new Map() };

/** A beginning shorter than this is drawn: its ellipsis would take as much room. */
const BEGUN_LEAST = 4;

/**
 * Read once for a list, so each row is cut without looking at the others. Names whose tails (tailLength) differ are told
 * apart by them. Those that end in the same tail differ before it, and a head cut at its end shows only what they begin
 * with (section_00_…_anomaly_…, section_00_…_normal_…): what every one of them begins with gives way first (#1481).
 */
export function listedNames(names: Iterable<string>): ListedNames {
    const all = Array.from(new Set(names), charactersOf), shared = sharedEndOf(all);
    const byTail = new Map<string, { first: readonly string[]; same: number; several: boolean }>();
    for (const characters of all) {
        const tail = tailLength(characters, shared), key = characters.slice(characters.length - tail).join('');
        const group = byTail.get(key);
        if (!group) { byTail.set(key, { first: characters, same: characters.length - tail - 1, several: false }); continue; }
        let same = 0;
        // (Its last word stays, also of a name whose head another one goes on from: …_20260901_strong, …_20260901_noisy_strong.)
        while (same < group.same && characters[same] === group.first[same] && same < characters.length - tail - 1) same++;
        group.same = same;
        group.several = true;
    }
    const begun = new Map<string, number>();
    for (const [tail, { first, same, several }] of byTail) {
        let to = several ? same : 0;
        while (to > 0 && !SEPARATOR.test(first[to - 1])) to--;
        if (to >= BEGUN_LEAST) begun.set(tail, to);
    }
    return { shared, begun };
}

/** A listed name in three: what others begin with too (gives way first, may be empty), the head after it, cut at its end, and the tail. */
export function listedParts(name: string, listed: ListedNames): { begun: string; head: string; tail: string } {
    const characters = charactersOf(name), tail = tailLength(characters, listed.shared), cut = characters.length - tail;
    const ending = characters.slice(cut).join(''), from = Math.min(listed.begun.get(ending) ?? 0, cut);
    return { begun: characters.slice(0, from).join(''), head: characters.slice(from, cut).join(''), tail: ending };
}
