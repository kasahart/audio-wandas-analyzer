/**
 * The cursor spectrum's answers: every shown recording is asked for its spectrum at the cursor, and what comes back is
 * kept on its track as the names of the backend's own answers (TrackRecord.cursorAnswers) with the window they are of.
 * Here is which cursor the spectra are of, what is asked when, what an answer on its way holds back, and the analysis
 * window band each lane shows. The spectrum is drawn elsewhere (`refresh`); no value of a line passes through.
 */
import { createFailureHold, createLatestAnswers, UNANSWERED_RETRY_MS } from '../common/answerStore';
import type { AnalysisWindowBand } from '../common/canvasOverlays';
import type { HostInboundMessage, HostMessenger } from '../common/hostMessaging';
import { nextRequestId } from '../common/hostRequests';
import type { RuntimeEventFeed } from '../common/runtimeEvents';
import type { ComparisonTrackState, CursorAnswers, LazyRequestState, TrackId } from '../common/types';
import { trackTimelinePlacement } from '../common/waveformCoverage';
import { isResponseToLazyRequest } from './lazyResponses';
import { SpectrumCommitHold } from './spectrumCommitHold';
import { SpectrumRequestScheduler } from './spectrumRequestScheduler';
import type { TrackRecord, TrackStore } from './trackStore';

/**
 * How a kept spectrum's frequency axis is drawn: linear from 0 Hz (1/N-octave bands are on a log axis whatever is
 * asked: tracks_answers.py).
 */
export const CURSOR_AXIS = 'linear' as const;

/** What asks for the spectra again: 'hover' asks for nothing new, 'playback' paces itself, 'immediate' does not wait for a frame. */
export type SpectrumRefresh = 'immediate' | 'playback' | 'hover' | 'interactive' | 'scroll';

interface SliceRequest extends LazyRequestState {
    trackIndex: number;
    bandsPerOctave: 0 | 1 | 3;
    filePath: string;
    generation: number;
    cursorNorm: number;
    globalCursorNorm: number;
    requestedAt: number;
}

export interface CursorAnswersDeps {
    window: { setTimeout(run: () => void, ms: number): number; clearTimeout(id: number): void; requestAnimationFrame(run: () => void): number };
    now: () => number;
    messaging: Pick<HostMessenger, 'post'>;
    events: Pick<RuntimeEventFeed, 'emit'>;
    trackStore: Pick<TrackStore, 'get' | 'require' | 'activeIds' | 'displayOrder' | 'idAtProtocolIndex' | 'protocolIndexForId' | 'globalSpan'>;
    /** Where the time cursor is now, on the shown tracks' timeline (0–1). */
    cursor(): number;
    analysisId(): string;
    /** What the spectra are computed with: the STFT's settings and the bands (0: every bin). */
    settings(): { signature: string; bandsPerOctave: 0 | 1 | 3 };
    playing(): boolean;
    /** Nothing shows a spectrum nor a lane's window (the comparison is open). */
    hidden(): boolean;
    /** The spectrum's panel is folded: only the window bands of the lanes in view need the answers. */
    folded(): boolean;
    laneInView(trackIndex: number): boolean;
    /** The track an answer is of (none: of another file version). */
    trackOf(index: number, answer: HostInboundMessage & { type: 'cursor-answers-result' | 'spectrum-slice-error' }): TrackId | null;
    /** Told of the axes' part on show before each refresh. */
    zoomed(): void;
    /** Draws what the spectra show. */
    refresh(): void;
    /** The lanes are drawn again: everything, or only what follows the cursor. */
    drawLanes(kind: 'all' | 'cursor'): void;
    /** An answer has been taken in. */
    answered(): void;
}

export type CursorAnswersKeeper = ReturnType<typeof createCursorAnswers>;

export function createCursorAnswers(deps: CursorAnswersDeps) {
    const { messaging, trackStore } = deps;
    /** The cursor the spectra are of: the time cursor's place when they were last asked for. */
    let shownCursor = 0;
    const scheduler = new SpectrumRequestScheduler<SliceRequest>({
        now: deps.now,
        setTimeout: (handler, ms) => deps.window.setTimeout(handler, ms),
        clearTimeout: id => deps.window.clearTimeout(id),
        requestAnimationFrame: callback => deps.window.requestAnimationFrame(callback),
        refresh(advanceCursor) {
            deps.zoomed();
            if (advanceCursor) shownCursor = deps.cursor();
            deps.refresh();
        },
        isCurrent(request) {
            const record = trackStore.get(request.trackId);
            const currentTrackIndex = record ? trackStore.protocolIndexForId(record.id) : null;
            return !!record && currentTrackIndex !== null && currentTrackIndex === request.trackIndex
                && request.analysisId === deps.analysisId()
                && request.settingsSignature === settingsSignature()
                && !record.runtime.hidden && !record.result.error && !record.sourceChanged;
        },
        send(request) {
            const record = trackStore.require(request.trackId);
            record.requests.ask('slice', request.requestId, String(request.cursorNorm), request);
            messaging.post({
                type: 'request-spectrum-slice',
                requestId: request.requestId,
                analysisId: request.analysisId,
                settingsSignature: request.settingsSignature,
                trackIndex: request.trackIndex,
                filePath: request.filePath,
                sourceVersion: record.result.sourceVersion,
                cursorNorm: request.cursorNorm,
                ...(request.bandsPerOctave ? { bandsPerOctave: request.bandsPerOctave } : {}),
                // The answers are kept by key for the figure service (charts/cursorSpectrum.ts): the reply names them.
                answers: CURSOR_AXIS,
            });
        },
    });
    /**
     * The generation whose spectra may not hold the last picture: one started by a change of what the spectra are
     * (the STFT, the bands, an offset, a new analysis), not by a cursor action. Holding there would keep a picture of
     * the old conditions on screen (SpectrumCommitHold is for one cursor action's answers arriving together).
     */
    let unheldGeneration: number | null = null;
    /**
     * A recording's cursor answers that failed, at that cursor under those settings: not asked again while the
     * store's pause stands, then asked by themselves (stopped: the spectra are drawn again, which asks; playing, the
     * next time asked at is another cursor anyway).
     */
    const failed = createFailureHold(deps.now, () => { if (!deps.playing()) schedule('interactive'); });
    const asked = (signature: string, localNorm: number): string => signature + '@' + localNorm;
    /**
     * While playing, the one time every recording's answers are asked at. The answers are asked one recording after
     * another while the cursor runs on: asked each at the cursor of its turn, the lines of one picture would be of as
     * many times as there are recordings. So a time is taken, every recording is asked at it, and the next time is
     * taken only once none of them is on its way (or, one never answered, after UNANSWERED_RETRY_MS).
     */
    let playbackRound: { norm: number; startedAt: number } | null = null;
    /** The bands last drawn, kept while one action's cursor spectra are still arriving so every track's band moves together. */
    const shownBands = createLatestAnswers<AnalysisWindowBand | null>();
    const commitHold = new SpectrumCommitHold({
        now: deps.now,
        setTimeout: (handler, ms) => deps.window.setTimeout(handler, ms),
        clearTimeout: id => deps.window.clearTimeout(id),
        onExpired() {
            deps.drawLanes('all');
            repaint();
        },
    });
    let holdingThisPass: boolean | null = null;

    function settingsSignature(): string {
        const { signature, bandsPerOctave } = deps.settings();
        return bandsPerOctave ? signature + '|bands=' + bandsPerOctave : signature;
    }
    const activeRecords = (): TrackRecord[] => trackStore.activeIds().map(trackId => trackStore.require(trackId));

    /** The spectra are asked for and drawn again. */
    function schedule(mode: SpectrumRefresh): void {
        deps.zoomed();
        if (mode === 'immediate') scheduler.runFrame(true, true);
        else if (mode === 'playback') askWhilePlaying(deps.cursor());
        else scheduler.scheduleFrame(mode !== 'hover', true);
    }
    /** The spectra are drawn again as they are, asking for nothing. */
    function repaint(): void {
        scheduler.scheduleFrame(false, false);
    }
    /** What was asked is stale: the cursor moved (`cursorAction`), or what the spectra are changed. */
    function invalidate(cursorAction = false): void {
        scheduler.invalidate();
        unheldGeneration = cursorAction ? null : scheduler.generation;
    }

    /** The cursor within a track's own length (0–1); null outside it, or for a track without one. */
    function localNorm(record: TrackRecord, cursorNorm: number): number | null {
        const { result } = record;
        const dur = result.error ? 0 : result.durationSeconds || 0;
        if (dur <= 0) return null;
        const gs = trackStore.globalSpan();
        const local = (gs.startSec + cursorNorm * gs.spanSec - record.runtime.offsetSeconds) / dur;
        return local < 0 || local > 1 ? null : local;
    }
    function tolerance(result: ComparisonTrackState): number {
        const dur = result.durationSeconds ? result.durationSeconds : 0;
        return dur <= 0 ? 0.002 : Math.min(0.002, 0.01 / dur);
    }
    /** The track's kept answers when they are this cursor's: of the current settings, transformed at this cursor. */
    function heldAt(record: TrackRecord, cursorNorm: number): CursorAnswers | null {
        const held = record.cursorAnswers.get();
        const local = localNorm(record, cursorNorm);
        return held && local !== null && held.settingsSignature === settingsSignature()
            && Math.abs(held.cursorNorm - local) < tolerance(record.result) ? held : null;
    }
    /** The slice wanted or in flight for a track, unless a cursor move since has made its answer stale (it would be dropped). */
    function pendingOf(record: TrackRecord): SliceRequest | undefined {
        const inFlight = record.requests.pending('slice')?.meta;
        const pending = scheduler.desiredFor(record.id) || (inFlight && 'generation' in inFlight ? inFlight as SliceRequest : undefined);
        return pending && pending.generation === scheduler.generation ? pending : undefined;
    }
    /** Whether the track's answers at this cursor are on their way. */
    function onTheWay(record: TrackRecord, cursorNorm: number): boolean {
        const pending = pendingOf(record), local = localNorm(record, cursorNorm);
        return !!pending && local !== null && pending.settingsSignature === settingsSignature()
            && Math.abs((pending.cursorNorm ?? -1) - local) < tolerance(record.result);
    }
    /** Asks for the track's answers at the cursor, unless they are held, already on their way or failed a moment ago. */
    function ask(record: TrackRecord, cursorNorm: number, everyLane = false): void {
        const { result } = record, index = record.protocolIndex;
        // With the cursor-spectrum panel folded, only the analysis window band on lanes near the view needs a slice.
        // Nor while the comparison hides every spectrum (playing there would ask for slices nobody sees).
        if (!scheduler.allowsSliceRequests || deps.hidden() || (deps.folded() && !everyLane && !deps.laneInView(index))) return;
        if (result.error || record.runtime.hidden) return;
        const local = localNorm(record, cursorNorm);
        // At the track's very end there is no window to transform (the cursor is past its last sample).
        if (local === null || local >= 1 || heldAt(record, cursorNorm) || onTheWay(record, cursorNorm)) return;
        const signature = settingsSignature();
        if (failed.holds(record.id, asked(signature, local))) return;
        scheduler.want(record.id, {
            trackId: record.id,
            requestId: nextRequestId('slice', index),
            analysisId: deps.analysisId(),
            settingsSignature: signature,
            cursorNorm: local,
            globalCursorNorm: cursorNorm,
            trackIndex: index,
            bandsPerOctave: deps.settings().bandsPerOctave,
            filePath: result.filePath,
            generation: scheduler.generation,
            requestedAt: deps.now(),
        });
    }
    function askWhilePlaying(cursorNorm: number): void {
        const records = activeRecords(), round = playbackRound;
        const underWay = round !== null && deps.now() - round.startedAt < UNANSWERED_RETRY_MS && records.some(record => onTheWay(record, round.norm));
        const at = underWay ? round.norm : cursorNorm;
        if (!underWay) playbackRound = { norm: at, startedAt: deps.now() };
        records.forEach(record => ask(record, at));
    }

    /** Whether a shown track's spectrum at the cursor is still on its way (and the hold has not run out); one answer per drawing pass. */
    function holding(): boolean {
        if (holdingThisPass !== null) return holdingThisPass;
        const pending = trackStore.displayOrder.some(trackId => {
            const record = trackStore.require(trackId);
            return !record.runtime.hidden && onTheWay(record, shownCursor);
        });
        holdingThisPass = commitHold.holds(pending && scheduler.generation !== unheldGeneration, scheduler.generation);
        // Every lane drawn in this pass sees the same answer, so the cap never splits a frame.
        queueMicrotask(() => { holdingThisPass = null; });
        return holdingThisPass;
    }
    /** The window the track's spectrum at the cursor is of, on the shown tracks' timeline. */
    function windowNow(record: TrackRecord): AnalysisWindowBand | null {
        const local = localNorm(record, shownCursor);
        // At the exact track end there is no window to transform.
        if (record.runtime.hidden || local === null || local >= 1) return null;
        // Answers of another cursor (this one's still on their way after playback or a move) would put the band elsewhere.
        const slice = heldAt(record, shownCursor);
        if (!slice) return null;
        const placement = trackTimelinePlacement(record.runtime.offsetSeconds, record.result.durationSeconds, trackStore.globalSpan());
        return {
            startNorm: placement.offsetNorm + slice.windowStartNorm * placement.trackDurRatio,
            endNorm: placement.offsetNorm + slice.windowEndNorm * placement.trackDurRatio,
            window: slice.window,
        };
    }
    /**
     * The window band every lane of a track shows: the last one while answers are held back (holding), so that all move
     * together. One per track, not per channel: the cursor spectrum's caption reads it too, and what it read first is
     * what each channel's lane then shows.
     */
    function windowBand(trackIndex: number): AnalysisWindowBand | null {
        const holds = holding();
        const trackId = trackStore.idAtProtocolIndex(trackIndex), record = trackId ? trackStore.get(trackId) : undefined;
        if (!record) return null;
        // A hidden track keeps no band to show again when it comes back.
        if (record.runtime.hidden) {
            shownBands.delete(record.id);
            return null;
        }
        // While playing no band is drawn: the header's caption reads the live one and nothing is kept for after.
        if (deps.playing()) return windowNow(record);
        // A track with nothing shown yet (after playback, or just shown again) waits for the others too.
        if (holds) return shownBands.get(record.id) ?? null;
        const band = windowNow(record);
        shownBands.set(record.id, band);
        return band;
    }

    /** Takes in an answer to what was asked here, or its failure. */
    function handle(msg: HostInboundMessage): void {
        if (msg.type !== 'cursor-answers-result' && msg.type !== 'spectrum-slice-error') return;
        const active = scheduler.settle(msg.requestId);
        if (!active) return;
        const trackId = deps.trackOf(msg.trackIndex, msg);
        const record = trackId ? trackStore.get(trackId) : undefined;
        const pending = record?.requests.answering('slice', msg.requestId)?.meta;
        if (!trackId || !record || !isResponseToLazyRequest(pending, trackId, msg)) {
            scheduler.pump();
            return;
        }
        record.requests.settle(msg.requestId);
        const isCurrent = active.generation === scheduler.generation
            && pending.analysisId === deps.analysisId()
            && pending.settingsSignature === settingsSignature();
        if (msg.type === 'cursor-answers-result' && isCurrent) {
            record.cursorAnswers.set({
                settingsSignature: msg.settingsSignature, cursorNorm: pending.cursorNorm ?? msg.cursorNorm, channels: msg.channels,
                windowStartNorm: msg.windowStartNorm, windowEndNorm: msg.windowEndNorm, window: msg.window,
            });
            shownCursor = active.globalCursorNorm;
            deps.events.emit(() => ({
                type: 'spectrum-slice-timing',
                timing: {
                    requestId: msg.requestId,
                    cursorNorm: active.cursorNorm,
                    // The answers are kept, not sent: the backend's time is not in their reply.
                    backendComputeMs: undefined,
                    cursorToResponseMs: Math.max(0, deps.now() - active.requestedAt),
                    responseAt: deps.now(),
                    inFlight: 0,
                    desiredCount: scheduler.desiredCount,
                },
            }));
        }
        if (msg.type === 'spectrum-slice-error' && isCurrent) failed.fail(trackId, asked(pending.settingsSignature, active.cursorNorm));
        repaint();
        // A slice moves the lanes' analysis window band, drawn on the waveform; while playing none is drawn and the
        // answers keep coming, so they need no more than a playback frame's redraw.
        deps.drawLanes(deps.playing() ? 'cursor' : 'all');
        deps.answered();
        scheduler.pump();
    }

    return {
        cursor: () => shownCursor,
        /** Whether two places in the track's own length are one time to the spectra. */
        sameTime: (record: TrackRecord, one: number, other: number): boolean => Math.abs(one - other) < tolerance(record.result),
        settingsSignature, schedule, repaint, invalidate, localNorm, heldAt, onTheWay, ask, holding, windowBand, handle,
        /** Asks for every shown track's answers, whether or not its lane is on screen: at the spectra's cursor, or at `now`, which becomes theirs. */
        askEvery(now?: number): void {
            if (now !== undefined) shownCursor = now;
            activeRecords().forEach(record => { if (!record.runtime.hidden) ask(record, shownCursor, true); });
        },
        /** Whether a shown track's answers at the spectra's cursor are still to come. */
        waiting: (): boolean => activeRecords().some(record => !record.runtime.hidden && !heldAt(record, shownCursor) && onTheWay(record, shownCursor)),
        /** No lane shows a window band now: the ones before are not shown again. */
        forgetWindowBands(): void { shownBands.clear(); },
        /** The backend let go of these answers: the tracks that hold one ask again. */
        forget(keys: readonly string[]): void {
            const gone = new Set(keys);
            const holders = activeRecords().filter(record => record.cursorAnswers.get()?.channels.some(channel => channel.key !== undefined && gone.has(channel.key)));
            holders.forEach(record => record.cursorAnswers.clear());
            if (holders.length) scheduler.scheduleFrame(true, false);
        },
        /** A track taken off the screen: what it asked for and what it holds are dropped. */
        release(record: TrackRecord): void {
            scheduler.drop(record.id);
            record.requests.drop('slice');
            record.cursorAnswers.clear();
        },
        /** Stops waiting for the request in flight: a host drops a request whose source was cleared. */
        abandon(): void { scheduler.abandonActive(); },
        /** The requests open now. */
        openRequestIds(): Set<string> {
            return new Set([...activeRecords().flatMap(record => record.requests.pending('slice')?.requestId ?? []), ...scheduler.openRequestIds()]);
        },
    };
}
