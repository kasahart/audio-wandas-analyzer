/**
 * ＋'s menu on the step bar: the operations that take the Frame here, by what they do; then those that cannot but
 * fit an earlier place, which go there ("goes in before …"); then the rest, greyed, with why. The filter narrows
 * the list; only the list is drawn again as it is typed into (stepMenuListHtml), so the field keeps its IME.
 */
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import { addableOperations, measuresSound, placeOfNew, recipeSteps, TIME_SLICE, wrongRate, type AddableOperation, type RecipeStep } from '../../../shared/recipe/recipeSteps';
import { OPERATION_GROUPS, operationGroup, operationHint, type OperationGroup } from '../../../shared/recipe/operationGuide';
import { INPUT_FRAME } from '../../../shared/recipe/recipeCatalog';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { titledHintAttr as hintAttr } from '../common/hintFooter';
import { earlierPlaces, frameAfter, stepLimits, type StepBarState, type StepBarStrings } from './stepBarModel';
import { hzLabel, paramWords, stepLabel, stepShortName } from './stepLabels';

/** An open ＋ menu: after which step (null: before the first), the Frame there, and the typed filter. */
export interface StepMenuState {
    after: string | null;
    frame: string;
    filter: string;
    /** Opened from a step's "add a step after this", not from ＋: a place after the region on screen is meant so. */
    chosen?: true;
}

/** Where an operation of the menu goes when its place is `after`: a filter before the region (recipeSteps.placeOfNew), unless this very place was chosen (one the menu moved to, for an operation that does not fit there, was not). */
export function menuPlace(menu: StepMenuState, state: StepBarState, recipe: RecipeDocument, operation: string, after: string | null): string | null {
    return menu.chosen && state.regionRange && after === menu.after ? after : placeOfNew(recipe, operation, after);
}

export interface StepMenuContext {
    recipe: RecipeDocument;
    state: StepBarState;
    strings: StepBarStrings;
    /** The optional packages the runtime cannot import. */
    lacks: ReadonlySet<string>;
    /** Comparison only: the region is set from the menu. */
    regionSettable: boolean;
}

/** The menu ＋ after `after` opens: the Frame there, no filter yet. */
export function stepMenuAt(recipe: RecipeDocument, state: StepBarState, after: string | null, chosen = false): StepMenuState {
    const before = after ? recipeSteps(recipe, stepLimits(state)).find(step => step.id === after) : undefined;
    return { after, frame: before ? frameAfter(before) : INPUT_FRAME, filter: '', ...(chosen ? { chosen } : {}) };
}

/**
 * What a key does in the open menu: Esc closes it; Enter in the filter adds the first operation that can go here,
 * except the Enter that ends an IME composition, which only confirms the text.
 */
export function stepMenuKey(event: Pick<KeyboardEvent, 'key' | 'target' | 'isComposing' | 'keyCode'>): 'close' | 'add-first' | null {
    if (event.key === 'Escape') return 'close';
    if (event.key === 'Enter' && (event.target as HTMLElement | null)?.matches?.('[data-step-menu-filter]') && !event.isComposing && event.keyCode !== 229) return 'add-first';
    return null;
}

/** A text as the filter compares it: "band-stop", "band stop" and wandas' `bandstop_filter` are written alike. */
const searched = (text: string): string => text.toLowerCase().replace(/[\s_\-‐‑]+/gu, '');

/** The menu's list, by group, then the earlier places and the operations that cannot go here. */
export function stepMenuListHtml(menu: StepMenuState, context: StepMenuContext): string {
    const { recipe, state, strings, lacks } = context;
    const limits = stepLimits(state);
    const needle = searched(menu.filter);
    const locale = strings.uiLocale;
    const matches = (name: string, id: string, extra = ''): boolean => !needle || [name, operationHint(id, locale), extra].some(text => searched(text).includes(needle));
    const byFrame = new Map<string, AddableOperation[]>();
    const placed = menu.after ? recipeSteps(recipe, limits).find(step => step.id === menu.after) : undefined;
    const channels = placed ? placed.channels : limits.channels;
    const { sampleRate, fastestRate } = placed ?? limits;
    const series = placed && frameAfter(placed) === placed.output ? placed.series : undefined;
    // What can go at a place: by its Frame, channels and sampling rate (a resampling step changes the rate), and
    // whether it is a metric's series.
    const at = (frame: string, where: { channels?: number; sampleRate?: number; fastestRate?: number; series?: string } = { channels, sampleRate, fastestRate, series }): AddableOperation[] => {
        const key = `${frame}|${where.channels ?? ''}|${where.sampleRate ?? ''}|${where.fastestRate ?? ''}|${where.series ?? ''}`;
        let entries = byFrame.get(key);
        if (!entries) { entries = addableOperations(frame, lacks, where.channels, where.sampleRate, where.series, where.fastestRate); byFrame.set(key, entries); }
        return entries;
    };
    const places = earlierPlaces(recipe, state, menu.after);
    const measured = recipeSteps(recipe, limits).some(step => step.series !== undefined && !step.bypassed);
    /** The region on screen, where the operation goes before it though its place is after it: the menu says so. */
    const nextShown = (operation: string, after: string | null): RecipeStep | undefined => (state.regionRange && menuPlace(menu, state, recipe, operation, after) !== after
        ? recipeSteps(recipe, limits).find(step => step.operation === TIME_SLICE) : undefined);
    const here: AddableOperation[] = [], earlier: Array<{ entry: AddableOperation; after: string | null; next?: RecipeStep }> = [], off: AddableOperation[] = [];
    for (const entry of at(menu.frame)) {
        if (!matches(entry.name, entry.operation.id, stepShortName(entry.name, strings))) continue;
        if (!entry.off) { here.push(entry); continue; }
        // (Not a metric where the chain holds one: put before it, it would take the sound from that one.)
        const place = entry.off === 'frame' && !(measured && measuresSound(entry.operation.id)) ? places.find(item => !at(item.frame, item).find(other => other.operation.id === entry.operation.id)?.off) : undefined;
        const there = place ? at(place.frame, place).find(other => other.operation.id === entry.operation.id) : undefined;
        if (place && there) earlier.push({ entry: there, after: place.after, next: nextShown(entry.operation.id, place.after) ?? place.next });
        else off.push(entry);
    }
    // The chip's short name first (so the menu and the added chip say the same), the wandas name beside it.
    const nameHtml = (entry: AddableOperation): string => {
        const short = stepShortName(entry.name, strings);
        return short ? `<span class="step-menu-name">${escapeHtml(short)}</span><span class="step-menu-id">${escapeHtml(entry.name)}</span>` : `<span class="step-menu-name">${escapeHtml(entry.name)}</span>`;
    };
    const item = (entry: AddableOperation, after?: { after: string | null; next?: RecipeStep }): string => {
        const next = after?.next ?? (entry.off ? undefined : nextShown(entry.operation.id, menu.after));
        const output = entry.operation.output === '*' ? menu.frame : entry.operation.output;
        const why = entry.off === 'frame' ? strings.stepOffFrame.replace('{frame}', menu.frame)
            : entry.off === 'metric' ? strings.stepOffMetric
            : entry.off === 'refuses' ? strings.stepOffRefuses.replace('{frame}', menu.frame).replace('{reason}', entry.why ?? '')
            : entry.off === 'channels' ? strings.stepOffChannels
            : entry.off === 'rate' ? strings.stepOffRate.replace('{rate}', hzLabel(Number(entry.why))).replace('{here}', hzLabel(wrongRate(entry.operation.id, sampleRate, fastestRate)?.rate))
            : entry.off === 'unavailable' ? strings.stepOffUnavailable.replace('{packages}', entry.why ?? '')
            : entry.off === 'required' ? strings.stepOffRequired.replace('{params}', entry.operation.params.filter(param => param.required).map(param => paramWords(param.name, strings)).join(', ')) : '';
        const tag = !entry.off && !entry.settable ? `<span class="step-menu-tag">${escapeHtml(strings.stepDefaultsOnly)}</span>` : '';
        // (A name that already says it all is not said twice.)
        const said = operationHint(entry.operation.id, locale), does = said.toLowerCase() === stepShortName(entry.name, strings)?.toLowerCase() ? '' : said;
        const goes = after || next ? strings.stepGoesBefore.replace('{step}', next ? stepLabel(next, strings, state) : '') : '';
        // (Where it goes is said after what it does, not in its place.)
        const hint = goes ? [does, goes].filter(Boolean).join(' · ') : entry.off ? why : does;
        const place = after ? ` data-after="${escapeHtml(after.after ?? '')}"` : '';
        return `<button type="button" class="step-menu-item${entry.off ? ' is-off' : ''}${after ? ' is-earlier' : ''}" data-action="step-add-op" data-op="${escapeHtml(entry.operation.id)}"${place}${entry.off ? ` aria-disabled="true" ${hintAttr(why)}` : ` ${hintAttr(entry.operation.id)}`}>`
            + `<span class="step-menu-line"><span class="step-dot" data-kind="${escapeHtml(output)}" aria-hidden="true"></span>${nameHtml(entry)}${tag}</span>`
            + `<small class="step-menu-hint">${hint ? escapeHtml(hint) : ''}</small></button>`;
    };
    // The region (comparison only): one per chain, set from here while the whole file is compared.
    let regionHere = '', regionEarlier = '', regionOff = '';
    if (context.regionSettable && matches(strings.stepRegion, TIME_SLICE, `${strings.stepRegionPurpose} time_slice`)) {
        const button = (attrs: string, hint: string, classes = ''): string => `<button type="button" class="step-menu-item${classes}" data-action="step-add-op" data-op="${TIME_SLICE}"${attrs}>`
            + `<span class="step-menu-line"><span class="step-dot" data-kind="${INPUT_FRAME}" aria-hidden="true"></span><span class="step-menu-name">${escapeHtml(strings.stepRegion)}</span></span><small class="step-menu-hint">${escapeHtml(hint)}</small></button>`;
        const place = places.find(item => item.frame === INPUT_FRAME);
        if (state.regionRange) regionOff = button(` aria-disabled="true" ${hintAttr(strings.stepRegionThere)}`, strings.stepRegionThere, ' is-off');
        else if (menu.frame === INPUT_FRAME) regionHere = button(` ${hintAttr(strings.stepRegionPurpose)}`, strings.stepRegionPurpose);
        else if (place) regionEarlier = button(` data-after="${escapeHtml(place.after ?? '')}" ${hintAttr(strings.stepRegionPurpose)}`, strings.stepGoesBefore.replace('{step}', place.next ? stepLabel(place.next, strings, state) : ''), ' is-earlier');
    }
    const groupName: Record<OperationGroup, string> = { filter: strings.stepGroupFilter, prepare: strings.stepGroupPrepare, time: strings.stepGroupTime, frequency: strings.stepGroupFrequency, other: strings.stepGroupOther, arrange: strings.stepGroupArrange };
    const groups = OPERATION_GROUPS.map(group => ({ group, html: (group === 'prepare' ? regionHere : '') + here.filter(entry => operationGroup(entry.operation.id) === group).map(entry => item(entry)).join('') })).filter(group => group.html);
    const section = (key: string, title: string, html: string): string => (html ? `<div class="step-menu-group" data-group="${key}"><span class="step-menu-group-name">${escapeHtml(title)}</span>${html}</div>` : '');
    return groups.map(({ group, html }) => section(group, groupName[group], html)).join('')
        + section('earlier', strings.stepMenuEarlier, regionEarlier + earlier.map(({ entry, after, next }) => item(entry, { after, next })).join(''))
        + section('off', strings.stepMenuOff, regionOff + off.map(entry => item(entry)).join(''));
}

/** The menu: its title (the Frame here), the filter and the list. */
export function stepMenuHtml(menu: StepMenuState, context: StepMenuContext): string {
    const { strings } = context;
    return `<div class="step-menu" role="dialog" aria-label="${escapeHtml(strings.stepAdd)}" data-step-menu>`
        + `<div class="step-menu-title">${escapeHtml(strings.stepMenuTitle.replace('{frame}', menu.frame))}</div>`
        + `<input type="search" data-step-menu-filter placeholder="${escapeHtml(strings.stepMenuFilter)}" value="${escapeHtml(menu.filter)}">`
        + `<div class="step-menu-list">${stepMenuListHtml(menu, context)}</div></div>`;
}
