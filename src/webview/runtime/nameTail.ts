/**
 * How much of a recording's name stays in sight at its end when the place is narrow (the folder table's name, a
 * tile's caption): the part where names listed together differ (#943). Names of recordings by date and time
 * (fan_1500rpm_20260901_080000.wav, fan_1500rpm_20260902_080000.wav) share their end (_080000.wav): a fixed tail of
 * the last ten characters showed the same for each. The tail starts at the word (between separators) of the last
 * character where the names differ, so the date stays in sight; the head gives way first.
 */
import { graphemes } from '../../shared/utils/graphemes';

/** The least of a name kept at its end: the run number and the extension. */
export const NAME_TAIL = 10;
/** The most: a long word at the end gives way at its own start beyond it. */
const TAIL_MOST = 24;
const SEPARATOR = /^[_\-\s.]$/u;

/** How many characters (as seen) every one of `names` ends with: 0 for fewer than two different names. */
export function sharedEnd(names: Iterable<string>): number {
    let shared: string[] | null = null;
    let different = false;
    for (const name of names) {
        const characters = graphemes(name);
        if (shared === null) { shared = characters; continue; }
        if (!different && (characters.length !== shared.length || characters.some((character, index) => character !== shared?.[index]))) different = true;
        let same = 0;
        while (same < shared.length && same < characters.length && shared[shared.length - 1 - same] === characters[characters.length - 1 - same]) same++;
        shared = shared.slice(shared.length - same);
    }
    return different && shared ? shared.length : 0;
}

/** How many of `characters`' last characters stay in sight, beside names that all end with the same `shared` characters. */
export function tailLength(characters: readonly string[], shared: number): number {
    const lastDifferent = characters.length - shared - 1;
    if (lastDifferent < 0) return Math.min(characters.length, NAME_TAIL);
    let start = lastDifferent;
    while (start > 0 && !SEPARATOR.test(characters[start - 1])) start--;
    return Math.min(characters.length, Math.max(NAME_TAIL, Math.min(TAIL_MOST, characters.length - start)));
}
