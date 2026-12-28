/** How a track is named and coloured wherever the page writes or draws it. */
import { FOLDER_JOIN } from '../../../shared/dataset/recordingTitles';
import { ROLE_COLORS, ownColor } from '../../../shared/gui/roleColors';
import { channelLabel, channelsForResult } from '../../../shared/utils/format';
import type { ComparisonTrackState } from '../common/types';
import type { TrackRecord } from './trackStore';

export interface TrackLooksDeps {
    recordAt(index: number): TrackRecord | undefined;
    /** The entry's name for a file: with its folder where another opened recording has the same name ('' before the entry is made). */
    entryTitle(filePath: string): string;
    /** Its place among the comparison's colours; undefined for a recording in none. */
    role(filePath: string): number | undefined;
}

type Named = Pick<ComparisonTrackState, 'fileName' | 'filePath'>;

export function createTrackLooks(deps: TrackLooksDeps) {
    function title(result: Named): string {
        const given = deps.entryTitle(result.filePath);
        // The entry names a file by its path; a host that names it otherwise (the browser build) keeps its own name.
        return given.includes(FOLDER_JOIN) ? given : result.fileName ?? '';
    }
    /** The track's own colour, which it has without a role: given when the track comes in, kept as tracks come and go. */
    const own = (index: number): string => ownColor(deps.recordAt(index)?.runtime.ownColorIndex ?? index);
    return {
        title, own,
        /** Its role's from the entry table's slots (base blue, slots 1–3); a recording without one has its own colour, as in Compare. */
        colour(this: void, index: number): string {
            const file = deps.recordAt(index)?.result.filePath, role = file ? deps.role(file) : undefined;
            return (role !== undefined ? ROLE_COLORS[role] : undefined) || own(index);
        },
        channel: (result: ComparisonTrackState, index: number): string => title(result) + ' / ' + channelLabel(result, index),
        /** As a readout names it: the channel only where the recording has more than one. */
        short: (result: ComparisonTrackState, index: number): string => channelsForResult(result).length > 1 ? title(result) + ' ' + channelLabel(result, index) : title(result),
    };
}
