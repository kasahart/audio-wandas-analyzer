/**
 * The comparison's own markup around its Figure: the controls, the headline's notes, the base group's gate and the
 * legend. The plots themselves are the Figure's (screens/compareOverlay.ts, screens/triggerLanes.ts): nothing is drawn
 * here.
 */
import { secondsSpanText } from '../../../shared/utils/numberText';
import { SETTLING_S } from '../../../shared/recipe/settledStart';
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { ROLE_COLORS } from '../../../shared/gui/roleColors';
import { type LegendItem } from './comparePanes';
import type { LevelInput } from '../common/figureModel';
import { MEMBER_LINES_MOST } from '../../charts/compareOverlay';
import type { GroupSpread } from './trackStageModel';
import type { StageView } from '../../../shared/protocol/backendProtocol';

/** A recording on screen as the comparison has it: its own colour and what its levels are in. */
export interface StageTrack {
    /**
     * The line (#1027): the row key of the slot it is drawn for (`file#ch2`), so two channels of one file are two
     * lines; a file of one channel, or one in no slot, its path. Every role, colour, name and picture is the line's.
     */
    key: string;
    /** Its recording's file, which the host reads. */
    filePath: string;
    color: string;
    input?: LevelInput;
    /** The line is a condition (`key`): its recordings, and whether each could be read. */
    members?: ReadonlyArray<{ key: string; read: boolean }>;
}

/** The mode's own elements: its root (controls, legend, the Figure's hosts) and the step bar in it. */
export interface StageDom {
    root: HTMLElement;
    panel: HTMLElement;
    bar: HTMLElement;
    /** An element of the mode's markup, which is always there. */
    query: <T extends Element>(selector: string) => T;
}

/** The mode's markup under its root; `query` finds its parts. */
export function stageDom(root: HTMLElement, bar: HTMLElement): StageDom {
    const query = <T extends Element>(selector: string): T => {
        const found = root.querySelector<T>(selector);
        if (!found) throw new Error(`track stage: no ${selector} in its markup`);
        return found;
    };
    return { root, bar, panel: query<HTMLElement>('[data-stage-panel]'), query };
}

/** The layout and difference toggles: images cannot be overlaid, and without a compared file there is no difference. */
export function paintStageControls(dom: StageDom, view: { overlaid: boolean; images: boolean; showDiff: boolean; overlay: boolean; measuredAgainstBase: boolean; nothingCompared: boolean; baseEach?: boolean; events?: boolean; spread: GroupSpread | null }, strings: Pick<UiStrings, 'stageSpreadTooMany'>): void {
    const layout = dom.query<HTMLButtonElement>('[data-action="stage-layout"]');
    // A pressed toggle is drawn as on, so its words name what is on and stay the same.
    layout.setAttribute('aria-pressed', String(!view.overlaid));
    // Images cannot be overlaid: the toggle has nothing to offer then.
    layout.hidden = view.images;
    const diffButton = dom.query<HTMLButtonElement>('[data-action="stage-diff"]');
    diffButton.setAttribute('aria-pressed', String(view.showDiff));
    diffButton.hidden = !view.overlay || view.measuredAgainstBase || !!view.baseEach || !!view.events;
    diffButton.disabled = view.nothingCompared;
    // A base group's spread: which of its three is on; one that needs a line a recording says why it cannot be with too many.
    dom.query<HTMLElement>('[data-stage-spread]').hidden = !view.spread;
    dom.query<HTMLElement>('[data-stage-band-of]').hidden = !view.spread?.bandOf;
    if (!view.spread) return;
    for (const button of dom.root.querySelectorAll<HTMLButtonElement>('[data-action="stage-band-of"]')) button.setAttribute('aria-pressed', String(button.dataset.bandOf === view.spread.bandOf));
    const { shown, count } = view.spread;
    for (const button of dom.root.querySelectorAll<HTMLButtonElement>('[data-action="stage-spread"]')) {
        const none = count > MEMBER_LINES_MOST && button.dataset.spread !== 'band';
        button.setAttribute('aria-pressed', String(button.dataset.spread === shown));
        button.setAttribute('aria-disabled', String(none));
        button.title = none ? strings.stageSpreadTooMany.replace('{n}', String(MEMBER_LINES_MOST)) : '';
    }
}

/** A base group too large to scan unasked: its button says how many recordings and about how long. */
export function paintBaseGate(dom: StageDom, strings: Pick<UiStrings, 'entryMinutes' | 'entrySeconds' | 'stageBaseScan' | 'stageConditionsScan'>, gate: { gated: boolean; count: number; /** Conditions compared are among them. */ conditions?: boolean; ms: number }): void {
    dom.query<HTMLElement>('[data-stage-base-gate]').hidden = !gate.gated;
    dom.root.dataset.baseGate = gate.gated ? String(gate.count) : '';
    if (!gate.gated) return;
    const seconds = Math.ceil(gate.ms / 1000);
    const time = seconds >= 60 ? strings.entryMinutes.replace('{n}', String(Math.ceil(seconds / 60))) : strings.entrySeconds.replace('{n}', String(seconds));
    dom.query<HTMLElement>('[data-action="stage-base-scan"]').textContent = (gate.conditions ? strings.stageConditionsScan : strings.stageBaseScan).replace('{n}', String(gate.count)).replace('{time}', time);
}

/** How a recording is named in the legend and the readout. */
type Named = (path: string, slot: number | undefined) => Pick<LegendItem, 'label' | 'value' | 'memo' | 'chipHtml' | 'offset'>;

/**
 * The notes in the row over the plots (its numbers are the pointer's readout, R7; a Δ's headline is the Figure's own):
 * the recording measured against, or what to do while nothing is compared; then the steps bypassed and the region.
 * Empty while computing.
 */
export function stageModeHeadline(frame: { strings: Pick<UiStrings, 'stageVsBase' | 'stageChooseRoles' | 'stageChooseInList' | 'stepBypassing' | 'stepRegion'>; waiting: boolean; referencePath: string | null; comparePath: string | null; /** A recording is given its number in the list beside: one is there, or the base is the one recording on show. */ inList: boolean; named: Named }, bypassed: readonly string[], region: { start: number; end: number } | null): string {
    const { strings, waiting, referencePath, comparePath, inList } = frame;
    // While computing, the plots say so (with the files in): the headline waits for the levels.
    let text = waiting ? ''
        // Nothing compared: none is given a number by itself, and the list says where one is (D11; #1522).
        : inList && !comparePath ? strings.stageChooseInList
        : referencePath ? strings.stageVsBase.replace('{file}', () => { const base = frame.named(referencePath, 0); return base.offset ? `${base.label} (${base.offset.text})` : base.label; })
        // No compare role yet: the lines are there, but nothing to measure against a base; the legend's chips set one.
        : comparePath ? '' : strings.stageChooseRoles;
    // The steps bypassed are named: what is drawn is the chain without them.
    if (bypassed.length && !waiting) text += strings.stepBypassing.replace('{ops}', bypassed.join(', '));
    // The part of the files compared, while a region is set.
    if (region && !waiting && comparePath) text += ` · ${strings.stepRegion} ${secondsSpanText(region.start, region.end)}`;
    // With nothing named before them, the bypassed steps and the region lead.
    return text.replace(/^\s*(·\s*)?/, '');
}

/** Colour is the role's: a recording without one has its own (`fallback`, the track's colour), its name in the legend too. */
export const colorOf = (role: (path: string) => number | undefined, path: string, fallback: string): string => ROLE_COLORS[role(path) ?? -1] ?? fallback;

/** The legend: the base (with how a group's curve is made), the recordings compared in their slots' order (whichever is the one compared now), the others on screen. */
export function overlayLegendItems(frame: { comparePath: string | null; referencePath: string | null; role: (path: string) => number | undefined; /** A line's slot, numbered or not: their order. */ slot?: (path: string) => number | undefined; /** The compared recording's own colour, where its role has none. */ comparedColour?: string; named: Named; strings: Pick<UiStrings, 'stageBaseNoLine' | 'stageBaseAggregate'> }, others: readonly StageTrack[], base: {
    title: string;
    /** A base group (not a slot-0 file): its ▾ says how its curve is made. */
    group: boolean;
    /** The base slot's recording, when the base is that one recording (not a group): its legend item is a recording's, with its role chip and ▶ (#538, #454). */
    recording?: string;
    /** That recording's words after its role (the base's heading less "Base · ": its name and who was left out why). */
    recordingTitle?: string;
    /** What the ▾ says (the median, or each waveform as is); the median without it. */
    aggregate?: string;
    /** How many of a group's recordings stand at a time offset. */
    offset?: LegendItem['offset'];
    /** What is heard for a group's median (common/nearest.ts), and whether it plays. */
    near?: LegendItem['near'];
    gated: boolean;
    count: number;
    held: boolean;
    playable: (path: string) => Pick<LegendItem, 'path' | 'playing'>;
}): LegendItem[] {
    const { comparePath, referencePath, strings } = frame;
    const roleColor = (path: string, fallback: string): string => colorOf(frame.role, path, fallback);
    const at = (path: string): number => (frame.slot ?? frame.role)(path) ?? Infinity;
    const recordings = [
        ...(comparePath ? [{ path: comparePath, item: { color: roleColor(comparePath, frame.comparedColour ?? ROLE_COLORS[1]), ...frame.named(comparePath, frame.role(comparePath)), active: true, held: base.held, ...base.playable(comparePath) } }] : []),
        ...others.map(track => ({ path: track.key, item: { color: roleColor(track.key, track.color), ...frame.named(track.key, frame.role(track.key)), ...base.playable(track.key) } })),
    ].sort((a, b) => (at(a.path) === at(b.path) ? 0 : at(a.path) - at(b.path)));
    return [
        // A base group not analysed is not drawn, as its entry says. (Measured against the base slot's recording, the base has no line.)
        ...(comparePath && !referencePath && !base.group && base.recording ? [{ color: ROLE_COLORS[0], ...frame.named(base.recording, 0), ...(base.recordingTitle ? { label: base.recordingTitle } : {}), ...base.playable(base.recording) }] : []),
        ...(comparePath && !referencePath && !(!base.group && base.recording) ? [{ color: ROLE_COLORS[0], label: base.title + (base.gated ? strings.stageBaseNoLine : ''), ...(base.offset ? { offset: base.offset } : {}), ...(base.near ? { near: base.near } : {}),
            ...(base.group ? { trailingHtml: `<button type="button" class="tb-link stage-base-more" data-action="stage-base-info" aria-label="${escapeHtml(base.aggregate ?? strings.stageBaseAggregate)}">▾</button>` } : {}) }] : []),
        ...recordings.map(({ item }) => item),
    ];
}

/**
 * Writes the legend unless it is what was written, or a role chip's menu is open (drawn again once it closes); a
 * focused ▶ or role chip is focused again once drawn anew. Returns what the legend now holds.
 */
export function writeStageLegend(legend: HTMLElement, html: string, written: string, document: Document): string {
    // Compared with what was written, not with innerHTML (which the browser serializes its own way): a redraw while
    // playing leaves the legend's buttons, and the focus on them, in place.
    if (written === html || legend.querySelector('details.role-chip[open]')) return written;
    // A focused ▶ or role chip is focused again once drawn anew (its ■ / role changed under the keyboard).
    const focused = legend.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    const path = focused?.closest<HTMLElement>('[data-path], [data-file-path]');
    const again = focused?.closest('[data-action="stage-base-nearest"]') ? '[data-action="stage-base-nearest"]' : path ? (path.dataset.path !== undefined ? `[data-action="compare-play"][data-path="${CSS.escape(path.dataset.path)}"]` : `details.role-chip[data-file-path="${CSS.escape(path.dataset.filePath ?? '')}"] > summary`) : null;
    legend.innerHTML = html;
    if (again) legend.querySelector<HTMLElement>(again)?.focus();
    return html;
}

/** What a plot says while its picture is waited for: how many recordings are still analysed, and that what is drawn meanwhile is of the conditions before. */
export function waitingText(strings: Pick<UiStrings, 'figureAnalysing' | 'figureDrawing' | 'figureBefore'>, before: boolean, left: number, of: number): string {
    const doing = left > 0 ? strings.figureAnalysing.replace('{n}', String(of)).replace('{left}', String(left)) : strings.figureDrawing;
    return before ? strings.figureBefore.replace('{doing}', doing) : doing;
}
type MisfitStrings = Pick<UiStrings, 'stageRegionEnd' | 'stageTooShort' | 'stageRegionOutside' | 'stageNoMemory' | 'stageNoOverlap' | 'stageUnsettled' | 'stageOrder'>;
/** Why a recording has no picture, in the app's words where it has them (ScanResult.misfit). */
function misfitText(strings: MisfitStrings, why: string | undefined): string | undefined {
    return why === 'region-end' ? strings.stageRegionEnd : why === 'too-short' ? strings.stageTooShort
        : why === 'region-outside' ? strings.stageRegionOutside : why === 'no-overlap' ? strings.stageNoOverlap
        : why === 'no-memory' ? strings.stageNoMemory : why === 'unsettled' ? strings.stageUnsettled.replace('{s}', String(SETTLING_S)) : why === 'order' ? strings.stageOrder : undefined;
}
/** What the comparison says when no recording could be computed: why, in the app's words where it has them, else the host's reason. */
export function nothingComputedText(strings: MisfitStrings & Pick<UiStrings, 'stageNothingComputed' | 'stageNothingComputedWhy' | 'stepCannotShow'>, why: string | undefined): string {
    if (why === 'order') return strings.stepCannotShow.replace('{why}', () => strings.stageOrder);
    const said = misfitText(strings, why) ?? why;
    return said ? strings.stageNothingComputedWhy.replace('{why}', () => said) : strings.stageNothingComputed;
}
/** What is said after the name of a recording that could not be computed while others are drawn: why, where the app has words for it. */
export function leftFailedText(strings: MisfitStrings & Pick<UiStrings, 'stageLeftFailed' | 'stageLeftFailedWhy'>, why: string | undefined): string {
    const said = misfitText(strings, why);
    return said ? strings.stageLeftFailedWhy.replace('{why}', () => said) : strings.stageLeftFailed;
}

/** What the comparison says with no figure to show: with no recording to compare, how to choose one; a trigger that found no event says so (and what to do); else that the step is not drawn. */
export function emptyStageText(strings: Pick<UiStrings, 'stepNotDrawable' | 'stageNoEvents' | 'stepOpenCompare'>, picture: StageView | null | undefined): string {
    if (!picture) return strings.stepOpenCompare;
    return picture.events ? strings.stageNoEvents : strings.stepNotDrawable.replace('{frame}', picture.frame);
}
