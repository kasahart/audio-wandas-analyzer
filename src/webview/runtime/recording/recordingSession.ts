import type { UiStrings } from '../../../shared/i18n/strings';
import { clockText, maxFrames, recordingFileName } from '../../../shared/utils/recordingFile';

/**
 * Recording from a microphone, the same in every host: the "● Record" button opens a bar across the top of the page
 * with the time, the longest take that fits, the input, a peak meter, "■ Stop and add" and "Cancel". This file owns
 * the bar and every rule of a take (the budget asked before anything opens, the rate checked, the clock and the
 * limit, Stop / Cancel / another input while a take is being finished), so the hosts cannot drift apart on them.
 *
 * Where the sound comes from is the host's alone, behind `RecordingPort` (docs/architecture.md, "Recording"):
 * the browser version takes it in the page (browserCapture.ts: getUserMedia and an AudioWorklet); VS Code gives its
 * webview no microphone, so there the Python backend takes it (#872). A port only opens an input, reports what
 * arrives, and keeps or drops the take; it decides nothing a person sees.
 *
 * Under the bar, a strip shows the take's newest seconds as a waveform and a spectrogram (#874), where the port can
 * make them (`Capture.live`): the backend keeps them as answers, drawn as a Tracks row is (screens/recordingLiveFigure.ts).
 * The session asks for the next picture only once the last one is drawn, at most every RECORDING_LIVE_MS, and the
 * strip can be folded away (remembered).
 */

/** The input chosen last, kept for the next recording. */
export const RECORDING_INPUT_KEY = 'audioWandasAnalyzer.recordingInput';
/** How long the meter keeps showing a peak before it falls back to the newer blocks' level. */
const PEAK_HOLD_MS = 600;
/** The seconds the strip shows, as its fold button names them (python-backend/services/live_answers.py LIVE_SECONDS). */
const LIVE_WINDOW_WORDS = 10;
/** Whether the strip under the bar is folded away, kept for the next recording. */
export const RECORDING_LIVE_KEY = 'audioWandasAnalyzer.recordingLiveHidden';
/**
 * The strip asks for the take's next picture once the last one is drawn, and at most this often (about three a
 * second): a slow machine then shows fewer pictures, never a queue of old ones.
 */
export const RECORDING_LIVE_MS = 333;

/** What one more take may be: the bytes its file may reach, the highest rate the host reads, or why none fits. */
export interface RecordingBudget {
    maxBytes: number;
    maxSampleRateHz?: number;
    /** Set when no take can be added (the session full): said instead of opening the microphone. */
    refused?: string;
}

export interface RecordingInput {
    id: string;
    label: string;
}

/** What has arrived so far: every update gives the total frames, the channels kept (1 to 8) and the newest block's peak, of all and of each channel. */
export interface CaptureProgress {
    frames: number;
    channels: number;
    peakDbfs: number;
    channelPeaksDbfs?: readonly number[];
}

/** An input opened by a port. */
export interface Capture {
    readonly rate: number;
    readonly inputId?: string;
    /** The input still runs the platform's call processing (echo or noise removal, automatic gain). */
    readonly processed: boolean;
    /**
     * Stops taking samples and keeps the take, cut at `maxFrames`, as the file `name` that the host adds (and, in the
     * browser, downloads). Resolves to the seconds kept, 0 when nothing arrived, and only once the host has taken
     * the file in (or turned it down): the next take's budget then counts it, so takes never overrun the session.
     */
    keep(take: { maxFrames: number; name: string; limitReached: boolean }): Promise<number>;
    /** Stops taking samples and drops them; releases the input. */
    discard(): void;
    /** The take's newest seconds, kept as answers to draw (#874); left out where the host cannot make them. */
    live?(): Promise<LiveSnapshot>;
}

/**
 * The newest seconds of a take as the backend keeps them (python-backend/services/live_answers.py): per channel the
 * keys of its samples and of its spectrogram's levels, the window's first and last instant (s into the take), and
 * how long a window the strip shows. No value of a sample or a level is here.
 */
export interface LiveSnapshot {
    fromSeconds: number;
    toSeconds: number;
    windowSeconds: number;
    channels: Array<{ signal?: string; image?: string }>;
}

/** Draws snapshots in the strip (screens/recordingLiveFigure.ts): one Tracks row a channel. */
export interface RecordingLiveView {
    /** Shows a snapshot; settles once its picture is drawn, or could not be. */
    show(snapshot: LiveSnapshot): Promise<void>;
    /** Takes the pictures away (the take ended). */
    clear(): void;
}

/** A host's microphone. */
export interface RecordingPort {
    /** Why this host cannot record at all (a page that is not a secure context), or undefined. */
    unavailable(): string | undefined;
    budget(): Promise<RecordingBudget>;
    inputs(): Promise<RecordingInput[]>;
    /**
     * Opens `inputId` (or the default input) and calls `progress` as samples arrive. Throws RecordingRefused with a
     * sentence to show. `ended`: the take cannot go on (its recorder is gone); the session then keeps what it has.
     */
    open(inputId: string | undefined, progress: (update: CaptureProgress) => void, ended?: () => void): Promise<Capture>;
}

/**
 * A refusal a port or the budget explains in a sentence of the UI's language, shown as it is.
 *
 * Told by `isRecordingRefused`, never by `instanceof`: the browser version builds its port into another bundle
 * (staticHost.js) than this session (comparisonRuntime.js), and each bundle has its own copy of this class (#885).
 */
export class RecordingRefused extends Error {
    readonly recordingRefused = true;
}

export function isRecordingRefused(error: unknown): error is RecordingRefused {
    return error instanceof Error && (error as { recordingRefused?: unknown }).recordingRefused === true;
}

export interface RecordingSessionDeps {
    window: Pick<Window, 'performance' | 'setTimeout'>;
    document: Document;
    strings: UiStrings;
    port: RecordingPort;
    announce: (text: string) => void;
    readSaved: (key: string) => unknown;
    save: (key: string, value: unknown) => void;
    /** Makes the strip's view in `host`; without it there is no strip. */
    liveView?: (host: HTMLElement) => RecordingLiveView;
}

export interface RecordingSession {
    /** Opens the bar and starts recording; does nothing while a recording is open. */
    start: () => void;
    readonly active: boolean;
}

/** The bar's own parts: built once, shown while a recording is open. */
function createBar(document: Document, strings: UiStrings) {
    const element = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, attribute?: string): HTMLElementTagNameMap[K] => {
        const made = document.createElement(tag);
        made.style.cssText = css;
        if (attribute) made.setAttribute(attribute, '');
        return made;
    };
    const bar = element('div', 'position:fixed;top:0;left:0;right:0;z-index:65;display:none;flex-wrap:wrap;align-items:center;gap:6px 14px;'
        + 'padding:6px 12px;background:#2a1d1d;border-bottom:1px solid #5a2a2a;color:var(--text);font-family:var(--font-ui);font-size:13px', 'data-recording-bar');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', strings.btnRecord);
    const time = element('span', 'color:#e5534b;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap', 'data-recording-time');
    const inputLabel = element('label', 'display:flex;align-items:center;gap:6px;white-space:nowrap');
    const input = element('select', 'max-width:260px', 'data-recording-input');
    input.className = 'tb-btn';
    inputLabel.append(strings.recordingInput, input);
    const format = element('span', 'color:var(--muted)', 'data-recording-format');
    const meter = element('span', 'display:flex;align-items:center;gap:6px;white-space:nowrap');
    // One bar per channel, stacked in the meter's place: a silent input of a multichannel take shows as one.
    const meterTrack = element('span', 'display:inline-flex;flex-direction:column;gap:1px;width:140px', 'data-recording-meter');
    const peak = element('span', 'font-family:var(--font-mono, monospace);min-width:7ch', 'data-recording-peak');
    meter.append(strings.recordingLevel, meterTrack, peak);
    const button = (text: string): HTMLButtonElement => {
        const made = element('button', '');
        made.className = 'tb-btn';
        made.textContent = text;
        return made;
    };
    // The action names stay literal here: the GUI triggerability audit finds each entry point by its data-action.
    const stop = button(strings.recordingStop);
    stop.setAttribute('data-action', 'recording-stop');
    const cancel = button(strings.recordingCancel);
    cancel.setAttribute('data-action', 'recording-cancel');
    const liveToggle = button('');
    liveToggle.setAttribute('data-action', 'recording-live-toggle');
    liveToggle.style.display = 'none';
    // The strip: a line of its own under the bar's controls, the newest seconds of the take (#874).
    // Eight channels' rows are about 440 px: past half the window the strip scrolls, so the page keeps
    // the rest (two channels' rows, about 280 px, fit a 600 px panel unscrolled).
    const live = element('div', 'flex-basis:100%;min-width:0;display:none;flex-direction:column;gap:4px;max-height:50vh;overflow-y:auto', 'data-recording-live');
    bar.append(time, inputLabel, format, meter, stop, cancel, liveToggle, live);
    return { bar, time, input, format, meterTrack, peak, stop, cancel, liveToggle, live };
}

interface Take {
    capture: Capture;
    budget: RecordingBudget;
    started: Date;
    frames: number;
    /** 0 until the first block says how many arrive. */
    channels: number;
}

export function createRecordingSession(deps: RecordingSessionDeps): RecordingSession {
    const { window, document, strings, port, announce } = deps;
    const parts = createBar(document, strings);
    document.body.append(parts.bar);
    let take: Take | undefined;
    /** Advanced by every open, stop and cancel, so an open that finishes after the person moved on is closed again. */
    let generation = 0;
    let open = false;
    /** While a take is being finished: Stop, Cancel and the input wait, so a take is never both kept and cancelled. */
    let finishing = false;
    let peakHeld = -Infinity;
    let peakAt = 0;
    /**
     * The page moves down by the bar's height while it is open, so the bar (and the strip under it, at most half the
     * window) never covers the toolbar or the table; the page's own padding comes back when it closes.
     * The maximized table, which is laid out by the window, starts so much lower too (--recording-bar-height).
     */
    const pageStyle: CSSStyleDeclaration | undefined = document.body.style;
    const pagePadding = pageStyle?.paddingTop ?? '';
    const fitPage = (): void => {
        if (!pageStyle) return;
        const shown = parts.bar.style.display !== 'none';
        pageStyle.paddingTop = shown ? `${parts.bar.offsetHeight}px` : pagePadding;
        pageStyle.setProperty('--recording-bar-height', shown ? `${parts.bar.offsetHeight}px` : '0px');
    };
    const Observer = document.defaultView?.ResizeObserver;
    if (Observer) new Observer(fitPage).observe(parts.bar);
    const liveView = deps.liveView?.(parts.live);
    let liveHidden = deps.readSaved(RECORDING_LIVE_KEY) === true;
    /** The take whose pictures the strip is asking for: one round of asking at a time. */
    let liveOf: Take | undefined;

    function showLiveToggle(): void {
        const offered = liveView !== undefined && take?.capture.live !== undefined;
        parts.liveToggle.style.display = offered ? '' : 'none';
        parts.liveToggle.textContent = liveHidden
            ? strings.recordingLiveShow.replace('{seconds}', String(LIVE_WINDOW_WORDS)) : strings.recordingLiveHide;
        parts.liveToggle.setAttribute('aria-expanded', String(!liveHidden));
        parts.live.style.display = offered && !liveHidden ? 'flex' : 'none';
        fitPage();
    }

    const pause = (ms: number): Promise<void> => new Promise(resolve => { window.setTimeout(resolve, ms); });

    /** Asks for the take's newest seconds and draws them, again and again, while the take runs and the strip shows. */
    async function followLive(current: Take): Promise<void> {
        const ask = current.capture.live?.bind(current.capture);
        if (!liveView || !ask || liveOf === current) return;
        liveOf = current;
        try {
            while (take === current && !liveHidden) {
                const began = window.performance?.now?.() ?? Date.now();
                let snapshot: LiveSnapshot;
                // A picture that could not be made (the take just ended) is not the take's failure: the strip waits.
                try { snapshot = await ask(); } catch { break; }
                if (take !== current || liveHidden) break;
                await liveView.show(snapshot);
                const left = RECORDING_LIVE_MS - ((window.performance?.now?.() ?? Date.now()) - began);
                if (left > 0) await pause(left);
            }
        } finally {
            if (liveOf === current) liveOf = undefined;
        }
    }

    /** Each channel's bar: its held peak and when it was held. */
    let held: Array<{ db: number; at: number; fill: HTMLElement }> = [];
    /** The bars for `count` channels (one at first), each as tall as eight pixels allow, three at the least. */
    function meterBars(count: number): void {
        if (held.length === count) return;
        const height = Math.max(3, Math.floor(8 / count));
        held = Array.from({ length: count }, (_, index) => {
            const track = document.createElement('span');
            track.style.cssText = `display:block;height:${height}px;background:#333;border-radius:1px;overflow:hidden`;
            track.setAttribute('data-recording-meter-channel', String(index + 1));
            const fill = document.createElement('span');
            fill.style.cssText = 'display:block;height:100%;width:0;forced-color-adjust:none;background:linear-gradient(90deg,#3fb950 70%,#d29922 85%,#e5534b)';
            track.append(fill);
            return { db: -Infinity, at: 0, fill, track };
        }).map(({ track, ...bar }) => { parts.meterTrack.append(track); return bar; });
    }
    function showLevel(db: number, channels: readonly number[] = []): void {
        const now = window.performance?.now?.() ?? Date.now();
        if (db >= peakHeld || now - peakAt > PEAK_HOLD_MS) { peakHeld = db; peakAt = now; }
        if (channels.length && channels.length !== held.length) { parts.meterTrack.replaceChildren(); held = []; }
        meterBars(Math.max(1, channels.length));
        // The meter spans −60 to 0 dBFS; the number is the held peak of all channels.
        const width = (value: number): string => `${((Number.isFinite(value) ? Math.max(0, Math.min(1, (value + 60) / 60)) : 0) * 100).toFixed(1)}%`;
        held.forEach((bar, index) => {
            const value = channels.length ? channels[index] ?? -Infinity : db;
            if (value >= bar.db || now - bar.at > PEAK_HOLD_MS) { bar.db = value; bar.at = now; }
            bar.fill.style.width = width(bar.db);
        });
        parts.peak.textContent = Number.isFinite(peakHeld) ? `${peakHeld.toFixed(1)} dBFS` : '−∞ dBFS';
    }

    const limitOf = (current: Take): number => maxFrames(current.budget.maxBytes, current.channels || 1);

    function showTime(): void {
        if (!take) { parts.time.textContent = strings.recordingStarting; return; }
        parts.time.textContent = strings.recordingLive
            .replace('{time}', clockText(take.frames / take.capture.rate))
            .replace('{max}', clockText(limitOf(take) / take.capture.rate));
    }

    /** The rate, the channels and whether the platform kept its call processing on (in amber: it changes the sound). */
    function showFormat(current: Take): void {
        const { rate, processed } = current.capture;
        parts.format.textContent = (processed ? strings.recordingProcessed : strings.recordingRaw)
            .replace('{rate}', String(rate)).replace('{channels}', String(current.channels || 1));
        parts.format.style.color = processed ? '#d29922' : 'var(--muted)';
    }

    function setFinishing(value: boolean): void {
        finishing = value;
        parts.stop.disabled = value; parts.cancel.disabled = value; parts.input.disabled = value || parts.input.options.length < 2;
    }

    /** The ● Record button says a take is open (pressed, in the recording colour): pressed again it goes to Stop. */
    function markRecordButton(): void {
        for (const button of document.querySelectorAll<HTMLElement>('[data-action="record-audio"]')) {
            button.setAttribute('aria-pressed', String(open));
            button.classList.toggle('is-recording', open);
        }
    }

    function hideBar(): void {
        open = false;
        markRecordButton();
        parts.bar.style.display = 'none';
        liveView?.clear();
        showLiveToggle();
        fitPage();
    }

    function close(): void {
        generation++;
        take?.capture.discard();
        take = undefined;
        hideBar();
    }

    function fail(error: unknown): void {
        close();
        announce(isRecordingRefused(error) ? error.message
            : strings.recordingFailed.replace('{error}', () => (error instanceof Error ? error.message : String(error))));
    }

    async function listInputs(chosen: string | undefined): Promise<void> {
        const inputs = await port.inputs().catch(() => [] as RecordingInput[]);
        parts.input.replaceChildren(...inputs.map((input, index) => {
            const option = document.createElement('option');
            option.value = input.id;
            option.textContent = input.label || `${strings.recordingInput} ${index + 1}`;
            option.selected = input.id === chosen;
            return option;
        }));
        parts.input.disabled = inputs.length < 2;
    }

    /** Opens the input and starts a take; a newer open, stop or cancel discards this one. */
    async function begin(inputId: string | undefined): Promise<void> {
        const mine = ++generation;
        try {
            await openTake(mine, inputId);
        } catch (error) {
            // An attempt the person already moved on from (cancelled, or started again) fails quietly: its failure is
            // not the newer take's, which it must not close.
            if (mine === generation) throw error;
        }
    }

    async function openTake(mine: number, inputId: string | undefined): Promise<void> {
        take?.capture.discard();
        take = undefined;
        liveView?.clear();
        peakHeld = -Infinity;
        parts.meterTrack.replaceChildren(); held = [];
        showTime(); showLevel(-Infinity);
        parts.format.textContent = '';
        // Asked before the input opens: a budget that fails or refuses leaves nothing open.
        const budget = await port.budget();
        if (mine !== generation) return;
        if (budget.refused) throw new RecordingRefused(budget.refused);
        /** The take this input feeds, set once the input is open and checked; updates before then are counted on the next. */
        const fed: { take?: Take } = {};
        const capture = await port.open(inputId, update => {
            const opened = fed.take;
            if (!opened || take !== opened) return;
            const first = !opened.channels;
            opened.frames = update.frames;
            opened.channels = update.channels;
            if (first) showFormat(opened);
            showLevel(update.peakDbfs, update.channelPeaksDbfs);
            showTime();
            if (opened.frames >= limitOf(opened)) void stop(true);
        }, () => { if (fed.take && take === fed.take) void stop().catch(fail); });
        if (mine !== generation) { capture.discard(); return; }
        // An input faster than the host reads (a 192 kHz interface) would record a take it cannot open.
        if (budget.maxSampleRateHz && capture.rate > budget.maxSampleRateHz) {
            capture.discard();
            throw new RecordingRefused(strings.recordingRateTooHigh.replace('{rate}', String(capture.rate)).replace('{max}', String(budget.maxSampleRateHz)));
        }
        const opened: Take = { capture, budget, started: new Date(), frames: 0, channels: 0 };
        fed.take = opened;
        take = opened;
        showFormat(opened);
        showTime();
        showLiveToggle();
        void followLive(opened);
        await listInputs(capture.inputId);
        if (capture.inputId) deps.save(RECORDING_INPUT_KEY, capture.inputId);
    }

    /** Keeps a take: the port stops the input, cuts the take at the limit and hands the file to the host. */
    async function keep(current: Take, limitReached: boolean): Promise<void> {
        parts.time.textContent = strings.recordingAdding;
        const seconds = await current.capture.keep({
            maxFrames: limitOf(current), name: recordingFileName(current.started), limitReached,
        });
        if (!seconds) announce(strings.recordingEmpty);
    }

    async function stop(limitReached = false): Promise<void> {
        if (finishing) return;
        const current = take;
        if (!current) { close(); return; }
        take = undefined;
        generation++;
        setFinishing(true);
        try { await keep(current, limitReached); } finally { setFinishing(false); hideBar(); }
    }

    /**
     * Another input: a take already under way is kept (as on Stop), then recording goes on from the new input as a
     * new take. Nothing recorded is dropped by a change of input.
     */
    async function switchInput(inputId: string): Promise<void> {
        if (finishing) return;
        const current = take;
        if (current && current.frames > 0) {
            take = undefined;
            generation++;
            setFinishing(true);
            try { await keep(current, false); } finally { setFinishing(false); }
            if (!open) return;
        }
        await begin(inputId);
    }

    parts.stop.onclick = () => { void stop().catch(fail); };
    parts.cancel.onclick = () => { if (finishing) return; close(); announce(strings.recordingCancelled); };
    parts.input.onchange = () => { void switchInput(parts.input.value).catch(fail); };
    parts.liveToggle.onclick = () => {
        liveHidden = !liveHidden;
        deps.save(RECORDING_LIVE_KEY, liveHidden);
        // A folded strip keeps no picture: opened again, it never shows seconds that are no longer the newest.
        if (liveHidden) liveView?.clear();
        showLiveToggle();
        if (take && !liveHidden) void followLive(take);
    };

    return {
        get active() { return open; },
        start(): void {
            // A take is open: its bar's Stop is what the button leads to (it was a click that did nothing).
            if (open) { parts.stop.focus(); return; }
            const reason = port.unavailable();
            if (reason) { announce(reason); return; }
            open = true;
            markRecordButton();
            parts.bar.style.display = 'flex';
            fitPage();
            parts.stop.focus();
            const saved = deps.readSaved(RECORDING_INPUT_KEY);
            void begin(typeof saved === 'string' && saved ? saved : undefined).catch(fail);
        },
    };
}
