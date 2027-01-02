/**
 * The trend view of the folder table: the levels of the folder's recordings over the time each was made, drawn from
 * the folder's summary table. The table is the host's (summaryHost.ts → python-backend/services/summary_index.py; the
 * browser version's: web/staticSummary.ts):
 * this panel asks for a step by name and shows what came back. It computes nothing and reads no recording; the lines
 * are drawn by the figure service (screens/trendFigure.ts).
 *
 * Nothing is read from the recordings until the person presses Update: opening the view only counts what an update
 * would read (with an estimate) and draws what the table already holds.
 */
import { fillTemplate, rangePopoverStrings, type UiStrings } from '../../../shared/i18n/strings';
import type { SummaryPlanResult, SummaryStatusResult, SummaryTrendResult } from '../../../shared/protocol/generated/backendProtocolSchema';
import type { SummaryNarrowing, SummaryOp, SummaryRequestMessage, SummaryResultMessage, SummaryValues } from '../../../shared/protocol/summaryMessages';
import type { FigureAnswers } from '../../answers/figureRequests';
import type { FigureInspection } from '../../figure/index';
import { trendChannelStyle } from '../../../shared/gui/trendChannelStyle';
import { DIFF_COLOR } from '../../../shared/gui/roleColors';
import { createTrendDiff, createTrendFigure, hasSpread, trendDiffSpec, trendLanes, type TrendBands, type TrendFar, type TrendImage, type TrendLine } from '../../screens/trendFigure';
import { frequencyText, levelText, signedText } from '../../../shared/utils/numberText';
import type { HostInboundMessage } from '../common/hostMessaging';
import { estimateText } from '../common/estimateText';
import { faultText } from '../common/fileFaults';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';

/** How often a running update is asked how far it is. */
const STATUS_MS = 500;
/** The least width the Figure is given (CSS px), and the panel's padding under it (.entry-trend). */
const MIN_WIDTH = 320, UNDER = 8;

export interface TrendPanelDeps {
    document: Document;
    window: Pick<Window, 'setTimeout' | 'clearTimeout'>;
    /** Tells the panel when its room across changes (the window, the side bar): the Figure follows it. Absent: the Figure keeps the width it was drawn at. */
    ResizeObserver?: typeof ResizeObserver;
    /** The folder table's screen (entryTableHtml.ts): its trend chip, and the panel's place in it. */
    screen: HTMLElement;
    strings: UiStrings;
    figures: FigureAnswers;
    post(message: SummaryRequestMessage): void;
    /** The view was opened or closed (its chip, or the switch at the top). */
    openChanged?(open: boolean): void;
    /** A recording was picked in the list of the farthest (its name in the folder, its channel from 0): it is the one picked on every arrangement. */
    picked?(name: string, channel: number): void;
    /** The file a recording of the lists is (its name in the folder; two subfolders may hold one of the same name), or null when the folder table has none. */
    fileOf?(name: string): string | null;
    /** The files, and their channels where not all, the folder table is narrowed to (its filters and exclusions), or null for all: the trend is of these. */
    narrowed?(): SummaryNarrowing[] | null;
    /** How many of the files the trend is of have a time in their names, known before any is read. */
    timed?(): { named: number; all: number };
}

export interface TrendPanel {
    /** What the host says: its replies to the panel, and what changed under the table it reads. */
    follow(this: void, message: HostInboundMessage): void;
    /** Hands the panel a reply from the host. */
    receive(message: SummaryResultMessage): void;
    /**
     * The recordings or their calibrations changed: an open view counts and reads the table again (after a running
     * update, which reads it when it ends). `reset`: another folder is listed, so what is drawn is taken off first.
     */
    refresh(reset?: boolean): void;
    /** Another recording is the one picked now, on any arrangement: the lists show that one, or none until they have it. */
    pickedElsewhere(filePath: string): void;
    /** The theme went light or dark (the own colours were switched): the legend and the lines take the new ones, nothing is read. */
    themeChanged(): void;
    /** The folder table is narrowed to other files: an open view reads the trend of those (no recording is read). */
    narrowedChanged(): void;
    isOpen(): boolean;
    /** Opens the view in the table's place, or closes it, as its chip does. */
    setOpen(open: boolean): void;
    inspect(): { state: string; notes: string; empty: string; updating: boolean; bands: TrendBands; usual: string; far: string[][]; picked: string; diffTitle: string; marked: number | null; figure: FigureInspection | null; diff: FigureInspection | null };
    dispose(): void;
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

/** What the trend leaves out or reads specially, and on a line of its own how the first names' times were read. */
export function trendNotes(strings: UiStrings, trend: SummaryTrendResult, absent: number, narrowed: number | null = null): string {
    const single = trend.lines.filter(line => line.key === undefined).length;
    const counts: Array<[string, number]> = [
        [strings.trendNoteUntimed, trend.untimed], [strings.trendNoteSilent, trend.silent], [strings.trendNoteFailed, trend.failed], [strings.trendNoteSourceChanged, trend.sourceChanged],
        [strings.trendNoteInvalid, trend.invalid], [strings.trendNoteBandsDiffer, trend.bandsDiffer], [strings.trendNoteSingle, single], [strings.trendNoteAbsent, absent],
    ];
    // First, and at 0 too: what is drawn is not the whole folder.
    const only = narrowed === null ? [] : [fillTemplate(strings.trendNoteNarrowed, { n: narrowed })];
    const left = [...only, ...counts.filter(([, count]) => count > 0).map(([words, count]) => fillTemplate(words, { n: count }))].join(' · ');
    const examples = trend.examples.map(example => fillTemplate(strings.trendExample, { name: example.path, time: example.time })).join(' · ');
    return [left, examples && fillTemplate(strings.trendExamples, { list: examples })].filter(Boolean).join('\n');
}

/** The recordings that failed, each by its name with why; how many more there are than are named. */
export function failuresHtml(strings: UiStrings, trend: Pick<SummaryTrendResult, 'failed' | 'failures'>): string {
    const more = trend.failed - trend.failures.length;
    // (Python's texts start with the error's type.)
    return trend.failures.map(({ path, reason }) => `<li title="${escapeHtml(reason)}">${escapeHtml(path)}: ${escapeHtml(faultText(reason.replace(/^\w+(?:Error|Exception): /u, ''), strings))}</li>`).join('')
        + (more > 0 ? `<li>${escapeHtml(fillTemplate(strings.trendFailuresMore, { n: more }))}</li>` : '');
}

/** A distance from usual is of level differences (a recording's dB − the usual's dB): a ratio, no reference to name. */
const DISTANCE_DB = 'dB';

/**
 * A recording far from the usual as its row of the list writes it (#954): its name, its time, its distance (dB, to a
 * tenth) and its band farthest away with that band's difference. The numbers are the backend's (summary_trend._spread).
 */
export function farCells(far: TrendFar): [string, string, string, string] {
    return [far.path, far.time, levelText(far.distance, DISTANCE_DB), `${frequencyText(far.band)} ${signedText(far.difference)}`];
}

/** What the usual is, in the words the screen writes it beside the band pictures (Taro: the user must see what usual is). */
export function usualText(strings: Pick<UiStrings, 'trendUsual'>, images: readonly TrendImage[]): string {
    const kept = images.flatMap(image => (image.spread?.key !== undefined ? [{ channel: image.channel, n: image.spread.usualOf }] : []));
    if (!kept.length) return '';
    // Channels of other counts (a channel some recordings lack) each say theirs.
    const one = new Set(kept.map(item => item.n)).size === 1;
    return fillTemplate(strings.trendUsual, { n: one ? String(kept[0].n) : kept.map(item => `ch${item.channel + 1}: ${item.n}`).join(' / ') });
}

export function createTrendPanel(deps: TrendPanelDeps): TrendPanel {
    const { document, window, screen, strings } = deps;
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = screen.querySelector<T>(selector);
        if (!found) throw new Error(`trend panel: ${selector} is not in the folder table's screen`);
        return found;
    };
    const box = part('[data-trend]');
    const state = part('[data-trend-state]');
    const notes = part('[data-trend-notes]');
    const failures = part('[data-trend-failures]'), failuresList = part('[data-trend-failures-list]');
    const writeFailures = (trend: SummaryTrendResult | null): void => {
        failures.hidden = !trend?.failures.length;
        failuresList.innerHTML = trend ? failuresHtml(strings, trend) : '';
    };
    const empty = part('[data-trend-empty]');
    const host = part('[data-trend-figure]');
    const update = part<HTMLButtonElement>('[data-action="trend-update"]');
    const stop = part<HTMLButtonElement>('[data-action="trend-stop"]');
    const readout = box.querySelector<HTMLElement>('[data-plot-readout]');
    const legend = part('[data-trend-legend]');
    const bandsRow = part('[data-trend-bands]');
    const usual = part('[data-trend-usual]');
    const farBox = part('[data-trend-far]');
    const levelButton = part<HTMLButtonElement>('[data-action="trend-bands-level"]');
    const spreadButton = part<HTMLButtonElement>('[data-action="trend-bands-spread"]');
    const diffBox = part('[data-trend-diff]');
    const diffTitle = part('[data-trend-diff-title]');
    /** The recording picked in a list (its channel and name: the same recording after the trend is read again), if any. */
    let picked: { channel: number; path: string } | null = null;
    /** The file picked elsewhere (the table, the tiles) that no list has shown yet: it is the one picked here once one does. */
    let awaited: string | null = null;
    /** Each row of the lists shown, with the recording it names and its image. */
    let rows = new Map<HTMLElement, { image: TrendImage; spread: NonNullable<TrendImage['spread']>; far: TrendFar }>();
    /** Where the trend is marked now (the picked recording's column), for inspect. */
    let marked: number | null = null;
    /** What the band pictures show, and the trend last read (drawn again as the other when the switch is pressed). */
    let bands: TrendBands = 'level';
    let last: { lines: readonly TrendLine[]; images: readonly TrendImage[] } | null = null;
    /** The switch, the usual's definition and the list of the farthest, as `images` and the switch say. */
    const showSpread = (images: readonly TrendImage[]): void => {
        const can = hasSpread(images);
        bandsRow.hidden = !can;
        const spread = can && bands === 'spread';
        levelButton.setAttribute('aria-pressed', String(!spread));
        spreadButton.setAttribute('aria-pressed', String(spread));
        usual.hidden = !spread;
        usual.textContent = spread ? usualText(strings, images) : '';
        farBox.hidden = !spread;
        rows = new Map();
        farBox.replaceChildren(...(spread ? images : []).flatMap(image => (image.spread?.key !== undefined ? [farTable(image, image.spread, images.length > 1)] : [])));
    };
    /** One image's list: its farthest recordings, farthest first. */
    const farTable = (image: TrendImage, spread: NonNullable<TrendImage['spread']>, named: boolean): HTMLElement => {
        const section = document.createElement('section');
        section.dataset.channel = String(image.channel);
        const title = document.createElement('h4');
        const how = document.createElement('small');
        how.textContent = fillTemplate(strings.trendFarHow, { shown: spread.farthest.length, n: spread.usualOf });
        const name = strings.trendBandsName.replace('{n}', String(image.bands)).replace('{channel}', String(image.channel + 1));
        title.append(named ? `${strings.trendFarTitle} · ${name}` : strings.trendFarTitle, how);
        const hint = document.createElement('p');
        hint.textContent = strings.trendFarPick;
        const table = document.createElement('table');
        const head = document.createElement('tr');
        for (const words of [strings.trendFarRecording, strings.trendFarTime, strings.trendFarDistance, strings.trendFarBand]) {
            const cell = document.createElement('th');
            cell.textContent = words;
            head.append(cell);
        }
        table.append(head, ...spread.farthest.map(far => {
            const row = document.createElement('tr');
            row.dataset.trendFarRow = '';
            row.setAttribute('data-action', 'trend-far-pick');
            rows.set(row, { image, spread, far });
            farCells(far).forEach((text, at) => {
                const cell = document.createElement('td');
                if (at === 2) cell.className = 'num';
                if (at === 0) {
                    // A button, so that the keyboard picks a row too; a press anywhere on the row is the same press.
                    const name = document.createElement('button');
                    name.type = 'button';
                    name.setAttribute('aria-pressed', 'false');
                    name.textContent = text;
                    cell.append(name);
                } else cell.textContent = text;
                row.append(cell);
            });
            return row;
        }));
        section.append(title, hint, table);
        return section;
    };
    /** The channels drawn, each named in its colour; nothing where one channel is all there is to tell apart. */
    let legendOf: readonly TrendLine[] = [];
    const showLegend = (lines: readonly TrendLine[]): void => {
        legendOf = lines;
        const channels = [...new Set(lines.filter(line => line.key !== undefined).map(line => line.channel))].sort((a, b) => a - b);
        legend.replaceChildren(...(channels.length > 1 ? channels : []).map(channel => {
            const item = document.createElement('span');
            item.className = 'entry-trend-legend-item';
            item.dataset.channel = String(channel);
            // The mark is the line as drawn: its colour, and whole, dashed or dotted (trendChannelStyle). The name is in the page's ink: a line's colour may be too faint for words (R5).
            const own = trendChannelStyle(channel);
            const mark = document.createElement('span');
            mark.className = 'entry-trend-legend-mark';
            mark.dataset.line = own.line;
            mark.style.borderTopStyle = own.line;
            mark.style.borderTopColor = own.colour;
            item.append(mark, `ch${channel + 1}`);
            return item;
        }));
    };

    const figure = createTrendFigure({
        document, host, ...(readout ? { readout } : {}), answers: deps.figures, words: { ...strings, deltaPair: strings.trendSpreadPair, range: rangePopoverStrings(strings) }, label: strings.trendLabel,
        lineName: line => `L${line.weighting}eq ch${line.channel + 1}`,
        // A channel has its own colour and line in every lane (R5: a recording without a role has its own; here a line is a channel).
        lineMark: line => trendChannelStyle(line.channel),
        laneName: lane => `L${lane.weighting}eq`,
        imageName: (image, shows) => {
            const name = strings.trendBandsName.replace('{n}', String(image.bands)).replace('{channel}', String(image.channel + 1));
            return shows === 'spread' ? fillTemplate(strings.trendSpreadName, { name }) : name;
        },
    });

    const diff = createTrendDiff({
        document, host: part('[data-trend-diff-figure]'), readout: part('[data-trend-diff-readout]'), answers: deps.figures,
        words: { ...strings, deltaPair: strings.trendSpreadPair, range: rangePopoverStrings(strings) }, label: strings.trendDiffLabel,
        // A difference is green (R5), the theme's as the stylesheet has it.
        colour: () => document.defaultView?.getComputedStyle(box).getPropertyValue('--entry-delta').trim() || DIFF_COLOR,
    });
    /**
     * The picked recording as the lists show it now: its row lit, its column marked on the trend and its difference
     * drawn band by band. While it is not listed (another reading, the levels shown) none of it is shown; it stays
     * picked, and is shown again once it is listed.
     */
    const showPicked = (): void => {
        const listed = awaited === null ? undefined : [...rows.values()].find(({ far }) => deps.fileOf?.(far.path) === awaited);
        if (listed) {
            picked = { channel: listed.image.channel, path: listed.far.path };
            awaited = null;
        }
        const found = picked && bands === 'spread' ? [...rows].find(([, item]) => item.image.channel === picked?.channel && item.far.path === picked.path) : undefined;
        for (const row of rows.keys()) {
            const lit = row === found?.[0];
            row.classList.toggle('is-picked', lit);
            row.querySelector('button')?.setAttribute('aria-pressed', String(lit));
        }
        const spec = found ? trendDiffSpec(found[1].far, found[1].spread, found[1].image.calibrated) : null;
        marked = found ? found[1].far.at : null;
        figure.mark(marked);
        diffBox.hidden = !spec;
        diffTitle.textContent = found && spec ? fillTemplate(strings.trendDiffTitle, { name: found[1].far.path }) : '';
        diff.show(spec, width());
    };

    const waiting = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let asked = 0;
    const ask = <K extends SummaryOp>(op: K): Promise<SummaryValues[K]> => new Promise<SummaryValues[K]>((resolve, reject) => {
        const requestId = `summary-${++asked}`;
        waiting.set(requestId, { resolve: value => resolve(value as SummaryValues[K]), reject });
        const only = op === 'trend' ? deps.narrowed?.() : null;
        deps.post({ type: 'summary', requestId, op, ...(only ? { only } : {}) });
    });

    let open = false;
    /** Each reading of the table: a later one makes an earlier one's replies stale. */
    let reading = 0;
    let updating = false;
    /** Start was asked and the host has not said yet which update runs: there is nothing a Stop could name. */
    let starting = false;
    let timer: number | undefined;
    /** Each following of an update's progress: opening the view again starts another, and the one before ends. */
    let following = 0;

    const say = (text: string): void => { state.textContent = text; };
    const showButtons = (): void => {
        update.hidden = updating;
        stop.hidden = !updating || starting;
    };
    const width = (): number => Math.max(MIN_WIDTH, host.clientWidth || box.clientWidth || MIN_WIDTH);
    /** From the Figure's top to the panel's bottom: where its lanes and their dates stand in sight without scrolling (0: not laid out). */
    const room = (): number => (box.clientHeight ? Math.max(1, box.clientHeight - UNDER - (host.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop)) : 0);
    const draw = (lines: readonly TrendLine[], images: readonly TrendImage[]): void => {
        last = { lines, images };
        showSpread(images);
        figure.show(lines, images, width(), room(), bands);
        // The Figure's place was hidden until now: the width was the box's, its padding included. Shown, it has its own.
        figure.fit(width(), room());
        showPicked();
    };
    // The box is as wide and as high as the screen lets it be whatever is in it: that is the room the Figure has.
    const observer = deps.ResizeObserver ? new deps.ResizeObserver(() => { if (open) { figure.fit(width(), room()); diff.widen(width()); } }) : null;
    observer?.observe(box);
    const fail = (error: unknown): void => {
        say(error instanceof Error ? error.message : String(error));
    };

    /** What is shown is that the names lack a time. */
    let lacking = false;
    /** The last reading found a summary of these files. */
    let kept = false;
    /** Why no line is drawn: fewer than two names hold a time (and how one has to look), no summary yet, or else. `read`: a summary was read already. */
    const showEmpty = (drawn: boolean, read: boolean): void => {
        const { named, all } = deps.timed?.() ?? { named: 2, all: 2 };
        lacking = !drawn && all > 0 && named < 2;
        const few = lacking ? [fillTemplate(strings.trendFewTimed, { named, all }), ...(read ? [] : [strings.trendFewStill])].join(' ') : null;
        empty.hidden = drawn;
        empty.textContent = drawn ? '' : few ?? (read ? strings.trendNoLine : strings.trendNoSummary);
    };
    /** The names are known at once: what is missing in them is said (or no longer is) before anything is read, also while another reading is under way. */
    const sayNames = (): void => {
        if (last?.lines.length) return;
        const names = deps.timed?.();
        if (names && names.all > 0 && names.named < 2) showEmpty(false, kept);
        else if (lacking) { lacking = false; empty.hidden = true; }
    };
    /** Reads what the table holds and what an update would read; `keep` leaves the state line to the caller. */
    const read = async (keep = false): Promise<void> => {
        const mine = ++reading;
        if (!keep) say(strings.trendReading);
        // Asked for with the trend: the count said is of the files this trend was narrowed to.
        const narrowed = deps.narrowed?.()?.length ?? null;
        const [plan, trend] = await Promise.all([ask('plan'), ask('trend')]);
        if (mine !== reading || !open) return;
        // While an update runs the state line is its progress (the view opened again during one).
        if (!keep && !updating) say(planText(strings, plan));
        notes.textContent = trendNotes(strings, trend, plan.absent, narrowed);
        writeFailures(trend);
        const drawn = trendLanes(trend.lines).length > 0;
        kept = trend.rows > 0;
        showEmpty(drawn, kept);
        showLegend(trend.lines);
        draw(trend.lines, trend.images);
    };

    /** One reading at a time: a change told while one is under way (a bulk calibration tells one per recording) is read once, after it. */
    let busy = false;
    let again: { keep: boolean; beside: boolean } | null = null;
    const reread = (keep = false, beside = false): void => {
        sayNames();
        // `beside`: a reading that only follows the table's narrowing has no say on the state line: not of a reading
        // already waiting, nor of one asked for after it (another folder's first reading must still write its count).
        if (busy) {
            if (beside) again ??= { keep, beside };
            else again = { keep: keep || (!!again && !again.beside && again.keep), beside: false };
            return;
        }
        busy = true;
        void read(keep).catch(fail).finally(() => {
            busy = false;
            const next = again;
            again = null;
            if (next && open && !updating) reread(next.keep);
        });
    };

    /** The update that was followed is gone (Python ended, a new one knows of none): Update is there again, and what it had written is read. */
    const lost = (error?: unknown): void => {
        updating = false;
        showButtons();
        if (error === undefined) say(strings.trendLost);
        else fail(error);
        reread(true);
    };

    /** The update's pace since it was first seen: when and how far it was then, and at its last recording. */
    let pace: { build: string; from: number; at: number; time: number; done: number } | null = null;
    /** How long the rest takes by the recordings read since; null until one was read. */
    const secondsLeft = (build: SummaryStatusResult): number | null => {
        const now = Date.now();
        if (pace?.build !== build.buildId) pace = { build: build.buildId, from: now, at: build.done, time: now, done: build.done };
        if (build.done > pace.done) pace = { ...pace, time: now, done: build.done };
        return pace.done > pace.at ? (pace.time - pace.from) / 1000 / (pace.done - pace.at) * (build.total - build.done) : null;
    };

    const follow = (build: SummaryStatusResult, mine = ++following): void => {
        if (!open || mine !== following) return;
        if (build.running) {
            updating = true;
            showButtons();
            const left = secondsLeft(build);
            say(left === null ? fillTemplate(strings.trendProgress, { done: build.done, total: build.total })
                : fillTemplate(strings.trendProgressLeft, { done: build.done, total: build.total, time: estimateText(strings, left) }));
            if (timer !== undefined) window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                timer = undefined;
                void ask('status').then(status => {
                    if (status.build) follow(status.build, mine);
                    else if (open && mine === following) lost();
                }, error => { if (open && mine === following) lost(error); });
            }, STATUS_MS);
            return;
        }
        const was = updating;
        updating = false;
        showButtons();
        if (build.failure) say(build.failure);
        else if (build.stopped) say(fillTemplate(strings.trendStopped, { done: build.done, total: build.total }));
        // What the update wrote is drawn; the state line keeps an update's own last word (an error, where it stopped).
        if (was || build.failure || build.stopped) reread(!!build.failure || build.stopped);
    };

    const setOpen = (next: boolean): void => {
        if (next !== open) { open = next; deps.openChanged?.(open); }
        screen.classList.toggle('is-trend', open);
        box.hidden = !open;
        if (!open) {
            if (timer !== undefined) window.clearTimeout(timer);
            timer = undefined;
            reading++;
            following++;
            figure.hide();
            diff.show(null, width());
            diffBox.hidden = true;
            marked = null;
            return;
        }
        showButtons();
        reread();
        // An update started before the view was closed: its progress comes back while it runs, and one that ended
        // meanwhile gives the Update button back and is read.
        void ask('status').then(status => {
            if (!open) return;
            if (status.build?.running || (updating && status.build)) follow(status.build);
            else if (updating) lost();
        }, error => { if (open && updating) lost(error); });
    };

    const onClick = (event: Event): void => {
        const action = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]')?.getAttribute('data-action');
        if ((action === 'trend-bands-level' || action === 'trend-bands-spread') && open) {
            bands = action === 'trend-bands-spread' ? 'spread' : 'level';
            if (last) draw(last.lines, last.images);
        }
        else if (action === 'trend-far-pick' && open) pick(event);
        else if (action === 'trend-update' && !updating) {
            // (Also when nothing was left to read: the folder is listed again, and what was put into it since is read.)
            updating = true;
            starting = true;
            showButtons();
            void ask('start').then(build => { starting = false; showButtons(); follow(build); }, error => { starting = false; updating = false; showButtons(); fail(error); });
        } else if (action === 'trend-stop' && updating && !starting) {
            void ask('stop').catch(fail);
        }
    };
    /** A row of a list pressed: its recording is picked, or let go of when it was. */
    const pick = (event: Event): void => {
        const row = (event.target as HTMLElement | null)?.closest<HTMLElement>('tr[data-trend-far-row]');
        const item = row ? rows.get(row) : undefined;
        if (!item) return;
        const same = picked?.channel === item.image.channel && picked.path === item.far.path;
        awaited = null;
        picked = same ? null : { channel: item.image.channel, path: item.far.path };
        if (picked) deps.picked?.(picked.path, picked.channel);
        showPicked();
        // Zoomed in elsewhere, its line would be out of sight: the zoom moves to it.
        if (marked !== null) figure.bring(marked);
    };
    screen.addEventListener('click', onClick);

    const panel: TrendPanel = {
        follow(message) {
            if (message.type === 'summary-result') panel.receive(message);
            // A calibration written (one track's, or Calibrate all) changes the lines' levels and their lanes.
            else if (message.type === 'entry-calibration-changed') panel.refresh();
            // Another folder listed (its lines are not the last one's), or files added to the list: counted and read again.
            else if (message.type === 'directory-selection') panel.refresh(message.entry === true && message.filePaths.length > 0);
            // The lines' kept answers are gone with the Python that made them (the browser version): made again.
            else if (message.type === 'summary-gone') panel.refresh();
            // A recording written again on disk: an update has it to read.
            else if (message.type === 'entry-source-changed' && message.current !== true) panel.refresh();
        },
        receive(message) {
            const pending = waiting.get(message.requestId);
            if (!pending) return;
            waiting.delete(message.requestId);
            if ('error' in message) pending.reject(new Error(message.error));
            else pending.resolve(message.value);
        },
        pickedElsewhere(filePath) {
            if (picked && deps.fileOf?.(picked.path) === filePath) return;
            picked = null;
            awaited = filePath;
            if (open) showPicked();
        },
        refresh(reset = false) {
            if (!open) return;
            if (reset) {
                // Another folder's lines and counts are not this one's: off at once, whatever comes next; a reading
                // waiting for the last folder (its update's last word kept) is not this folder's either.
                reading++;
                again = null;
                figure.hide();
                last = null;
                kept = false;
                picked = null;
                awaited = null;
                showSpread([]);
                showPicked();
                showLegend([]);
                notes.textContent = '';
                writeFailures(null);
                empty.hidden = true;
            }
            if (!updating) reread();
        },
        narrowedChanged() {
            // During an update the table is read when it ends, narrowed as the table is then.
            if (open && !updating) reread(true, true);
        },
        themeChanged() {
            showLegend(legendOf);
            figure.repaint();
            diff.repaint();
        },
        isOpen: () => open,
        setOpen: next => { if (next !== open) setOpen(next); },
        inspect: () => ({
            state: state.textContent ?? '', notes: notes.textContent ?? '', empty: empty.hidden ? '' : empty.textContent ?? '', updating, bands, usual: usual.hidden ? '' : usual.textContent ?? '',
            far: farBox.hidden ? [] : [...farBox.querySelectorAll('tr[data-trend-far-row]')].map(row => [...row.children].map(cell => cell.textContent ?? '')),
            picked: picked?.path ?? '', diffTitle: diffBox.hidden ? '' : diffTitle.textContent ?? '', marked,
            figure: figure.inspect(), diff: diff.inspect(),
        }),
        dispose() {
            screen.removeEventListener('click', onClick);
            observer?.disconnect();
            if (timer !== undefined) window.clearTimeout(timer);
            figure.dispose();
            diff.dispose();
        },
    };
    return panel;
}
