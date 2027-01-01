/**
 * Linked, the rows of every recording displayed share their scales: the figure service decides them (tracks_answers.py).
 * What is kept here is the peak a zoom up the waveform is in parts of: the largest among the rows of one unit.
 */
import type { ChannelSummary } from '../../../shared/analysis/analysisTypes';
import type { TrackRowsLinkedTrack } from '../../screens/trackRows';
import { channelsForResult } from '../../../shared/utils/format';
import { buttonMatching } from '../common/domAdapter';
import type { TrackStore } from './trackStore';

export interface LinkedScales {
    on(): boolean;
    toggle(this: void): void;
    /** The tracks the figure service shares the scales among; null: each row has its own. */
    linked(this: void): TrackRowsLinkedTrack[] | null;
    /** The value drawn at ±1 of the amplitude view: the lane's own peak, or the largest one in its unit while linked. */
    peakFor(this: void, channel: ChannelSummary | undefined): number;
    /** The peaks are worked out once per render: the next one works them out again. */
    forgetPeaks(): void;
}

export const amplitudeUnitKey = (channel: ChannelSummary | undefined): string => (channel && typeof channel.unit === 'string' ? channel.unit.trim() : '');

export function createLinkedScales(deps: {
    document: Document;
    trackStore: Pick<TrackStore, 'displayOrder' | 'require'>;
    /** On from the start, so one colour is one level in every row; off where it was left off. */
    on: boolean;
    /** Turned on or off: it is kept, and the rows and the spectra are drawn on the other scales. */
    changed(on: boolean): void;
}): LinkedScales {
    const { document, trackStore } = deps;
    let on = deps.on;
    let peaksMemo: Map<string, number> | null = null;
    const displayed = () => trackStore.displayOrder.map(trackId => trackStore.require(trackId)).filter(record => !record.runtime.hidden && !record.result.error);
    /** The largest peak of each unit among the rows displayed. */
    function peaks(): Map<string, number> {
        if (peaksMemo) return peaksMemo;
        peaksMemo = new Map<string, number>();
        for (const record of displayed()) {
            for (const channel of channelsForResult(record.result)) {
                const peak = channel.peakAbsolute, unit = amplitudeUnitKey(channel);
                if (Number.isFinite(peak) && peak > (peaksMemo.get(unit) ?? 0)) peaksMemo.set(unit, peak);
            }
        }
        return peaksMemo;
    }
    return {
        on: () => on,
        toggle() {
            on = !on;
            peaksMemo = null;
            const button = buttonMatching(document, '[data-action="link-scales"]');
            button?.classList.toggle('is-active', on);
            button?.setAttribute('aria-pressed', String(on));
            deps.changed(on);
        },
        linked: () => (on
            ? displayed().filter(record => record.result.durationSeconds > 0)
                .map(record => ({ id: record.id, index: record.protocolIndex, filePath: record.result.filePath, sourceVersion: record.result.sourceVersion, analysed: record.analysed }))
            : null),
        peakFor(channel) {
            const linked = on ? peaks().get(amplitudeUnitKey(channel)) : undefined;
            if (linked) return linked;
            const own = channel ? channel.peakAbsolute : NaN;
            return typeof own === 'number' && Number.isFinite(own) && own > 0 ? own : 1;
        },
        forgetPeaks() { peaksMemo = null; },
    };
}
