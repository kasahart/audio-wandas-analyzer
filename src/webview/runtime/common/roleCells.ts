/**
 * The cells a recording's number is given by, the same beside its name in the list, under its tile and on its track:
 * 0 (the base), 1, 2, 3 and "other" (compared without a number). One press gives it, a press on the one it has takes
 * it off (docs/design-spec.md D11). Which are free, and which recording has one, is seen without opening anything.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { inkOn } from '../../../shared/gui/roleColors';
import { hasNumber, roleName } from '../../../shared/gui/roleNames';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hintAttr } from './hintFooter';

export type RoleCellStrings = Pick<UiStrings, 'entryBase' | 'dsSlotCompare' | 'roleCells' | 'roleCellGive' | 'roleCellHas' | 'roleCellBase' | 'roleCellOther' | 'roleCellOtherName'>;

/** The cell of those without a number, whichever place they have after the numbered ones. */
export const OTHER_CELL = 4;
/** A role as its cell names it. */
export const roleCellName = (slot: number, strings: RoleCellStrings): string => (hasNumber(slot) ? roleName(slot, strings) : strings.roleCellOtherName);

export interface RoleCellsSpec {
    /** The row's key, or the track's file. */
    key: string;
    name: string;
    /** The slot it has now; -1: none. */
    slot: number;
    of: 'row' | 'track';
    /** Its line's own colour, where it has no number: at "other", filled where it is compared, a line under it where it is a track alone. */
    colour?: string | undefined;
    /** Whether Tab stops on them. */
    tab: boolean;
}

const ACTIONS = { row: 'data-action="entry-row-slot"', track: 'data-action="track-role-cell"' } as const;

export function roleCellsHtml(spec: RoleCellsSpec, strings: RoleCellStrings): string {
    const { key, name, slot, tab } = spec, own = slot < 0 ? -1 : Math.min(slot, OTHER_CELL);
    const cell = (at: number): string => {
        const on = at === own, role = roleCellName(at, strings);
        const hint = !on ? strings.roleCellGive.replace('{role}', role) : at === 0 ? strings.roleCellBase : strings.roleCellHas.replace('{role}', role);
        const colour = at === OTHER_CELL && spec.colour ? ` style="--cell:${escapeHtml(spec.colour)};--cell-ink:${inkOn(spec.colour)}"` : '';
        return `<button type="button" class="role-cell slot-${at === OTHER_CELL ? 'more' : at}${on ? ' is-on' : ''}" ${ACTIONS[spec.of]} data-slot="${at}" data-key="${escapeHtml(key)}"${tab ? '' : ' tabindex="-1"'}${colour}`
            + ` aria-pressed="${on}" aria-label="${escapeHtml(`${role}: ${name}`)}"${hintAttr(hint)}>${at === OTHER_CELL ? escapeHtml(strings.roleCellOther) : at}</button>`;
    };
    return `<span class="role-cells" role="group" aria-label="${escapeHtml(strings.roleCells.replace('{name}', () => name))}">${[0, 1, 2, 3, OTHER_CELL].map(cell).join('')}</span>`;
}

/** (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function roleCellStyles(): string {
    return `
        .role-cells { display: inline-flex; flex: none; }
        .role-cells > .role-cell { box-sizing: border-box; flex: none; min-width: 24px; height: 28px; margin: 0; padding: 0 3px; border: 1px solid transparent; border-radius: 4px; background: transparent; background-clip: padding-box; color: var(--muted); font: 12px/1 var(--font-ui); font-variant-numeric: tabular-nums; text-align: center; cursor: pointer; }
        .role-cells > .role-cell:hover { border-color: var(--line); background: var(--ctl-hover); color: var(--text); }
        .role-cells > .role-cell:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
        :is(.entry-row:is(:hover, .is-focused), .entry-tile:is(:hover, .is-picked), .track-header) .role-cells > .role-cell { border-color: var(--line); color: var(--text); }
        /* The number it has: its role's colour, and bold, so it is read without the colour too. */
        .role-cells > .role-cell.is-on { border-color: transparent; background: var(--cell, var(--muted)); color: var(--cell-ink, #000); font-weight: 700; }
        .role-cells > .role-cell.slot-more[style]:not(.is-on) { box-shadow: inset 0 -3px 0 var(--cell); }
        .role-cell.slot-0 { --cell: var(--entry-base); } .role-cell.slot-1 { --cell: var(--entry-compare); } .role-cell.slot-3 { --cell: var(--entry-slot-3); }
        .role-cells > .role-cell.slot-2 { --cell: var(--entry-slot-2); } .role-cells > .role-cell.slot-2.is-on { color: var(--entry-slot-2-ink, #000); }`;
}
