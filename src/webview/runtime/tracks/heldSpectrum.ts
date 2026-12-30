/**
 * The spectrum line held: one recording at one time of its own, drawn behind the cursor spectrum's lines while the
 * cursor goes on (display rules, R6). What is held is the recording and the time, never a value: its line is asked of
 * the backend again whenever what the spectra are computed with changes, and whenever the backend let its answer go.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { formatClockTime } from '../../../shared/utils/format';
import { createFailureHold } from '../common/answerStore';
import type { HostInboundMessage, HostMessenger } from '../common/hostMessaging';
import { nextRequestId } from '../common/hostRequests';
import type { CursorAnswers, TrackId } from '../common/types';
import { trackTimelinePlacement } from '../common/waveformCoverage';
import { CURSOR_AXIS, type CursorAnswersKeeper } from './cursorAnswers';
import { isResponseToLazyRequest } from './lazyResponses';
import type { TrackRecord, TrackStore } from './trackStore';

/** The slot of a track's requests its held line is asked in: the cursor's own are asked in another, and neither ends the other. */
const HELD_SLOT = 'held-slice';

export interface HeldSpectrumDeps {
    strings: Pick<UiStrings, 'heldTag'>;
    now: () => number;
    messaging: Pick<HostMessenger, 'post'>;
    trackStore: Pick<TrackStore, 'get' | 'globalSpan'>;
    answers: Pick<CursorAnswersKeeper, 'heldAt' | 'localNorm' | 'sameTime' | 'settingsSignature'>;
    analysisId(): string;
    /** The spectrum's panel is folded: the held line is not on show, so its time is not marked. */
    folded(): boolean;
    bandsPerOctave(): 0 | 1 | 3;
    /** The track an answer is of (none: of another file version). */
    trackOf(index: number, answer: HostInboundMessage & { type: 'cursor-answers-result' | 'spectrum-slice-error' }): TrackId | null;
    /** The figure and the lanes are drawn again. */
    redraw(): void;
}

/** The held line as it can be shown now: its track is on screen. */
export interface HeldLine {
    readonly record: TrackRecord;
    /** Its time on the tracks' timeline (s), which moves with the track's offset. */
    readonly seconds: number;
    /** Its answer under the settings of now; null while it is on its way, or could not be had. */
    readonly answer: CursorAnswers | null;
}

export type HeldSpectrum = ReturnType<typeof createHeldSpectrum>;

export function createHeldSpectrum(deps: HeldSpectrumDeps) {
    const { trackStore, answers } = deps;
    /** `at`: the time in the recording's own length (0–1); `length`: that length (s), as its analysis had it. */
    let held: { readonly trackId: TrackId; readonly at: number; readonly length: number } | null = null;
    const failed = createFailureHold(deps.now, () => deps.redraw());

    /** The track held; nothing is held any more once it is closed, or its file, analysed anew, ends before the time held. */
    function heldRecord(): TrackRecord | null {
        const record = held && trackStore.get(held.trackId);
        if (!held || !record) { held = null; return null; }
        const { durationSeconds: length, error } = record.result;
        if (!error && length > 0 && length !== held.length) {
            // The file is longer or shorter now: the time stays, so its place in the length is another.
            const at = held.at * held.length / length;
            held = at < 1 ? { ...held, at, length } : null;
        }
        return held && record;
    }
    const answerOf = (record: TrackRecord): CursorAnswers | null => {
        const kept = record.heldAnswers.get();
        return kept?.settingsSignature === answers.settingsSignature() ? kept : null;
    };
    const shown = (record: TrackRecord): boolean => !record.runtime.hidden && !record.result.error;
    /** Whether the line's answer is on its way. */
    function waiting(): boolean {
        const record = heldRecord(), pending = record?.requests.pending(HELD_SLOT)?.meta;
        return !!record && shown(record) && !!pending && pending.settingsSignature === answers.settingsSignature() && pending.analysisId === deps.analysisId();
    }
    /** Asks for the line's answer, unless it is in hand, on its way or failed a moment ago. */
    function ask(): void {
        const record = heldRecord();
        if (!held || !record || !shown(record) || record.sourceChanged || answerOf(record) || waiting()) return;
        const settingsSignature = answers.settingsSignature(), bandsPerOctave = deps.bandsPerOctave(), condition = settingsSignature + '@' + held.at;
        if (failed.holds(record.id, condition)) return;
        const request = {
            trackId: record.id, requestId: nextRequestId('held', record.protocolIndex), analysisId: deps.analysisId(), settingsSignature, cursorNorm: held.at,
        };
        record.requests.ask(HELD_SLOT, request.requestId, condition, request);
        deps.messaging.post({
            type: 'request-spectrum-slice', held: true, requestId: request.requestId, analysisId: request.analysisId, settingsSignature,
            trackIndex: record.protocolIndex, filePath: record.result.filePath, sourceVersion: record.result.sourceVersion, cursorNorm: held.at,
            ...(bandsPerOctave ? { bandsPerOctave } : {}), answers: CURSOR_AXIS,
        });
    }
    /** Lets the line go. */
    function clear(): void {
        const record = heldRecord();
        record?.requests.drop(HELD_SLOT);
        record?.heldAnswers.clear();
        held = null;
    }
    /** The place in the track's own length a place of the time cursor is; null where it has no spectrum (outside it, at its very end). */
    function placeOf(record: TrackRecord, cursorNorm: number): number | null {
        // A file written since is not computed again until it is analysed anew: only the line in hand can be held.
        if (!shown(record) || (record.sourceChanged && !answers.heldAt(record, cursorNorm))) return null;
        const local = answers.localNorm(record, cursorNorm);
        return local === null || local >= 1 ? null : local;
    }
    function line(): HeldLine | null {
        const record = heldRecord();
        if (!held || !record || !shown(record)) return null;
        // (Nor is a line that cannot be computed now named, or its time marked, as if it were drawn.)
        if (record.sourceChanged && !answerOf(record)) return null;
        return { record, seconds: record.runtime.offsetSeconds + held.at * (record.result.durationSeconds || 0), answer: answerOf(record) };
    }

    return {
        ask, waiting, clear, line,
        /** Holds the track's line at this place of the time cursor, in place of the one held before; false where it has none. */
        hold(record: TrackRecord, cursorNorm: number): boolean {
            const at = placeOf(record, cursorNorm);
            if (at === null) return false;
            const answer = answers.heldAt(record, cursorNorm);
            clear();
            // The line on show was computed at its answer's own place: the same is asked for again later.
            held = { trackId: record.id, at: answer?.cursorNorm ?? at, length: record.result.durationSeconds };
            if (answer) record.heldAnswers.set(answer);
            ask();
            return true;
        },
        any: (): boolean => heldRecord() !== null,
        /** What holding the track at this place would do: nothing where it has no spectrum or is held there already. */
        would(record: TrackRecord, cursorNorm: number): 'hold' | 'none' | 'held' {
            const at = placeOf(record, cursorNorm);
            if (at === null) return 'none';
            return held?.trackId === record.id && answers.sameTime(record, held.at, at) ? 'held' : 'hold';
        },
        /** The samples the line is of, on the tracks' timeline (0–1), for the mark on its lanes, with the words of its tag; of its time alone while the answer is not in. */
        span(trackId: string): { startNorm: number; endNorm: number; tag: string } | null {
            const now = line();
            if (!held || !now || deps.folded() || String(now.record.id) !== trackId) return null;
            const { offsetNorm, trackDurRatio } = trackTimelinePlacement(now.record.runtime.offsetSeconds, now.record.result.durationSeconds, trackStore.globalSpan());
            const { windowStartNorm, windowEndNorm } = now.answer ?? { windowStartNorm: held.at, windowEndNorm: held.at };
            return { startNorm: offsetNorm + windowStartNorm * trackDurRatio, endNorm: offsetNorm + windowEndNorm * trackDurRatio, tag: deps.strings.heldTag.replace('{time}', () => formatClockTime(now.seconds)) };
        },
        /** The backend let go of these answers: the line's is asked again. */
        forget(keys: readonly string[]): void {
            const record = heldRecord();
            if (!record?.heldAnswers.get()?.channels.some(channel => channel.key !== undefined && keys.includes(channel.key))) return;
            record.heldAnswers.clear();
            ask();
        },
        /** Stops waiting for the answer on its way: a host drops a request whose source was cleared. */
        abandon(): void { heldRecord()?.requests.drop(HELD_SLOT); },
        /** Takes in an answer to what was asked here, or its failure. */
        handle(msg: HostInboundMessage): void {
            if (msg.type !== 'cursor-answers-result' && msg.type !== 'spectrum-slice-error') return;
            const record = heldRecord(), pending = record?.requests.answering(HELD_SLOT, msg.requestId)?.meta;
            if (!held || !record || !pending) return;
            record.requests.settle(msg.requestId);
            const ofTrack = deps.trackOf(msg.trackIndex, msg) === record.id && isResponseToLazyRequest(pending, record.id, msg)
                && pending.analysisId === deps.analysisId() && pending.settingsSignature === answers.settingsSignature();
            if (ofTrack && msg.type === 'cursor-answers-result') {
                record.heldAnswers.set({
                    settingsSignature: msg.settingsSignature, cursorNorm: held.at, channels: msg.channels,
                    windowStartNorm: msg.windowStartNorm, windowEndNorm: msg.windowEndNorm, window: msg.window,
                });
            }
            if (ofTrack && msg.type === 'spectrum-slice-error') failed.fail(record.id, msg.settingsSignature + '@' + held.at);
            deps.redraw();
        },
    };
}
