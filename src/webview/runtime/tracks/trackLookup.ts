/** Which track is meant: by its place in the host's results, a row's element, its file, or an answer that came for it. */
import type { PeakTrack } from '../common/regionPeak';
import type { ComparisonTrackState, TrackId, TrackRuntimeState } from '../common/types';
import { isOfShownVersion } from './lazyResponses';
import type { TrackRecord, TrackStore } from './trackStore';

type Marked = Pick<Element, 'getAttribute'>;

/** `outOfDate`: a track's file was found written again since it was analysed. */
export function createTrackLookup(store: TrackStore, outOfDate: () => void) {
    const idAt = (index: number): TrackId | null => store.idAtProtocolIndex(index);
    const recordAt = (index: number): TrackRecord | undefined => {
        const id = idAt(index);
        return id ? store.get(id) : undefined;
    };
    /** As `recordAt`, for a place that must have a track. */
    const requireAt = (index: number): TrackRecord => {
        const record = recordAt(index);
        if (!record) throw new Error('Invalid track protocol index: ' + index);
        return record;
    };
    const active = (): TrackRecord[] => store.activeIds().map(id => store.require(id));
    /** The active track of a file (the first, for a file listed twice). */
    const ofFile = (filePath: string): TrackRecord | undefined => active().find(record => record.result.filePath === filePath);
    const fromElement = (element: Marked): TrackId | null => {
        const id = element.getAttribute('data-track-id') as TrackId | null;
        return id && store.protocolIndexForId(id) !== null ? id : null;
    };
    return {
        idAt, recordAt, active, ofFile, fromElement,
        resultAt: (index: number): ComparisonTrackState | undefined => recordAt(index)?.result,
        /** The analysis shown of a file, unless it failed. */
        analysisOf: (filePath: string): ComparisonTrackState | undefined => active().find(({ result }) => result.filePath === filePath && !result.error)?.result,
        runtimeAt: (index: number): TrackRuntimeState => requireAt(index).runtime,
        /** The place of a track that must be active. */
        indexOf(this: void, id: TrackId): number {
            const index = store.protocolIndexForId(id);
            if (index === null) throw new Error('Inactive TrackId: ' + id);
            return index;
        },
        indexFromElement(this: void, element: Marked): number | null {
            const id = fromElement(element);
            return id ? store.protocolIndexForId(id) : null;
        },
        isTrack: (filePath: string): boolean => !!ofFile(filePath),
        /** The highest frequency any recording the host last sent has (Hz), a closed one's too. */
        topFrequency: (): number => store.fastestRateHz / 2,
        /** Where a recording begins on the tracks' shared time (s): 0 for one that is no track. */
        offsetOf: (filePath: string): number => ofFile(filePath)?.runtime.offsetSeconds ?? 0,
        /** The time offsets set on the tracks (s), by file, none of 0: where the comparison draws, pairs and plays them. */
        offsets(this: void): ReadonlyMap<string, number> {
            const moved = new Map<string, number>();
            for (const { result, runtime } of active()) {
                // (+10 ms and −10 ms again may leave less than any sample: that is 0.)
                if (Math.abs(runtime.offsetSeconds) > 1e-9 && !result.error && !moved.has(result.filePath)) moved.set(result.filePath, runtime.offsetSeconds);
            }
            return moved;
        },
        /** A track as a peak's read names it: its file, and the version and calibration it was analysed under. */
        peakTrack(this: void, index: number): PeakTrack | null {
            const record = recordAt(index);
            // A file changed since it was analysed is read no more (its answer would be of another version).
            if (!record || record.sourceChanged) return null;
            const { filePath, sourceVersion, calibrationSignature } = record.result;
            return { filePath, sourceVersion, calibrationSignature };
        },
        /** The track a lane's lazy answer is of: none for an index no track has, or an answer of another file version. */
        ofAnswer(this: void, index: number, answer: { type: string; sourceVersion?: string; stftSignature?: string; staleSource?: true }): TrackId | null {
            const record = recordAt(index);
            if (!record) {
                console.warn('Rejected ' + answer.type + ' with invalid trackIndex ' + index);
                return null;
            }
            if (!isOfShownVersion(record.result, answer)) return null;
            if (!answer.staleSource) return record.id;
            // The file changed on disk since: no lane of the track asks again; it says so and offers to analyse again.
            record.sourceChanged = true;
            outOfDate();
            return null;
        },
        /**
         * A file was written on disk (the host's watcher): its tracks' lanes are of the old version, so they stop and offer
         * to analyse again, as when a lazy answer comes back stale-source.
         */
        fileWritten(this: void, filePath: string): void {
            for (const record of active()) if (record.result.filePath === filePath) record.sourceChanged = true;
            outOfDate();
        },
    };
}
