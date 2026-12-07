/**
 * The trend view of the folder table: the levels of the folder's recordings over the time each was made, drawn from
 * the folder's summary table. The table is the host's (summaryHost.ts → python-backend/services/summary_index.py):
 * this panel asks for a step by name and shows what came back. It computes nothing and reads no recording; the lines
 * are drawn by the figure service (screens/trendFigure.ts).
 *
 * Nothing is read from the recordings until the person presses Update: opening the view only counts what an update
 * would read (with an estimate) and draws what the table already holds.
 */
import { fillTemplate, rangePopoverStrings, type UiStrings } from '../../shared/i18n/strings';
import type { SummaryPlanResult, SummaryStatusResult, SummaryTrendResult } from '../../shared/protocol/generated/backendProtocolSchema';
import type { SummaryOp, SummaryRequestMessage, SummaryResultMessage, SummaryValues } from '../../shared/protocol/summaryMessages';
import type { FigureAnswers } from '../answers/figureRequests';
import type { FigureInspection } from '../figure/index';
import { createTrendFigure, trendLanes, type TrendLine } from '../screens/trendFigure';

/** How often a running update is asked how far it is. */
const STATUS_MS = 500;
/** A lane's height, and the least width the Figure is given. */
const LANE_PX = 150, MIN_WIDTH = 320;

export interface TrendPanelDeps {
    document: Document;
    window: Pick<Window, 'setTimeout' | 'clearTimeout'>;
    /** The folder table's screen (entryTableHtml.ts): its trend chip, and the panel's place in it. */
    screen: HTMLElement;
    strings: UiStrings;
    figures: FigureAnswers;
    post(message: SummaryRequestMessage): void;
}

export interface TrendPanel {
    /** Hands the panel a reply from the host. */
    receive(message: SummaryResultMessage): void;
    /** The recordings or their calibrations changed: an open view reads the table again. */
    refresh(): void;
    isOpen(): boolean;
    inspect(): { state: string; notes: string; empty: string; updating: boolean; figure: FigureInspection | null };
    dispose(): void;
}

/** A length of time for an estimate, in the largest unit that keeps it a small number ("40 s", "12 min", "3 h"). */
export function estimateText(strings: Pick<UiStrings, 'trendSeconds' | 'trendMinutes' | 'trendHours'>, seconds: number): string {
    if (seconds < 90) return fillTemplate(strings.trendSeconds, { n: Math.max(1, Math.round(seconds)) });
    if (seconds < 90 * 60) return fillTemplate(strings.trendMinutes, { n: Math.round(seconds / 60) });
    return fillTemplate(strings.trendHours, { n: Math.round(seconds / 3600) });
}

/** What an update would read, in words, with how long it would take where the last update timed a row. */
export function planText(strings: UiStrings, plan: SummaryPlanResult): string {
    const todo = plan.new + plan.changed;
    if (!todo) return fillTemplate(strings.trendCurrent, { n: plan.unchanged + plan.failed });
    const said = fillTemplate(strings.trendToRead, { n: todo, new: plan.new, changed: plan.changed });
    if (plan.secondsPerRow === null) return said;
    // The backend's own rule (summary_builds.py): the rows share the processes it computes with.
    const seconds = todo * plan.secondsPerRow / Math.max(1, Math.min(plan.jobs, todo));
    return `${said} · ${fillTemplate(strings.trendEstimate, { time: estimateText(strings, seconds) })}`;
}

/** What the trend leaves out or reads specially, a line each, and how the first names' times were read. */
export function trendNotes(strings: UiStrings, trend: SummaryTrendResult, absent: number): string {
    const single = trend.lines.filter(line => line.key === undefined).length;
    const counts: Array<[string, number]> = [
        [strings.trendNoteUntimed, trend.untimed], [strings.trendNoteSilent, trend.silent], [strings.trendNoteFailed, trend.failed], [strings.trendNoteSourceChanged, trend.sourceChanged],
        [strings.trendNoteInvalid, trend.invalid], [strings.trendNoteSingle, single], [strings.trendNoteAbsent, absent],
    ];
    const left = counts.filter(([, count]) => count > 0).map(([words, count]) => fillTemplate(words, { n: count })).join(' · ');
    const examples = trend.examples.map(example => fillTemplate(strings.trendExample, { name: example.path, time: example.time }));
    return [left, ...examples].filter(Boolean).join('\n');
}

export function createTrendPanel(deps: TrendPanelDeps): TrendPanel {
    const { document, window, screen, strings } = deps;
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = screen.querySelector<T>(selector);
        if (!found) throw new Error(`trend panel: ${selector} is not in the folder table's screen`);
        return found;
    };
    const chip = part<HTMLButtonElement>('[data-action="entry-trend"]');
    const box = part('[data-trend]');
    const state = part('[data-trend-state]');
    const notes = part('[data-trend-notes]');
    const empty = part('[data-trend-empty]');
    const host = part('[data-trend-figure]');
    const update = part<HTMLButtonElement>('[data-action="trend-update"]');
    const stop = part<HTMLButtonElement>('[data-action="trend-stop"]');
    const readout = box.querySelector<HTMLElement>('[data-plot-readout]');

    const figure = createTrendFigure({
        document, host, ...(readout ? { readout } : {}), answers: deps.figures, words: { ...strings, range: rangePopoverStrings(strings) }, label: strings.trendLabel,
        lineName: line => `L${line.weighting}eq ch${line.channel + 1}`,
        laneName: lane => `L${lane.weighting}eq`,
    });

    const waiting = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let asked = 0;
    const ask = <K extends SummaryOp>(op: K): Promise<SummaryValues[K]> => new Promise<SummaryValues[K]>((resolve, reject) => {
        const requestId = `summary-${++asked}`;
        waiting.set(requestId, { resolve: value => resolve(value as SummaryValues[K]), reject });
        deps.post({ type: 'summary', requestId, op });
    });

    let open = false;
    /** Each reading of the table: a later one makes an earlier one's replies stale. */
    let reading = 0;
    let updating = false;
    let timer: number | undefined;

    const say = (text: string): void => { state.textContent = text; };
    const showButtons = (): void => {
        update.hidden = updating;
        stop.hidden = !updating;
    };
    const draw = (lines: readonly TrendLine[]): void => {
        figure.show(lines, Math.max(MIN_WIDTH, host.clientWidth || box.clientWidth || MIN_WIDTH), LANE_PX);
    };
    const fail = (error: unknown): void => {
        say(error instanceof Error ? error.message : String(error));
        update.disabled = false;
    };

    /** Reads what the table holds and what an update would read; `keep` leaves the state line to the caller. */
    const read = async (keep = false): Promise<void> => {
        const mine = ++reading;
        if (!keep) say(strings.trendReading);
        const [plan, trend] = await Promise.all([ask('plan'), ask('trend')]);
        if (mine !== reading || !open) return;
        if (!keep) say(planText(strings, plan));
        update.disabled = plan.new + plan.changed === 0;
        notes.textContent = trendNotes(strings, trend, plan.absent);
        const drawn = trendLanes(trend.lines).length > 0;
        empty.hidden = drawn;
        empty.textContent = drawn ? '' : trend.rows === 0 ? strings.trendNoSummary : strings.trendNoLine;
        draw(trend.lines);
    };

    const follow = (build: SummaryStatusResult): void => {
        if (!open) return;
        if (build.running) {
            updating = true;
            showButtons();
            say(fillTemplate(strings.trendProgress, { done: build.done, total: build.total }));
            timer = window.setTimeout(() => {
                void ask('status').then(status => { if (status.build) follow(status.build); }, fail);
            }, STATUS_MS);
            return;
        }
        const was = updating;
        updating = false;
        showButtons();
        if (build.error) say(build.error);
        else if (build.stopped) say(fillTemplate(strings.trendStopped, { done: build.done, total: build.total }));
        // What the update wrote is drawn; the state line keeps an update's own last word (an error, where it stopped).
        if (was || build.error || build.stopped) void read(!!build.error || build.stopped).catch(fail);
    };

    const setOpen = (next: boolean): void => {
        open = next;
        chip.setAttribute('aria-pressed', String(open));
        screen.classList.toggle('is-trend', open);
        box.hidden = !open;
        if (!open) {
            if (timer !== undefined) window.clearTimeout(timer);
            timer = undefined;
            reading++;
            figure.hide();
            return;
        }
        showButtons();
        void read().catch(fail);
        // An update started before the view was closed is still running: its progress comes back.
        void ask('status').then(status => { if (status.build?.running) follow(status.build); }, () => undefined);
    };

    const onClick = (event: Event): void => {
        const action = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]')?.getAttribute('data-action');
        if (action === 'entry-trend') setOpen(!open);
        else if (action === 'trend-update' && !updating && !update.disabled) {
            updating = true;
            showButtons();
            void ask('start').then(follow, error => { updating = false; showButtons(); fail(error); });
        } else if (action === 'trend-stop' && updating) {
            void ask('stop').catch(fail);
        }
    };
    screen.addEventListener('click', onClick);

    return {
        receive(message) {
            const pending = waiting.get(message.requestId);
            if (!pending) return;
            waiting.delete(message.requestId);
            if ('error' in message) pending.reject(new Error(message.error));
            else pending.resolve(message.value);
        },
        refresh() { if (open && !updating) void read().catch(fail); },
        isOpen: () => open,
        inspect: () => ({ state: state.textContent ?? '', notes: notes.textContent ?? '', empty: empty.hidden ? '' : empty.textContent ?? '', updating, figure: figure.inspect() }),
        dispose() {
            screen.removeEventListener('click', onClick);
            if (timer !== undefined) window.clearTimeout(timer);
            figure.dispose();
        },
    };
}
