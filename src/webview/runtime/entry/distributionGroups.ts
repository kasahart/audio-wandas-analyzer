/** The recordings of the distribution by group: what its lanes show and how high they are, and what the row under it goes along (R4). */
import { compareGroupNames } from '../../../shared/dataset/distribution';
import { inValueRange, type DatasetRow, type ValueRange } from '../../../shared/dataset/datasetTable';
import { distributionHeight, distributionLane } from '../../screens/distributionFigure';
import { leafOrder, leafSize, type LeafGroup, type LeafSize } from './distributionRow';

export interface DistributionGroup { name: string; rows: string[] }

/**
 * Each group with a number at all, in the distribution's order, with a row a recording (its first in the group: a CSV
 * value is the recording's). A row with a blank is the group's too: the service counts it (its `blank`), the screen
 * does not leave it out. `standIn`: the row that stands for each row's recording (a slot on another channel of it is
 * that recording's line).
 */
export function distributionGroups(rows: readonly DatasetRow[], groupOf: (row: DatasetRow) => string, valueOf: (row: DatasetRow) => number | null): { shown: DistributionGroup[]; standIn: ReadonlyMap<string, string> } {
    const groups = new Map<string, string[]>(), once = new Map<string, string>(), standIn = new Map<string, string>(), numbered = new Set<string>();
    for (const row of rows) {
        const name = groupOf(row), recording = `${row.filePath}\u0000${name}`, first = once.get(recording);
        if (Number.isFinite(valueOf(row))) numbered.add(name);
        standIn.set(row.key, first ?? row.key);
        if (first !== undefined) continue;
        once.set(recording, row.key);
        groups.set(name, [...(groups.get(name) ?? []), row.key]);
    }
    return { shown: [...groups].filter(([name]) => numbered.has(name)).sort(([a], [b]) => compareGroupNames(a, b)).map(([name, keys]) => ({ name, rows: keys })), standIn };
}

/** The groups as the row under the distribution goes along them: the recordings with a number, those of a range picked where there is one. */
export function leafGroups(groups: readonly DistributionGroup[], label: (name: string) => string, valueOf: (key: string) => number | null, range: ValueRange | null): LeafGroup[] {
    return groups.map(({ name, rows }) => ({
        name, label: label(name), items: leafOrder(rows.flatMap(key => {
            const value = valueOf(key);
            return value !== null && Number.isFinite(value) && (!range || inValueRange(value, range)) ? [{ key, value }] : [];
        })),
    })).filter(group => group.items.length > 0);
}

/** A lane of the distribution's Figure (CSS px): low above the table, between these on the right. */
const STRIP_LANE = 40, LANE_MIN = 64, LANE_MAX = 150;
/** On its own (the table out of the way) a group's lane may be this high. */
const ALONE_LANE_MAX = 360;

/**
 * The heights for `lanes` groups in a room `room` px high: of a lane, of the host (CSS), and of the row under it (null: it
 * is not there). `pictureLane`: a lane's height without the row, which the pictures at their values would stand in.
 */
export function distributionSizes(room: number, width: number, lanes: number, now: { strip: boolean; alone: boolean; under: boolean }): { leaves: LeafSize | null; lane: number; pictureLane: number; height: string; maxHeight: string } {
    const leaves = now.under ? leafSize(width, room) : null, available = Math.max(0, room - (leaves?.whole ?? 0));
    const laneIn = (height: number): number => Math.max(LANE_MIN, Math.min(now.alone ? ALONE_LANE_MAX : LANE_MAX, distributionLane(height, lanes)));
    const lane = now.strip ? STRIP_LANE : laneIn(available);
    return {
        leaves, lane, pictureLane: laneIn(room),
        height: now.strip ? `${distributionHeight(Math.min(2, lanes), lane)}px` : '',
        maxHeight: now.strip ? '' : `${Math.max(available, distributionHeight(1, LANE_MIN))}px`,
    };
}
