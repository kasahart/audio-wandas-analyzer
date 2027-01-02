/**
 * 「比べ方 ▾」 in the top row (#1479): the comparisons kept under a name, for the folder opened. One press goes back to
 * one: its recordings, base, region, band and steps, as one edit ↶ takes back. One whose recording is not listed now
 * says which, and changes nothing. The table's part of one is entry/entryKept.ts; the session keeps them.
 */
import { ALL_BASE, conditionOf } from '../../../shared/dataset/conditions';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import { presetOf } from '../../../shared/recipe/recipePresets';
import { recipeKey } from '../../../shared/recipe/recipeSteps';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import { secondsSpanText } from '../../../shared/utils/numberText';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { keyRouterFor } from '../../shell/keyRouter';
import type { ComparisonState } from '../../state/comparison';
import type { StepsState } from '../../state/steps';
import { eventTarget } from '../common/domAdapter';
import { comparedKeys, slotFiles } from '../common/entrySlots';
import { hintAttr, type TaskStatusState } from '../common/hintFooter';
import { KEPT_MENU_ID } from '../common/selectionLayoutHtml';
import type { TrackId, TracksStand } from '../common/types';
import type { ComparedPlace, KeptBand, KeptComparison, KeptComparisonList, KeptOfFolder, KeptView } from '../common/keptComparison';
import { heardBandText } from '../playback/bandAudio';
import type { ListenBandState } from '../playback/listenBand';
import { presetName } from '../steps/stepBar';
import type { TrackStageMode } from './trackStageMode';

export interface KeptComparisonsDeps {
    document: Document;
    strings: UiStrings;
    comparison: ComparisonState;
    steps: Pick<StepsState<RecipeDocument>, 'current'>;
    band: Pick<ListenBandState, 'now' | 'off' | 'without' | 'read' | 'set'>;
    /** The files chosen as tracks, read already or not. */
    selection: { readonly paths: readonly string[]; readonly passing: string | null };
    tracks: { ofFile(filePath: string): { readonly id: TrackId; readonly result: { error?: unknown }; readonly runtime: { offsetSeconds: number } } | undefined; indexOf(id: TrackId): number; offsetOf(filePath: string): number };
    actions: {
        setOffset(index: number, seconds: number): void; setShown(filePaths: readonly string[], shown: boolean): void;
        stand(): TracksStand; puttingBack(files: readonly string[], run: () => void): string[]; look(filePath: string): void;
    };
    entry(): { readonly kept: KeptComparisonList; batch<T>(fn: () => T): T; opened(): number; readonly leftOut: KeptOfFolder['leftOut']; loaded(): boolean; isListed(): boolean; rowInfo(line: string): { label: string } };
    /** The arrangement on screen (`COMPARE`: the comparison), and the way to one. */
    arrangement: { now(): string; goTo(stop: string): void };
    stage(): Pick<TrackStageMode, 'whole' | 'chosenStep' | 'open'> | null;
    status(text: string, state: TaskStatusState): void;
}

const COMPARE = 'compare';

/**
 * What ↶ and ↷ put back beside the steps and the region: all of it over a comparison gone back to, of a single change
 * only what it changed (a part left out is not touched, whatever was done to it since).
 */
export interface Beside {
    /** The folder it is of, by the opening it was seen in. */
    opened: number;
    place?: ComparedPlace;
    band?: KeptBand | null;
    offsets?: ReadonlyArray<readonly [string, number]>;
    /** The rows left out of the list. */
    leftOut?: readonly string[];
    /** The order the tracks stood in: one that comes back stands where it did. */
    order?: readonly string[];
    /** Recordings that are to be tracks. */
    tracks: readonly string[];
    arrangement?: string;
    /** The sets made as it was left, which go when it is come back to. */
    made: readonly string[];
    /** The recordings that became tracks in the change made from here: they are none again on the way back. */
    shown: string[];
    /** The recording looked at as it was left: one that became a track is looked at again on the way back. */
    passing?: string | null;
}

export type KeptComparisons = ReturnType<typeof createKeptComparisons>;

export function createKeptComparisons(deps: KeptComparisonsDeps) {
    const { document, strings, comparison, band } = deps;
    /** The one whose name is being changed. */
    let renaming: KeptComparison | null = null;
    /** The one gone back to last, and the one removed last, to be put back. */
    let went = '';
    let removed: { name: string; back(): void } | null = null;
    /** The offsets still to be set: a track gone and come again begins at 0, so each is set once on each track of its file. */
    let wanted = new Map<string, { seconds: number; set?: TrackId }>();
    const menu = (): HTMLDetailsElement | null => document.getElementById(KEPT_MENU_ID) as HTMLDetailsElement | null;
    const popover = (): HTMLElement | null => menu()?.querySelector<HTMLElement>('.tb-menu-popover') ?? null;

    const goTo = (stop: string): void => { if (deps.arrangement.now() !== stop) deps.arrangement.goTo(stop); };
    const bandNow = (): KeptBand | null => { const now = band.now(); return now && { low: now.low, high: now.high, ...(band.without() ? { without: true } : {}), ...(band.off() ? { off: true } : {}), ...(band.read() ? { read: true } : {}) }; };
    /** Its recordings, those of its conditions and its base's group among them: each is compared at its track's offset. */
    const filesOf = (place: ComparedPlace): string[] => [...new Set([...slotFiles(place.slots).filter((file): file is string => file !== null), ...place.members.flatMap(([, files]) => files)])];
    const offsetsOf = (files: readonly string[]): Array<[string, number]> => files.map(file => [file, deps.tracks.offsetOf(file)]);
    function setOffsets(offsets: NonNullable<Beside['offsets']>): void {
        wanted = new Map(offsets.map(([file, seconds]) => [file, { seconds }]));
        settle();
    }
    /** Sets the offsets of the tracks that are there by now. */
    function settle(): void {
        for (const [file, own] of [...wanted]) {
            if (!deps.selection.paths.includes(file)) { wanted.delete(file); continue; }
            const record = deps.tracks.ofFile(file);
            if (!record || record.result.error || own.set === record.id) continue;
            own.set = record.id;
            if (record.runtime.offsetSeconds !== own.seconds) comparison.quietly(() => deps.actions.setOffset(deps.tracks.indexOf(record.id), own.seconds));
        }
    }
    /** The page's side of an edit of the whole comparison (stepBar.ts `whole`). */
    const beside = {
        now: (): Beside => ({ opened: deps.entry().opened(), place: deps.entry().kept.now(true), band: bandNow(), offsets: offsetsOf(deps.selection.paths), leftOut: deps.entry().leftOut.now(), order: deps.actions.stand().files, tracks: [...deps.selection.paths], passing: deps.selection.passing, arrangement: deps.arrangement.now(), made: [], shown: [] }),
        put(given: unknown, from: unknown): string | void { return comparison.quietly(() => putBeside(given as Beside, from as Beside)); },
        /** What of `before`, seen before a change, is another now, alone, with the names of what changed; null: nothing is. */
        changed(this: void, before: Beside): { beside: Beside; what: string[] } | null {
            const now = beside.now(), entry = deps.entry(), was = before.place, is = now.place;
            if (before.opened !== now.opened || !was || !is) return null;
            const said = (value: unknown): string => JSON.stringify(value), listed = said(was.table) !== said(is.table);
            const of = (place: ComparedPlace, base: boolean): ComparedPlace => ({ ...place, table: null, slots: place.slots.map((key, slot) => ((slot === 0) === base ? key : null)), ...(base ? {} : { base: null, groupBase: false, sets: [] }) });
            const compared = !entry.kept.same(of(was, false), of(is, false)), base = !entry.kept.same(of(was, true), of(is, true));
            const leftOut = said([...before.leftOut ?? []].sort()) !== said([...now.leftOut ?? []].sort());
            const band = before.band?.low !== now.band?.low || before.band?.high !== now.band?.high;
            // (A band that went as another of those compared was read: it comes back with the one it was of.)
            const placed = compared || base || (band && before.band?.read === true && was.compared !== is.compared);
            const seconds = new Map(now.offsets), offsets = (before.offsets ?? []).some(([file, own]) => seconds.has(file) && seconds.get(file) !== own);
            // (A recording added to the tracks or taken off them, compared or not.)
            const added = now.tracks.filter(file => !before.tracks.includes(file)), gone = before.tracks.filter(file => !now.tracks.includes(file)), moved = added.length + gone.length > 0;
            if (!placed && !leftOut && !band && !offsets && !moved) return null;
            return {
                what: [...(leftOut ? [strings.editLeftOut] : compared ? [strings.editCompared] : moved && !base ? [strings.editTracks] : []), ...(base ? [strings.editBase] : []), ...(band ? [strings.editBand] : []), ...(offsets ? [strings.editOffset] : [])],
                beside: {
                    opened: before.opened, made: [], shown: added, passing: before.passing ?? null, order: before.order, tracks: gone,
                    // (The grouping and the filters come back where they changed with what is compared, and stay as they are by then where not.)
                    ...(placed ? { place: { ...was, table: listed ? was.table : null } } : {}), ...(leftOut ? { leftOut: before.leftOut } : {}),
                    ...(band ? { band: before.band } : {}), ...(placed || offsets || gone.length ? { offsets: before.offsets } : {}),
                },
            };
        },
    };
    function putBeside(target: Beside, here: Beside): string | void {
        const entry = deps.entry();
        // (Another folder since: its recordings are not that one's.)
        if (target.opened !== entry.opened()) return;
        // The way back is of the same parts.
        for (const part of ['place', 'band', 'offsets', 'leftOut', 'arrangement'] as const) if (target[part] === undefined) delete here[part];
        if (here.place && !target.place?.table) here.place = { ...here.place, table: null };
        const why = target.place ? whyNot(target.place, target.leftOut) : '';
        deps.actions.puttingBack(target.order ?? [], () => {
            entry.batch(() => {
                if (target.leftOut) entry.leftOut.put(target.leftOut);
                if (target.place) here.made = entry.kept.put(target.place);
                entry.kept.dissolve(target.made);
            });
            // (An offset is a track's: a recording of a condition kept with one is a track again for it.)
            const compared = new Set(target.place ? filesOf(entry.kept.now()) : []), placed = (target.offsets ?? []).flatMap(([file, seconds]) => (seconds !== 0 && compared.has(file) ? [file] : []));
            here.shown = [...new Set([...target.tracks, ...placed])].filter(file => !deps.selection.paths.includes(file));
            if (here.shown.length) deps.actions.setShown(here.shown, true);
        });
        const extra = target.shown.filter(file => deps.selection.paths.includes(file));
        const looked = extra.find(file => file === target.passing);
        if (looked !== undefined) deps.actions.look(looked);
        const off = extra.filter(file => file !== looked);
        if (off.length) deps.actions.setShown(off, false);
        here.tracks = here.tracks.filter(file => !deps.selection.paths.includes(file));
        if (target.offsets) setOffsets(target.offsets);
        if (target.arrangement !== undefined) goTo(target.arrangement);
        if (target.place) {
            // (Opening the comparison sets both by itself.)
            comparison.setGroupBase(target.place.groupBase);
            comparison.setCompared(target.place.compared);
        }
        // (After what is compared: one read on a difference is of these recordings.)
        if (target.band !== undefined) band.set(target.band && { low: target.band.low, high: target.band.high }, target.band?.without === true, target.band?.off !== true, target.band?.read === true);
        return why || undefined;
    }

    const viewNow = (recipe: RecipeDocument, files: readonly string[]): KeptView => ({
        region: comparison.region(), band: bandNow(), offsets: offsetsOf(files).filter(([, seconds]) => seconds !== 0), recipe, stage: deps.stage()?.chosenStep() ?? null,
    });
    /** Whether what is compared now is the kept one, but for the step and the recording it is read at. */
    function isNow(item: KeptComparison, place: ComparedPlace): boolean {
        const recipe = deps.steps.current();
        if (!recipe) return false;
        const said = (view: KeptView): string => JSON.stringify([view.region && [view.region.start, view.region.end], view.band && [view.band.low, view.band.high, view.band.without === true, view.band.off === true], [...view.offsets].sort(([a], [b]) => (a < b ? -1 : 1)), recipeKey(view.recipe)]);
        return deps.entry().kept.same(item.place, place) && said(item.view) === said(viewNow(recipe, filesOf(item.place)));
    }
    const canKeep = (): boolean => deps.entry().loaded() && deps.steps.current() !== null && comparedKeys(comparison.slots()).length > 0;

    const join = (names: readonly string[]): string => names.slice(0, 3).join(strings.keptAnd) + (names.length > 3 ? fillTemplate(strings.keptOthers, { n: names.length - 3 }) : '');
    const nameOf = (key: string): string => { const of = conditionOf(key); return of ? of.name || strings.dsFilterBlank : deps.entry().rowInfo(key).label; };
    function comparedText(place: ComparedPlace): { compared: string; base: string } {
        const own = place.slots[0], group = place.base?.group ?? null;
        return { compared: join(comparedKeys(place.slots).map(nameOf)), base: own && !place.groupBase ? nameOf(own) : group === ALL_BASE ? strings.dsBaseGroupMedian.replace('{group}', strings.dsDistAll) : group !== null ? (conditionOf(group)?.name ?? group) || strings.dsFilterBlank : place.members.some(([key, files]) => key === '' && files.length) ? strings.entryBaseGroup : '' };
    }
    /** What a kept comparison is of, in one line. */
    function describe({ place, view }: KeptComparison): string {
        const { compared, base } = comparedText(place), preset = presetOf(view.recipe);
        return [
            base ? fillTemplate(strings.keptOf, { compared, base }) : compared,
            ...(view.region ? [`${strings.stepRegion} ${secondsSpanText(view.region.start, view.region.end)}`] : []),
            ...(view.band ? [fillTemplate(strings.keptBand, { band: heardBandText(view.band, strings.keptWithout) })] : []),
            preset ? presetName(preset.id, strings) : strings.stepPresetCustom,
        ].join(' · ');
    }
    /** `back`: the rows left out by the time it is compared again, where they are to be others than now. */
    function whyNot(place: ComparedPlace, back?: readonly string[]): string {
        const out = deps.entry().kept.notHere(place).filter(item => item.why === 'gone' || !back), of = (why: 'gone' | 'excluded'): string[] => out.filter(item => item.why === why).map(item => item.name);
        const gone = of('gone'), excluded = of('excluded');
        return [...(gone.length ? [fillTemplate(strings.keptGone, { names: join(gone) })] : []), ...(excluded.length ? [fillTemplate(strings.keptExcluded, { names: join(excluded) })] : [])].join(' ');
    }

    function goBack(item: KeptComparison): void {
        const { kept } = deps.entry(), stage = deps.stage(), { place, view } = item;
        const why = whyNot(place);
        if (why) { deps.status(fillTemplate(strings.keptRefused, { name: item.name, why }), 'failed'); return; }
        if (!stage) return;
        const step = view.stage ?? (typeof view.recipe.output === 'string' ? view.recipe.output : undefined);
        const target: Beside = { opened: deps.entry().opened(), place, band: view.band, offsets: filesOf(place).map(file => [file, view.offsets.find(([own]) => own === file)?.[1] ?? 0]), tracks: [], arrangement: COMPARE, made: [], shown: [] };
        const said = fillTemplate(strings.keptBack, { name: item.name });
        if (isNow(item, kept.now())) {
            // (Compared so already: nothing changes but what is on show, and nothing is there to undo.)
            goTo(COMPARE);
            stage.open(step);
            // (The one it is already.)
            comparison.setGroupBase(place.groupBase);
            comparison.setCompared(place.compared);
        } else {
            stage.whole.whole({ recipe: view.recipe, region: view.region, ...(step === undefined ? {} : { stage: step }), beside: target });
            went = item.name;
        }
        close();
        const { gone, more } = kept.changes(place, kept.now());
        const changed = [...(gone.length ? [fillTemplate(strings.keptFewer, { names: join(gone) })] : []), ...(more ? [fillTemplate(strings.keptMore, { n: more })] : [])];
        deps.status([said, ...changed].join(' '), changed.length ? 'failed' : 'done');
    }

    function close(): void { const own = menu(); if (own) own.open = false; }
    const button = (action: string, at: number, text: string, hint: string, more = ''): string => `<button type="button" class="tb-btn" ${action} data-kept="${at}"${hintAttr(hint)}${more}>${text}</button>`;
    function rowHtml(item: KeptComparison, at: number, now: ComparedPlace): string {
        const name = escapeHtml(item.name);
        if (item === renaming) return `<div class="kept-row"><input type="text" class="kept-name" data-kept-rename value="${name}" aria-label="${escapeHtml(fillTemplate(strings.keptRenameField, { name: item.name }))}">${button('data-action="kept-rename-save"', at, escapeHtml(strings.keptRenameSave), strings.keptRenameSave)}</div>`;
        const why = whyNot(item.place), what = describe(item), current = !why && isNow(item, now);
        return `<div class="kept-row"><button type="button" class="tb-btn kept-go" data-action="kept-go" data-kept="${at}"${hintAttr(why || what)}${current ? ' aria-current="true"' : ''}${why ? ' aria-disabled="true"' : ''}>`
            + `<span class="kept-title">${current ? '✓ ' : ''}${name}</span><span class="kept-what${why ? ' is-missing' : ''}">${escapeHtml(why || what)}</span></button>`
            + button('data-action="kept-rename"', at, '✎', strings.keptRename, ` aria-label="${escapeHtml(fillTemplate(strings.keptRenameField, { name: item.name }))}"`)
            + button('data-action="kept-remove"', at, '✕', strings.keptRemove, ` aria-label="${escapeHtml(fillTemplate(strings.keptRemoveOf, { name: item.name }))}"`) + '</div>';
    }
    /** `typed`: the name being typed stays; left out, one is proposed. */
    function render(typed?: string): void {
        const box = popover();
        if (!box) return;
        const { kept } = deps.entry(), list = kept.list(), now = kept.now(), ready = canKeep(), { compared, base } = comparedText(now);
        const proposed = typed ?? (ready ? fillTemplate(base ? strings.keptProposed : '{compared}', { compared, base }) : '');
        const back = deps.stage()?.whole.wholeLast() && went ? `<div class="tb-menu-group"><button type="button" class="tb-btn" data-action="kept-undo"${hintAttr(strings.hintKeptUndo)}>↶ ${escapeHtml(fillTemplate(strings.keptUndo, { name: went }))}</button></div>` : '';
        const restore = removed ? `<div class="tb-menu-group"><button type="button" class="tb-btn" data-action="kept-put-back"${hintAttr(strings.keptRemove)}>↶ ${escapeHtml(fillTemplate(strings.keptPutBack, { name: removed.name }))}</button></div>` : '';
        box.innerHTML = back + restore
            + `<div class="tb-menu-group" role="group" aria-label="${escapeHtml(strings.keptMenu)}">${list.length ? list.map((item, at) => rowHtml(item, at, now)).join('') : `<span class="tb-menu-head">${escapeHtml(strings.keptNone)}</span>`}</div>`
            + `<div class="tb-menu-group kept-new"><label class="tb-menu-head" for="kept-new-name">${escapeHtml(ready ? strings.keptKeepNow : strings.keptNothing)}</label>`
            + `<div class="kept-row"><input type="text" class="kept-name" id="kept-new-name" value="${escapeHtml(proposed)}"${ready ? '' : ' disabled'}><button type="button" class="tb-btn" data-action="kept-keep"${hintAttr(strings.hintKeptKeep)}${ready ? '' : ' disabled'}>${escapeHtml(strings.keptKeep)}</button></div></div>`;
    }
    const field = (selector: string): HTMLInputElement | null => popover()?.querySelector<HTMLInputElement>(selector) ?? null;
    const typedNow = (): string | undefined => field('#kept-new-name')?.value;
    function keep(): void {
        const recipe = deps.steps.current(), name = typedNow()?.trim() ?? '';
        if (!recipe || !canKeep()) return;
        if (!name) { field('#kept-new-name')?.focus(); deps.status(strings.keptNameFirst, 'failed'); return; }
        const own = deps.entry().kept.add(name, viewNow(recipe, filesOf(deps.entry().kept.now())));
        removed = null;
        render();
        popover()?.querySelector<HTMLElement>(`[data-action="kept-go"][data-kept="${deps.entry().kept.list().length - 1}"]`)?.focus();
        deps.status(fillTemplate(strings.keptKept, { name: own }), 'done');
    }
    function endRename(save: boolean): void {
        const item = renaming, name = field('[data-kept-rename]')?.value.trim() ?? '', at = item ? deps.entry().kept.list().indexOf(item) : -1;
        renaming = null;
        if (item && save && name) deps.entry().kept.rename(item, name);
        render(typedNow());
        popover()?.querySelector<HTMLElement>(`[data-action="kept-rename"][data-kept="${at}"]`)?.focus();
    }
    function act(pressed: HTMLElement): void {
        const { kept } = deps.entry(), item = kept.list()[Number(pressed.dataset.kept)];
        const action = pressed.dataset.action;
        if (action === 'kept-go' && item) goBack(item);
        else if (action === 'kept-keep') keep();
        else if (action === 'kept-rename' && item) { renaming = item; render(typedNow()); field('[data-kept-rename]')?.select(); }
        else if (action === 'kept-rename-save') endRename(true);
        else if (action === 'kept-remove' && item) {
            removed = { name: item.name, back: kept.remove(item) };
            render(typedNow());
            popover()?.querySelector<HTMLElement>('[data-action="kept-put-back"]')?.focus();
            deps.status(fillTemplate(strings.keptRemoved, { name: item.name }), 'done');
        } else if (action === 'kept-put-back') { removed?.back(); removed = null; render(typedNow()); popover()?.querySelector<HTMLElement>('.kept-go')?.focus(); }
        else if (action === 'kept-undo') { deps.stage()?.whole.undoWhole(); close(); deps.status(strings.stepUndone, 'done'); }
    }
    return {
        beside, settle,
        /** `run` puts back recordings taken off: their tracks come back as they stood, each in its place and at its offset. */
        puttingBack(stood: TracksStand, run: () => void): void {
            const back = deps.actions.puttingBack(stood.files, run);
            for (const [file, seconds] of stood.offsets) if (back.includes(file)) wanted.set(file, { seconds });
            settle();
        },
        /** The menu's keys and presses, once the top row is there; the answer takes its key context off. */
        attach(): () => void {
            const own = menu(), box = popover(), view = document.defaultView;
            if (!own || !box || !view) return () => undefined;
            // (At the press that opens it: its toggle comes later, and would draw over a name typed at once.)
            own.querySelector('summary')?.addEventListener('click', () => { if (!own.open) { renaming = null; render(); } });
            own.addEventListener('toggle', () => { if (!own.open) renaming = removed = null; });
            box.addEventListener('click', event => { const pressed = eventTarget(event)?.closest<HTMLElement>('[data-action]'); if (pressed) act(pressed); });
            box.addEventListener('keydown', event => {
                if (event.key !== 'Enter' || event.isComposing || !eventTarget(event)?.matches('input')) return;
                event.preventDefault();
                if (eventTarget(event)?.matches('[data-kept-rename]')) endRename(true); else keep();
            });
            return keyRouterFor(view).add({ layer: 'popover', keydown(event) {
                // (An IME's own Esc takes back what it composes.)
                if (event.key !== 'Escape' || !renaming || !own.open || event.isComposing) return false;
                endRename(false);
                return true;
            } });
        },
        /** Shown while a folder's recordings are listed. */
        sync(): void { const own = menu(); if (own) own.hidden = !deps.entry().isListed(); },
        /** A folder is opened, or the list is cleared: what was removed and undone was another's. */
        opened(): void { renaming = null; removed = null; went = ''; wanted.clear(); close(); },
    };
}
