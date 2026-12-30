/**
 * The comparison's lines and the recordings they are of. A line is a recording's, or a condition's: several recordings
 * drawn as one, their mean (docs/design-spec.md D11). The answers are asked a recording at a time, whichever line it is of; where
 * nothing is laid over (images, a lane each, sounds, a trigger's events) a condition is its recordings, in its colour.
 */
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import { ROLE_COLORS } from '../../../shared/gui/roleColors';
import type { StageTrack } from './trackStagePainter';

export interface ComparedSets {
    /** Every recording of the lines, each once: a line's own, and the conditions' that could be read, in their condition's colour. */
    recordings: StageTrack[];
    /** Whether a line is a condition. */
    isSet(line: string | null): boolean;
    /** The recordings of a line that can be asked for: its own, or its condition's. */
    of(line: string): readonly string[];
    /** Those a condition is declared with: the ones that could not be read too (the figure service counts them as failed). */
    declared(line: string): readonly string[];
    unread: ReadonlySet<string>;
    /** The recordings that are here for a condition alone. */
    added: ReadonlySet<string>;
    /**
     * The recordings drawn a lane each where nothing is laid over, in the lanes' order: those on screen and, with a condition
     * compared, those of its base first, in the base's colour (docs/display-rules/R06.md). A lone recording's base group is
     * drawn as its median alone: it adds none.
     */
    withBase(onScreen: readonly StageTrack[], base: readonly string[]): StageTrack[];
    /** Of the condition with the most recordings, how many can be asked for and how many it is declared with. */
    most: { count: number; declared: number };
}

export function comparedSets(lines: readonly StageTrack[]): ComparedSets {
    const byLine = new Map(lines.flatMap(line => (line.members ? [[line.key, line.members] as const] : [])));
    const readOf = (line: string): string[] | undefined => byLine.get(line)?.filter(member => member.read).map(member => member.key);
    const recordings = lines.filter(line => !line.members), known = new Set(recordings.map(track => track.key)), added = new Set<string>();
    for (const line of lines) for (const key of readOf(line.key) ?? []) {
        if (known.has(key)) continue;
        known.add(key);
        added.add(key);
        recordings.push({ key, filePath: fileOfKey(key), color: line.color });
    }
    const sets = [...byLine.values()];
    return {
        recordings, added,
        isSet: line => line !== null && byLine.has(line),
        of: line => readOf(line) ?? [line],
        declared: line => byLine.get(line)?.map(member => member.key) ?? [line],
        unread: new Set(sets.flatMap(members => members.filter(member => !member.read).map(member => member.key))),
        withBase: (onScreen, base) => [
            ...(sets.length ? base.filter(key => !onScreen.some(track => track.key === key)).map(key => ({ key, filePath: fileOfKey(key), color: ROLE_COLORS[0] })) : []), ...onScreen,
        ],
        most: { count: Math.max(0, ...sets.map(members => members.filter(member => member.read).length)), declared: Math.max(0, ...sets.map(members => members.length)) },
    };
}
