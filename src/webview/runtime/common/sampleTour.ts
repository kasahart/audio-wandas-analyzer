import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import type { SampleOpeningMessage } from '../../../shared/samples/sampleOpeningMessage';
import { roleName } from '../../../shared/gui/roleNames';
import type { SampleNote } from './sampleNote';

/**
 * The way through a sample set that opens on its pictures (SampleTour in samples/sampleSet.ts): find a picture that
 * differs, listen to it against the base, compare them, listen to the band of the largest difference, export. The line
 * says the next step alone, and the control it is done with is outlined. The step is worked out from what is on screen
 * and what was heard, never counted: whatever else is done in between is free, and the line says what is next from there.
 */
export type TourStep = 'find' | 'plain' | 'hear' | 'hear-base' | 'number' | 'overlay' | 'band' | 'band-other' | 'export' | 'end';

/** A line compared; `filePath` null: a group of recordings, which is no recording to hear and may hold any of them. */
export interface TourLine { filePath: string | null; key: string; name: string; slot: number }

/** What the page shows and plays now. */
export interface TourPage {
    arrangement: string;
    /** Whether a press on a role's button at the bottom plays it here (else it only goes to it). */
    rolePlays: boolean;
    /** The recording picked in the list or among the pictures (`slot` -1: it has no number). */
    picked: TourLine | null;
    /** What is compared now, and the base; null: none. */
    compared: TourLine | null;
    base: TourLine | null;
    /** The recording that sounds, whether its sound is only on its way (being read or made), and whether it is through a band. */
    sounding: string | null;
    making: boolean;
    band: boolean;
}

export interface TourFacts {
    /** Whether a recording is picked or compared, whether a sound was added to it or to its base, and whether it is compared. */
    picked: boolean;
    differs: boolean;
    numbered: boolean;
    comparing: boolean;
    exported: boolean;
    heard: { compared: boolean; base: boolean };
    heardBand: { compared: boolean; base: boolean };
}

export function tourStep(facts: TourFacts): TourStep {
    if (facts.exported) return 'end';
    if (!facts.picked) return 'find';
    if (!facts.differs) return 'plain';
    if (facts.comparing && facts.numbered) {
        const { compared, base } = facts.heardBand;
        return compared && base ? 'export' : compared || base ? 'band-other' : 'band';
    }
    return !facts.heard.compared ? 'hear' : !facts.heard.base ? 'hear-base' : !facts.numbered ? 'number' : 'overlay';
}

const NUMBER: Record<TourStep, 1 | 2 | 3 | 4 | 5> = { find: 1, plain: 1, hear: 2, 'hear-base': 2, number: 3, overlay: 3, band: 4, 'band-other': 4, export: 5, end: 5 };

export interface SampleTourDeps {
    document: Document;
    strings: UiStrings;
    note: SampleNote;
    page(): TourPage;
    requestAnimationFrame(run: () => void): void;
    now(): number;
    after(run: () => void, ms: number): void;
}

/** A sound counts as heard once it has played this long (ms): less is a slip, or the last instant of a recording (#1559). */
export const HEARD_MS = 1000;

export interface SampleTourGuide {
    begin(tour: NonNullable<SampleOpeningMessage['tour']>): void;
    end(): void;
    /** What is compared, on screen or playing may have changed. */
    sync(): void;
    /** The comparison was exported. */
    exported(): void;
    /** What "Show the answer" opens; null: no way is being gone. */
    answer(): SampleOpeningMessage | null;
}

export function createSampleTour(deps: SampleTourDeps): SampleTourGuide {
    const { document, strings, note } = deps;
    let tour: NonNullable<SampleOpeningMessage['tour']> | null = null;
    let exported = false, asked = false, said = '';
    /** The pair the sounds were heard of: with another recording or base they are to be heard again. */
    let pair = '';
    let heard = new Set<string>(), heardBand = new Set<string>();
    /** The recording the way is gone with: the last one picked. */
    let last: TourLine | null = null;
    /** Those with an added sound that were picked or compared so far. */
    let found = new Set<string>();
    /** What sounds now, and since when. */
    let since: { file: string; band: boolean; at: number } | null = null;
    /** Sounded already as the pair came to be: that press was for something else. */
    let before: string | null = null;

    /** The recording the next step is about: the one compared, or one picked since that is to be given its number yet. */
    function ofNow(page: TourPage): TourLine | null {
        const { picked, compared, base, arrangement } = page;
        // (The base picked to be heard, or a pick that is gone, leaves the way where it was.)
        if (picked && picked.key !== base?.key) last = picked;
        if (arrangement === 'compare' && compared) return compared;
        return last && last.key !== base?.key && last.key !== compared?.key ? { ...last, slot: -1 } : compared;
    }
    let looking = false;
    function again(): void {
        if (looking) return;
        looking = true;
        deps.after(() => { looking = false; sync(); }, 100);
    }
    function listen(page: TourPage): void {
        const own = ofNow(page), now = `${own?.filePath ?? own?.name ?? ''}\n${page.base?.filePath ?? ''}`;
        if (now !== pair) {
            pair = now;
            heard = new Set();
            heardBand = new Set();
            since = null;
            before = page.sounding === own?.filePath ? null : page.sounding;
        }
        if (page.sounding !== before) before = null;
        const band = page.band && page.arrangement === 'compare';
        if (page.sounding === null || page.sounding === before) { since = null; return; }
        // (Nothing tells of the moment a sound begins: it is looked for again until it has.)
        if (page.making) { since = null; again(); return; }
        if (since?.file !== page.sounding || since.band !== band) {
            since = { file: page.sounding, band, at: deps.now() };
            const own = since;
            deps.after(() => { if (since === own) sync(); }, HEARD_MS);
            return;
        }
        // (Looked at a little early, as a timer can be: once more, or nothing would ask again.)
        if (deps.now() - since.at < HEARD_MS) { again(); return; }
        heard.add(since.file);
        if (band) heardBand.add(since.file);
    }

    /** The first of these on screen. */
    const shown = (...selectors: string[]): HTMLElement | null => selectors.flatMap(selector => [...document.querySelectorAll<HTMLElement>(selector)]).find(item => item.getClientRects().length > 0) ?? null;
    function mark(control: HTMLElement | null): void {
        for (const item of document.querySelectorAll('[data-next]')) if (item !== control) item.removeAttribute('data-next');
        if (control && control.dataset.next !== strings.sampleTourNext) control.dataset.next = strings.sampleTourNext;
    }

    function paint(): void {
        asked = false;
        if (!tour) return;
        const page = deps.page(), { base, arrangement } = page, { addedPaths } = tour;
        listen(page);
        const compared = ofNow(page), numbered = (compared?.slot ?? -1) > 0;
        const of = (set: ReadonlySet<string>): { compared: boolean; base: boolean } => ({ compared: !compared?.filePath || set.has(compared.filePath), base: !base?.filePath || set.has(base.filePath) });
        const inBand = of(heardBand), comparing = arrangement === 'compare';
        const step = tourStep({
            picked: !!compared, differs: [compared, base].some(line => !!line && (line.filePath === null || addedPaths.includes(line.filePath))), numbered, comparing, exported,
            // (A recording with no numbered role has no button at the bottom to hear it by.)
            heard: { ...of(heard), compared: of(heard).compared || (compared?.slot ?? 0) > 3 }, heardBand: inBand,
        });
        // (Without a number it has no button at the bottom: its own ▶ is the one to press.)
        const played = page.rolePlays && numbered, role = roleName(numbered && compared ? compared.slot : 1, strings), overTable = shown('.entry-screen.is-max [data-action="entry-open"]');
        const words = { name: compared?.name ?? '', base: base?.name ?? strings.entryBase, slot: String(compared?.slot ?? 1) };
        const text: Record<TourStep, () => string> = {
            find: () => fillTemplate(strings.sampleTourPick, words),
            plain: () => fillTemplate(strings.sampleTourPlain, words),
            hear: () => fillTemplate(played ? strings.sampleTourHear : strings.sampleTourHearRow, words),
            'hear-base': () => fillTemplate(page.rolePlays ? strings.sampleTourHearBase : strings.sampleTourHearBaseRow, words),
            number: () => fillTemplate(strings.sampleTourNumber, words),
            overlay: () => fillTemplate(strings.sampleTourOverlay, { ...words, button: overTable ? strings.entryOpen : strings.arrangeCompare }),
            band: () => fillTemplate(strings.sampleTourHearBand, { read: strings.stageConclusionRead, role, base: strings.entryBase }),
            'band-other': () => fillTemplate(strings.sampleTourHearOther, { role: inBand.compared ? strings.entryBase : role }),
            export: () => fillTemplate(strings.sampleTourSave, { button: strings.stageConclusionHandOver }),
            end: () => fillTemplate(strings.sampleTourEnd, { add: strings.addMenu }),
        };
        // The last of them differs where a linear axis has no room for it: the axis is changed first, then it is looked for (#1586).
        for (const line of [page.picked, compared]) if (line?.filePath && addedPaths.includes(line.filePath)) found.add(line.filePath);
        const axis = shown('[data-entry-conds] [data-action="frequency-scale"]'), { lowPath } = tour;
        const low = arrangement === 'tiles' && axis && lowPath && !found.has(lowPath) && found.size === addedPaths.length - 1 ? (axis.dataset.frequencyScale === 'log' ? 'find' : 'axis') : null;
        // (Where the row has no room for it, it is in the row's “…”.)
        const menu = low === 'axis' ? axis?.closest<HTMLDetailsElement>('[data-entry-more]') ?? null : null;
        const names = [strings.sampleTourFind, strings.sampleTourListen, strings.sampleTourCompare, strings.sampleTourBand, strings.sampleTourExport];
        const at = low ? NUMBER.find : NUMBER[step], label = fillTemplate(strings.sampleTourStep, { n: String(at), name: names[at - 1] });
        const line = low === 'axis' ? fillTemplate(menu ? strings.sampleTourLowMenu : strings.sampleTourLow, { button: strings.btnFrequencyLinear }) : low ? fillTemplate(strings.sampleTourLowFind, words) : text[step]();
        if (said !== label + line) { said = label + line; note.show(line, { label, answer: at < 4 }); }
        const stop = (name: string): string => `[data-action="arrange-stop"][data-stop="${name}"]`, chip = (slot: number): string => `[data-action="role-chip"][data-slot="${slot}"]`;
        // Where the role's button does not play, the recording's own ▶ does; with that ▶ out of the page, the role's button goes to it.
        const listenTo = (line: TourLine | null, slot: number, byRole: boolean): HTMLElement | null => (byRole || !line ? null : shown(`[data-action="entry-row-play"][data-key="${CSS.escape(line.key)}"]`, `.track-row[data-file-path="${CSS.escape(line.filePath ?? '')}"] [data-action="toggle-playback"]`)) ?? shown(chip(slot));
        const control: Record<TourStep, () => HTMLElement | null> = {
            find: () => shown(arrangement === 'tiles' ? '[data-entry-tiles]' : stop('tiles')),
            plain: () => shown(arrangement === 'tiles' ? '[data-entry-tiles]' : stop('tiles')),
            hear: () => listenTo(compared, compared?.slot ?? 1, played),
            'hear-base': () => listenTo(base, 0, page.rolePlays),
            number: () => shown(`[data-action="entry-row-slot"][data-slot="1"][data-key="${CSS.escape(compared?.key ?? '')}"]`, `.track-roles[data-file-path="${CSS.escape(compared?.filePath ?? '')}"] [data-slot="1"]`),
            overlay: () => overTable ?? shown(stop('compare')),
            band: () => shown('[data-action="stage-delta-listen"]', '[data-action="stage-delta-read"]:not([aria-disabled="true"])'),
            'band-other': () => shown(inBand.compared ? '[data-action="stage-delta-listen-base"]' : '[data-action="stage-delta-listen"]'),
            export: () => shown('[data-action="stage-conclusion-report"]'),
            end: () => null,
        };
        mark(low === 'axis' ? (menu && !menu.open ? menu.querySelector('summary') : axis) : control[low ? 'find' : step]());
    }
    // Two frames: what changed is drawn on the first, and the control to press may come with it.
    function ask(): void {
        if (asked) return;
        asked = true;
        deps.requestAnimationFrame(() => deps.requestAnimationFrame(paint));
    }
    function sync(): void {
        if (!tour) return;
        listen(deps.page());
        ask();
    }
    // (The axis of the pictures is no change of what is compared or heard: nothing else tells of it.)
    document.addEventListener('click', event => { if ((event.target as Element | null)?.closest?.('[data-action="frequency-scale"]')) sync(); });
    // (Nor of the row giving it to its "…", or taking it back, as its room changes.)
    const over = document.querySelector('[data-entry-more-over]'), Observer = document.defaultView?.MutationObserver;
    if (over && Observer) new Observer(() => { sync(); }).observe(over, { childList: true });
    document.addEventListener('toggle', event => { if ((event.target as Element | null)?.matches?.('[data-entry-more]')) sync(); }, true);
    return {
        sync,
        begin(next) {
            tour = next;
            found = new Set();
            exported = false;
            pair = said = '';
            last = null;
            ask();
        },
        end() {
            tour = null;
            since = null;
            mark(null);
        },
        exported() {
            if (!tour) return;
            exported = true;
            ask();
        },
        answer: () => tour?.answer ?? null,
    };
}
