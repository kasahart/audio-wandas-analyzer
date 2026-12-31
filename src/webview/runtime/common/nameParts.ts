/**
 * The parts of a recording's name that tell it from the others shown with it, for a place too narrow for the whole
 * name (a track's header, a role in the bottom bar): kept, while what stands between them gives way.
 */
import { FOLDER_JOIN } from '../../../shared/dataset/recordingTitles';
import { graphemes } from '../../../shared/utils/graphemes';

/** How many of a name's last characters (before its extension) stay in sight where nothing else tells it from the others: the run number. */
export const NAME_END = 6;

/** A character a name's parts are joined with: a part of a name kept in sight is cut at them where it can be. */
const NAME_SEPARATOR = /^[_\-\s.]$/u;
/** A word longer than this keeps only the characters around where names differ, not its end. */
const PART_REACH = 8;
/** A part kept for a difference that is not near a separator: characters kept before it, and from it on. */
const PART_BEFORE = 2;
const PART_AFTER = 4;
/** A word inside a name (not its last) keeps at least this many of its last characters: room is short. */
const PART_INNER = 4;
/** A gap between kept parts this short is drawn: its ellipsis would take as much room. */
const GAP_DRAWN = 2;

/**
 * The names of the tracks shown, which each header's name is told apart from: made once for all of them, so each name
 * is split into its characters once however many tracks there are (#1218).
 */
export interface ShownNames {
    names: ReadonlySet<string>;
    /** Each name without its extension: its characters, and the names that have it. */
    stems: ReadonlyMap<string, { characters: readonly string[]; names: ReadonlySet<string> }>;
}

export function shownNames(names: readonly string[]): ShownNames {
    const stems = new Map<string, { characters: readonly string[]; names: Set<string> }>();
    for (const name of new Set(names)) {
        const stem = stemOf(name), same = stems.get(stem);
        if (same) same.names.add(name);
        else stems.set(stem, { characters: graphemes(stem), names: new Set([name]) });
    }
    return { names: new Set(names), stems };
}

/** One run of a header's name: kept (always drawn whole) or not (it gives way to an ellipsis first). */
interface NamePart { from: number; to: number; kept: boolean }

/**
 * Which parts of `characters` (a name without its extension) its header keeps in sight, given `others` (the names
 * of the other tracks shown). Alone, or beside only names the same as its own, a name keeps its last NAME_END
 * characters: the run number (#841). Beside other names, it keeps, for each other name, the part where the two
 * first differ: so L1_20260901_080000 beside L1_20260902_080000 keeps …0901…, not …080000, which both have (#943),
 * and a set of two microphones by two runs (Mic1_…_run001, Mic2_…_run002) keeps both Mic1 and run001. A kept part is
 * the end of the word (between separators) the difference is in, from the difference on and at least PART_INNER
 * characters of it: 20260901 against 20260902 keeps 0901, Mic1 against Mic2 keeps Mic1. Each part is short, so the
 * parts of a name that differs two ways (a date and a run number) fit the header together.
 */
function nameParts(characters: readonly string[], others: Iterable<readonly string[]>, lastWord: number): NamePart[] {
    const length = characters.length;
    const separator = characters.map(character => NAME_SEPARATOR.test(character));
    /** The ways a name was found to differ: another name that differs the same way keeps the same parts. */
    const seen = new Set<number>();
    const keep = new Array<boolean>(length).fill(false);
    const mark = (from: number, to: number): void => { for (let index = Math.max(0, from); index < Math.min(length, to); index++) keep[index] = true; };
    let compared = false;
    for (const other of others) {
        let at = 0;
        while (at < length && at < other.length && characters[at] === other[at]) at++;
        if (at === length && other.length === length) continue;
        compared = true;
        let back = 0;
        while (back < length && back < other.length && characters[length - 1 - back] === other[other.length - 1 - back]) back++;
        // A name the other one starts with differs where it ends: its last word is what tells it.
        if (at >= length) at = length - 1;
        // Where this name has a separator, the difference is in a word next to it: the word after it when the other
        // name ends there (…_080000_filtered against …_080000), the word before it when the other one goes on with that
        // word (Mic1_ against Mic10_), and the word before it with the separator when the other one has another
        // separator there (L1_… against L1-…).
        const ended = at >= other.length, otherSeparator = separator[at] && !ended && NAME_SEPARATOR.test(other[at]);
        const way = (at * (length + 1) + back) * 3 + (ended ? 2 : otherSeparator ? 1 : 0);
        if (seen.has(way)) continue;
        seen.add(way);
        let withSeparator = false;
        if (separator[at]) {
            if (ended) { while (at < length - 1 && separator[at]) at++; }
            else if (at > 0) { withSeparator = otherSeparator; at--; }
        }
        // The word the difference is in, between separators (or the name's ends).
        let to = at + 1;
        while (to < length && !separator[to]) to++;
        let from = at;
        while (from > 0 && !separator[from - 1]) from--;
        // A long word (MicFrontLeft20260901080000) keeps only the characters around the difference, inside the word.
        // Another keeps its end from the difference on, at least PART_INNER characters of it (`lastWord` for the
        // name's last word, the run number): the day of a date (0901), the month and day (0801) where the month differs.
        if (to - from > PART_REACH) mark(Math.max(from, at - PART_BEFORE), Math.min(to, at + PART_AFTER));
        else mark(Math.max(from, Math.min(at, to - (to === length ? lastWord : PART_INNER))), to);
        if (withSeparator) mark(at + 1, at + 2);
        // Where the two differ last, after the first difference's word (a speed and a date: fan_1500rpm_20260901
        // against fan_3000rpm_20260914): that word's part too, or the date would give way and the two read alike.
        let last = length - 1 - back;
        while (last > to && separator[last]) last--;
        if (last > to) {
            let lastTo = last + 1;
            while (lastTo < length && !separator[lastTo]) lastTo++;
            let lastFrom = last;
            while (lastFrom > 0 && !separator[lastFrom - 1]) lastFrom--;
            if (lastTo - lastFrom > PART_REACH) mark(Math.max(lastFrom, last - PART_BEFORE), Math.min(lastTo, last + PART_AFTER));
            else mark(Math.max(lastFrom, Math.min(last, lastTo - (lastTo === length ? lastWord : PART_INNER))), lastTo);
        }
    }
    // A name with its folder (line-A / fan-01) is told by the folder; its own end, the run number, stays too.
    if (!compared || characters.join('').includes(FOLDER_JOIN)) mark(length - NAME_END, length);
    const parts: NamePart[] = [];
    for (let index = 0; index < length; index++) {
        const last = parts.at(-1);
        if (last && last.kept === keep[index]) last.to = index + 1;
        else parts.push({ from: index, to: index + 1, kept: keep[index] });
    }
    // A short gap between two kept parts is drawn: its ellipsis would take as much room. At a name's start or end,
    // where an ellipsis says that more of it is there, only a single character is.
    const joined: NamePart[] = [];
    parts.forEach((part, index) => {
        const last = joined.at(-1);
        const inside = index > 0 && index < parts.length - 1;
        if (!part.kept && part.to - part.from <= (inside ? GAP_DRAWN : 1)) part.kept = true;
        if (last && last.kept && part.kept) last.to = part.to;
        else joined.push(part);
    });
    return joined;
}

function stemOf(fileName: string): string {
    const dot = fileName.lastIndexOf('.');
    return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/** A name as the runs it is drawn in, beside the names shown with it (its own among them or not). */
export interface NameRuns {
    /** The name without its extension, in characters as seen (graphemes), so a cut never splits a surrogate pair or a base from its combining mark (a macOS name in NFD: カ + ゙): the runs are separate boxes that would not join again. */
    characters: readonly string[];
    /** Kept: a part that tells the name from the others. Between them, what gives way. */
    runs: Array<{ text: string; kept: boolean }>;
    extension: string;
    /** Another name shown differs in its extension only (a recording and its .wdf): the runs hold the extension, kept. */
    byExtension: boolean;
    /** Another name is shown. */
    besides: boolean;
}

/** `lastWord`: the least kept of a name's last word (the run number) where the difference is in it. */
export function nameRuns(fileName: string, shown: ShownNames, lastWord = NAME_END): NameRuns {
    const stem = stemOf(fileName);
    const extension = fileName.slice(stem.length);
    const own = shown.stems.get(stem);
    const characters = own?.characters ?? graphemes(stem);
    const besides = (names: ReadonlySet<string>): boolean => names.size > (names.has(fileName) ? 1 : 0);
    const byExtension = !!own && besides(own.names);
    const parts = nameParts(characters, [...shown.stems.values()].map(other => other.characters), lastWord);
    const runs = parts.map(part => ({ text: characters.slice(part.from, part.to).join(''), kept: part.kept }));
    if (byExtension) {
        const last = runs.at(-1);
        if (last?.kept) last.text += extension;
        else runs.push({ text: extension, kept: true });
    }
    return { characters, runs, extension, byExtension, besides: besides(shown.names) };
}
