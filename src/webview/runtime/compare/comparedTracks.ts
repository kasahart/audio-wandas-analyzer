/**
 * The tracks as the comparison takes them: the shown ones that could be read, a line for each role a file holds, what
 * they have in common (the bounds of a step) and the peak a trigger is set by.
 */
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import { isCondition } from '../../../shared/dataset/conditions';
import { recordingColor } from '../common/entrySlots';
import { channelsForResult } from '../../../shared/utils/format';
import type { ComparisonState, Region } from '../../state/comparison';
import type { PeakOf, PeakTrack, RegionPeak } from '../common/regionPeak';
import type { ComparisonTrackState, TrackId } from '../common/types';
import { LARGE_BASE } from '../common/unaskedLimit';
import { trackLevelInput } from './comparePanes';
import type { StageTrack } from './trackStageMode';

/** A track as the comparison needs it. */
interface ComparedTrack { readonly protocolIndex: number; readonly result: ComparisonTrackState; readonly runtime: { hidden: boolean } }

export interface ComparedTracksDeps {
    tracks: { readonly displayOrder: readonly TrackId[]; require(id: TrackId): ComparedTrack };
    comparison: Pick<ComparisonState, 'slots'>;
    entry: {
        /** The channel (from 1) of `path` that a comparison with `comparePath` reads; null: all of them. */
        stageChannel(path: string, comparePath: string): number | null;
        basePaths(comparePath: string, group: boolean): readonly string[];
        /** A condition's recordings, whether each could be read, and what its header says. */
        members(condition: string): ReadonlyArray<{ key: string; read: boolean; channels?: number; rate?: number }>;
    };
    color(index: number): string;
    /** The files that stand at a time offset, in seconds. */
    offsets(): ReadonlyMap<string, number>;
    /** What a peak is asked of; null: the file changed since it was analysed. */
    peakTrack(index: number): PeakTrack | null;
    askPeak(of: readonly PeakOf[], most: number): RegionPeak | undefined;
}

export function createComparedTracks(deps: ComparedTracksDeps) {
    const { tracks: trackStore, comparison } = deps;
    const shown = (): ComparedTrack[] => trackStore.displayOrder.map(id => trackStore.require(id)).filter(record => !record.runtime.hidden && !record.result.error);
    const slotted = (): string[] => comparison.slots().filter((key): key is string => !!key);
    const over = (of: { track(track: ComparisonTrackState): number; member(member: { channels?: number; rate?: number }): number | undefined }, pick: (...values: number[]) => number): number | undefined => {
        // (A condition's recordings are no tracks: what their headers say of them.)
        const values = [...shown().map(record => of.track(record.result)), ...slotted().filter(isCondition).flatMap(key => deps.entry.members(key).flatMap(member => of.member(member) ?? []))];
        return values.length ? pick(...values) : undefined;
    };
    const rates = { track: (result: ComparisonTrackState): number => result.sampleRateHz, member: (member: { rate?: number }): number | undefined => member.rate };
    function lines(): StageTrack[] {
        const tracks: StageTrack[] = [];
        // A file is a line for each slot that holds a row of it (#1027), else one line of its own (its path).
        const compared = slotted();
        shown().forEach(function (record) {
            const result = record.result;
            if (!result.filePath) return;
            // The file's unit and reference as the track was analysed (the channel the step reads), so the level axis
            // names its reference (C1), never a bare dB for channels calibrated apart.
            const channels = channelsForResult(result);
            const filePath = result.filePath;
            const lines = [...new Set(compared.filter(key => fileOfKey(key) === filePath))];
            for (const key of lines.length ? lines : [filePath]) {
                const read = deps.entry.stageChannel(key, key);
                const input = trackLevelInput(read && channels[read - 1] ? [channels[read - 1]] : channels, undefined, read);
                tracks.push({ key, filePath, color: deps.color(record.protocolIndex), input });
            }
        });
        // A condition is one line of its recordings, none of which need be a track.
        for (const key of compared.filter(isCondition)) tracks.push({ key, filePath: key, color: recordingColor(comparison.slots(), key, undefined), members: deps.entry.members(key) });
        return tracks;
    }
    // What a trigger sees: the compared slots' channels (a channel row, its own) of the shown tracks, over the region.
    // From every sample of each (the lanes' full data, as their readouts read it), never from the envelopes drawn.
    function peak(region: Region | null): RegionPeak | undefined {
        const compared = slotted().filter(key => !isCondition(key));
        const of: PeakOf[] = [];
        for (const record of shown()) {
            const result = record.result;
            const slots = compared.filter(slot => fileOfKey(slot) === result.filePath);
            if (compared.length && !slots.length) continue;
            // (As the comparison draws each line: a row's own channel; none: its channels together.)
            const read = slots.map(key => deps.entry.stageChannel(key, key)), picked = read.includes(null) ? [] : read.flatMap(ch => (ch ? [ch - 1] : []));
            // A lane's samples are read on its file's 0..1: the region's seconds over the file's length (a track with a
            // time offset: the part of the region it has at its place).
            const length = result.durationSeconds, moved = deps.offsets(), at = moved.get(result.filePath) ?? 0;
            const own = region && length > 0 ? [(region.start - at) / length, (region.end - at) / length] : [0, 1];
            const [x0, x1] = region && moved.size ? own.map(norm => Math.max(0, Math.min(1, norm))) : own;
            if (region && x1 <= x0) continue;
            const channels = channelsForResult(result).map((_channel, index) => index).filter(index => !picked.length || picked.includes(index));
            if (!channels.length) continue;
            // A file changed since it was analysed has no full data to read (peakTrack): its peak is unknown.
            of.push({ filePath: result.filePath, track: deps.peakTrack(record.protocolIndex), channels, startNorm: x0, endNorm: x1 });
        }
        // Nothing on screen waits for the answer: the bar reads it again when a trigger is added, so no redraw is asked.
        // More recordings than LARGE_BASE (no slots chosen, many tracks shown) are not read unasked.
        return deps.askPeak(of, LARGE_BASE);
    }
    /** The recordings of a comparison that stand at a time offset: those of its slots and of the bases they are measured against. */
    function offsets(slots: readonly (string | null)[], groupBase: boolean): Array<{ path: string; seconds: number }> {
        const lines = slots.flatMap((line, slot) => (line ? [...(isCondition(line) ? deps.entry.members(line).map(member => member.key) : [line]), ...(slot ? deps.entry.basePaths(line, groupBase) : [])] : []));
        const moved = deps.offsets();
        return [...new Set(lines.map(fileOfKey))].flatMap(path => { const seconds = moved.get(path); return seconds ? [{ path, seconds }] : []; });
    }

    return {
        lines, peak, offsets,
        /** The fewest channels of the tracks compared (a hidden track is not). */
        channels: (): number | undefined => over({ track: result => result.channelCount, member: member => member.channels }, Math.min),
        /** The lowest rate among them: a step's limit (a filter's cutoff) holds for every recording compared. */
        rate: (): number | undefined => over(rates, Math.min),
        /** The highest: a step that runs at one rate only needs every recording at it. */
        fastest: (): number | undefined => over(rates, Math.max),
    };
}
