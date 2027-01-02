/** What the pair of spectra may be made of: every channel of the rows shown, and the part of their time it is read over. */
import { channelsForResult } from '../../../shared/utils/format';
import type { LoopRegion } from '../common/types';
import type { createTrackLooks } from './trackLooks';
import type { TrackStore } from './trackStore';

type Looks = Pick<ReturnType<typeof createTrackLooks>, 'short' | 'colour'>;

export const pairChannels = (store: Pick<TrackStore, 'displayOrder' | 'require' | 'isPassing'>, looks: Looks) => store.displayOrder.filter(id => !store.isPassing(id)).map(id => store.require(id))
    .filter(({ runtime, result }) => !runtime.hidden && !result.error)
    .flatMap(({ id, result, runtime, protocolIndex }) => channelsForResult(result).map((_channel, channelIndex) => ({
        trackId: id,
        filePath: result.filePath,
        sourceVersion: result.sourceVersion,
        calibrationSignature: result.calibrationSignature,
        channelIndex,
        offsetSeconds: runtime.offsetSeconds,
        label: looks.short(result, channelIndex),
        color: looks.colour(protocolIndex),
    })));

/** The loop, in the tracks' time (s); null without one. */
export function pairRange(store: Pick<TrackStore, 'globalSpan'>, loop: LoopRegion | null): { startSeconds: number; endSeconds: number } | null {
    if (!loop) return null;
    const { startSec, spanSec } = store.globalSpan();
    return { startSeconds: startSec + loop.start * spanSec, endSeconds: startSec + loop.end * spanSec };
}
