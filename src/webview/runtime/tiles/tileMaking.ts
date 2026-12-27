/**
 * Making the rest of the tiles' pictures (python-backend/services/tile_builds.py), from the line under the tile
 * view's controls: how many tiles have a picture kept on disk, how many are left and about how long they take; a
 * button makes them, and while it runs the line counts and a Stop ends it (the pictures made are kept).
 *
 * Nothing is made without the button (the tiles on screen are made as they are shown). The count is asked again when
 * the tiles open, when other recordings are listed or shown, when the pictures of the tiles on screen have come (they
 * are kept too), and when a making ends; a making stops when the tiles close, another folder is opened or what the
 * pictures are made from changes (its pictures would be of the old settings).
 */
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import type { TileBuildStatus, TilePlanResult } from '../../../shared/protocol/generated/backendProtocolSchema';
import type { TileBuildOp, TileBuildRequestMessage, TileBuildResultMessage, TileBuildValues } from '../../../shared/protocol/tileMessages';
import { estimateText } from '../common/estimateText';

/** How often a running making is asked for its count [ms]. */
const FOLLOW_MS = 1000;
/** How long the count waits after the tiles change before it is asked [ms]: a table drawn several times asks once. */
const PLAN_AFTER_MS = 300;

export interface TileMakingDeps {
    /** The tile view's line (entryTableHtml.ts `[data-tiles-make]`). */
    box: HTMLElement;
    strings: UiStrings;
    post(message: TileBuildRequestMessage): void;
    /** The tiles of the view: each a recording (by its path as the panel lists it) and the channel it shows. */
    tiles(): ReadonlyArray<{ filePath: string; channel: number }>;
    scale(): 'log' | 'linear';
    setTimeout(run: () => void, ms: number): number;
    clearTimeout(id: number): void;
}

export interface TileMaking {
    /** The tiles opened: the line is shown and counts. */
    open(): void;
    /** The tiles closed: a making stops. */
    close(): void;
    /** The tiles may be others (the table drawn again): counted again where they are. */
    tilesChanged(): void;
    /** The pictures the screen asked for have come: counted again, unless every tile had its picture at the last count. */
    picturesCame(): void;
    /** What the pictures are made from changed, or another folder is open: a making stops, and the count is asked again. */
    settingsChanged(): void;
    receive(message: TileBuildResultMessage): void;
    inspect(): { shown: boolean; state: string; canMake: boolean; making: boolean };
    dispose(): void;
}

/** What the count says, in words. */
export function tilePlanText(strings: UiStrings, plan: TilePlanResult): string {
    const absent = plan.absent ? ` · ${fillTemplate(strings.tilesMakeAbsent, { n: plan.absent })}` : '';
    if (!plan.todo) return `${fillTemplate(strings.tilesMakeCurrent, { n: plan.kept })}${absent}`;
    const said = fillTemplate(strings.tilesMakeToMake, { kept: plan.kept, total: plan.kept + plan.todo, todo: plan.todo });
    // The backend's own rule (tile_builds.py): the pictures share the processes it makes them with.
    const estimate = plan.secondsPerTile === null ? ''
        : ` · ${fillTemplate(strings.trendEstimate, { time: estimateText(strings, plan.todo * plan.secondsPerTile / Math.max(1, Math.min(plan.jobs, plan.todo))) })}`;
    return `${said}${estimate}${absent}`;
}

export function createTileMaking(deps: TileMakingDeps): TileMaking {
    const { box, strings } = deps;
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = box.querySelector<T>(selector);
        if (!found) throw new Error(`tile making: ${selector} is not in the tile view's line`);
        return found;
    };
    const state = part('[data-tiles-make-state]');
    const make = part<HTMLButtonElement>('[data-action="entry-tiles-make"]');
    const stop = part<HTMLButtonElement>('[data-action="entry-tiles-make-stop"]');

    let open = false;
    /** How many the last count left to make: 0, every tile has its picture; null, not counted (or no more true). */
    let todo: number | null = null;
    /** A making this view started runs (or is being started). */
    let making = false;
    /** Opened and asking whether a making of this panel runs: one that does is this page's to stop meanwhile. */
    let resuming = false;
    let counted = '';
    let planTimer: number | null = null;
    let followTimer: number | null = null;
    /** Each count and each following of a making: a later one makes the earlier one's answer of no use. */
    let round = 0;
    const waiting = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let asked = 0;
    const ask = <K extends TileBuildOp>(op: K): Promise<TileBuildValues[K]> => new Promise<TileBuildValues[K]>((resolve, reject) => {
        const requestId = `tile-build-${++asked}`;
        waiting.set(requestId, { resolve: value => resolve(value as TileBuildValues[K]), reject });
        const named = op === 'plan' || op === 'start' ? { tiles: deps.tiles().map(tile => ({ file: tile.filePath, channel: tile.channel })), scale: deps.scale() } : {};
        deps.post({ type: 'tile-build', requestId, op, ...named });
    });

    const say = (text: string): void => { if (state.textContent !== text) state.textContent = text; };
    const buttons = (): void => {
        make.hidden = making || !todo;
        stop.hidden = !making;
    };
    /** A count that failed offers nothing to make; a start that failed keeps what was counted, to be pressed again. */
    const fail = (error: unknown, keepCount = false): void => {
        making = false;
        if (!keepCount) todo = null;
        say(error instanceof Error ? error.message : String(error));
        buttons();
    };

    /** Which tiles are counted: asked again only when they may be others. */
    const signature = (): string => {
        // Every tile: a filter may change the middle of the list and keep its length and both ends.
        return `${deps.scale()}|${deps.tiles().map(tile => `${tile.filePath}#${tile.channel}`).join('\n')}`;
    };
    const count = (): void => {
        if (planTimer !== null) { deps.clearTimeout(planTimer); planTimer = null; }
        // While the opening status is asked, the count waits for it (it counts the tiles of that moment then).
        if (!open || making || resuming) return;
        const mine = ++round;
        // Pictures that come while this count is on its way may not be in it.
        if (todo === 0) todo = null;
        counted = signature();
        void ask('plan').then(plan => {
            if (mine !== round || !open || making) return;
            todo = plan.todo;
            say(tilePlanText(strings, plan));
            buttons();
        }, error => { if (mine === round) fail(error); });
    };
    const countSoon = (): void => {
        if (planTimer !== null) deps.clearTimeout(planTimer);
        planTimer = deps.setTimeout(() => { planTimer = null; count(); }, PLAN_AFTER_MS);
    };

    const follow = (build: TileBuildStatus): void => {
        if (followTimer !== null) { deps.clearTimeout(followTimer); followTimer = null; }
        const mine = ++round;
        if (build.running) {
            making = true;
            say(fillTemplate(strings.tilesMaking, { done: build.done, total: build.total }));
            buttons();
            followTimer = deps.setTimeout(() => {
                followTimer = null;
                void ask('status').then(status => {
                    if (mine !== round) return;
                    if (status.build) follow(status.build);
                    else ended();
                }, error => { if (mine === round) fail(error); });
            }, FOLLOW_MS);
            return;
        }
        making = false;
        todo = null;
        buttons();
        const said = build.failure ? build.failure
            : build.stopped ? fillTemplate(strings.tilesMakeStopped, { done: build.done, total: build.total })
                : '';
        const failed = build.failed ? fillTemplate(strings.tilesMakeFailed, { n: build.failed }) : '';
        // The count after it, with what the making itself has to say before it.
        const mineAfter = ++round;
        counted = signature();
        void ask('plan').then(plan => {
            if (mineAfter !== round || !open) return;
            todo = plan.todo;
            say([said, failed, tilePlanText(strings, plan)].filter(Boolean).join(' · '));
            buttons();
        }, error => { if (mineAfter === round) fail(error); });
    };

    const stopMaking = (): void => {
        if (followTimer !== null) { deps.clearTimeout(followTimer); followTimer = null; }
        if (!making && !resuming) return;
        making = false;
        resuming = false;
        todo = null;
        buttons();
        round += 1;
        void ask('stop').catch(() => undefined);
    };
    /**
     * Opened: a making of this panel that still runs (the page was made afresh while it ran) is followed again, so
     * its count, Stop, and the stops on closing or other settings are this page's too; otherwise the tiles are counted.
     */
    const resume = (): void => {
        const mine = ++round;
        resuming = true;
        void ask('status').then(status => {
            if (mine !== round || !open) return;
            resuming = false;
            if (status.build?.running && !status.build.stopped) follow(status.build);
            else count();
        }, () => { if (mine === round && open) { resuming = false; count(); } });
    };
    /** The host knows no making of this view's any more (the panel was opened again): count afresh. */
    const ended = (): void => {
        making = false;
        todo = null;
        buttons();
        count();
    };

    const onClick = (event: Event): void => {
        const action = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]')?.getAttribute('data-action');
        if (action === 'entry-tiles-make' && open && !making && todo) {
            making = true;
            const mine = ++round;
            buttons();
            void ask('start').then(build => { if (mine === round) follow(build); }, error => { if (mine === round) fail(error, true); });
        } else if (action === 'entry-tiles-make-stop' && making) {
            if (followTimer !== null) { deps.clearTimeout(followTimer); followTimer = null; }
            const mine = ++round;
            void ask('stop').then(stopped => {
                if (mine !== round || !open) return;
                if (stopped.build) follow(stopped.build);
                else ended();
            }, error => { if (mine === round && open) fail(error); });
        }
    };
    box.addEventListener('click', onClick);

    return {
        open() {
            if (open) return;
            open = true;
            box.hidden = false;
            todo = null;
            say('');
            buttons();
            resume();
        },
        close() {
            if (!open) return;
            open = false;
            box.hidden = true;
            if (planTimer !== null) { deps.clearTimeout(planTimer); planTimer = null; }
            stopMaking();
            round += 1;
        },
        tilesChanged() {
            if (open && !making && signature() !== counted) countSoon();
        },
        picturesCame() {
            if (open && !making && todo !== 0) countSoon();
        },
        settingsChanged() {
            stopMaking();
            if (open) countSoon();
        },
        receive(message) {
            const asking = waiting.get(message.requestId);
            if (!asking) return;
            waiting.delete(message.requestId);
            if ('error' in message) asking.reject(new Error(message.error)); else asking.resolve(message.value);
        },
        inspect: () => ({ shown: !box.hidden, state: state.textContent ?? '', canMake: !make.hidden, making }),
        dispose() {
            box.removeEventListener('click', onClick);
            if (planTimer !== null) deps.clearTimeout(planTimer);
            if (followTimer !== null) deps.clearTimeout(followTimer);
            waiting.clear();
        },
    };
}
