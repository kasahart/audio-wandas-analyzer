/**
 * A recording's role chip (base 0, compare 1–3, or none) on the comparison's legend, and what the cells in a track's
 * header (tracks/trackRoles.ts) do. The chip's menu sets the same slots as the entry table's cells, and offers another
 * recording or condition for the role it has; with either focused, 0–3 set the role too (never by where the pointer
 * is). Taking the role off keeps the track.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { inkOnRole, ROLE_COLORS } from '../../../shared/gui/roleColors';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hasNumber, roleName } from '../../../shared/gui/roleNames';
import { hintAttr } from '../common/hintFooter';

export type RoleChipStrings = Pick<UiStrings, 'roleChipHint' | 'roleChipOther' | 'roleNone' | 'roleChoose' | 'entryBase' | 'dsSlotCompare'>;

export interface RoleChipRole { slot: number }

/**
 * The chip spells the role out with a ▾ (「基準 ▾」) and, without one, offers to choose it with a neutral outlined
 * 「役割 ▾」: a first-time user sees what the chip is for. Its menu is made when it opens.
 */
export function roleChipHtml(filePath: string, role: RoleChipRole | undefined, strings: RoleChipStrings): string {
    const text = role ? roleName(role.slot, strings) : strings.roleChoose;
    // (Compared without a number: it has no colour of the roles', its line's own is beside the chip.)
    const coloured = role && hasNumber(role.slot);
    const style = coloured ? 'background:' + ROLE_COLORS[role.slot] + ';color:' + inkOnRole(role.slot) : '';
    return '<details class="role-chip is-named" data-file-path="' + escapeHtml(filePath) + '">'
        + '<summary class="role-chip-face' + (coloured ? '' : ' is-none') + '"' + (style ? ' style="' + style + '"' : '') + ' data-role="' + (role ? role.slot : '') + '"'
        + hintAttr(strings.roleChipHint) + ' aria-label="' + escapeHtml(text + ' — ' + strings.roleChipHint) + '">' + escapeHtml(text + ' ▾') + '</summary>'
        + '<div class="role-chip-menu"></div>'
        + '</details>';
}

/** The chip's menu: what has the role, to be changed for another (`others`: the options of a select); then base, compare 1–3 and none, the current one marked. */
export function roleChipMenuHtml(current: number | null, strings: RoleChipStrings, others: string | null = null): string {
    const other = others === null ? '' : `<select class="role-chip-other" data-role-other${hintAttr(strings.roleChipOther)} aria-label="${escapeHtml(strings.roleChipOther)}">${others}</select>`;
    const item = (slot: number | null, text: string): string => '<button type="button" class="role-chip-item' + (current === slot ? ' is-current' : '') + '" data-action="track-role-set" data-slot="' + (slot ?? '') + '">'
        + '<span class="role-chip-mark' + (slot === null ? ' is-none' : '') + '"' + (slot === null ? '' : ' style="background:' + ROLE_COLORS[slot] + ';color:' + inkOnRole(slot) + '"') + '>' + (slot === null ? '·' : slot) + '</span>' + escapeHtml(text)
        + (slot === null ? '' : '<kbd>' + slot + '</kbd>') + '</button>';
    return other + [0, 1, 2, 3].map(slot => item(slot, roleName(slot, strings))).join('') + item(null, strings.roleNone);
}

export interface RoleChipHost {
    /** `from`: only the number of that slot is taken off; without it, every one the recording has. */
    setRole(filePath: string, slot: number | null, from?: number): void;
    /** What else can have the role of `slot`: a select's options and the one chosen; null: none is offered. And another chosen for it. */
    others(slot: number): { html: string; value: string } | null;
    choose(slot: number, value: string): void;
}

/** Handles the cells of the tracks' headers, and every role chip under `root`: its menu, 0–3 on a focused chip, and a press elsewhere closing an open menu. */
export function attachRoleChips(root: Document, host: RoleChipHost, strings: RoleChipStrings): void {
    const chipOf = (target: EventTarget | null): HTMLDetailsElement | null => ((target as Element | null)?.closest?.('details.role-chip') as HTMLDetailsElement | null) ?? null;
    /** Sets the role and keeps the focus on that recording's chip, which a redraw may replace (the next 0–3 still lands there). */
    const setRole = (chip: HTMLDetailsElement, slot: number | null, focused: boolean): void => {
        const filePath = chip.dataset.filePath ?? '';
        host.setRole(filePath, slot);
        if (focused) keepFocus(scope + ' details.role-chip[data-file-path="' + CSS.escape(filePath) + '"] > summary');
    };
    const scope = '[data-stage-legend]';
    /** A cell of a track's header pressed, or its key: the number it has goes, but the base's, which another takes. */
    const setCell = (cells: HTMLElement, slot: number): void => {
        const filePath = cells.dataset.filePath ?? '', on = cells.querySelector(`[data-slot="${slot}"]`)?.getAttribute('aria-pressed') === 'true';
        // (Of a recording whose channels are compared twice, the place the cells show goes and the other stays: "other" stands for any place after the numbered ones.)
        const place = Number.parseInt(cells.dataset.role ?? '', 10);
        if (on && slot > 0) host.setRole(filePath, null, place > 0 ? place : slot); else host.setRole(filePath, slot);
        keepFocus(`.track-header .track-roles[data-file-path="${CSS.escape(filePath)}"] [data-slot="${slot}"]`);
    };
    const cellsOf = (target: EventTarget | null): HTMLElement | null => (target as Element | null)?.closest?.<HTMLElement>('.track-roles') ?? null;
    const keepFocus = (selector: string): void => {
        const face = (): HTMLElement | null => root.querySelector<HTMLElement>(selector);
        let held = face();
        held?.focus();
        let frames = 10;
        const keep = (): void => {
            const active = root.activeElement;
            if (!active || active === root.body) {
                // Still there and without the focus: it was let go (Compare was opened), and is not taken back (#1250).
                if (held?.isConnected) return;
                held = face();
                held?.focus();
            }
            if (--frames > 0) requestAnimationFrame(keep);
        };
        requestAnimationFrame(keep);
    };
    root.addEventListener('click', event => {
        const cell = (event.target as Element | null)?.closest?.<HTMLElement>('[data-action="track-role-cell"]'), cells = cellsOf(cell ?? null);
        if (cell && cells) { setCell(cells, Number(cell.dataset.slot)); return; }
        const item = (event.target as Element | null)?.closest?.('[data-action="track-role-set"]') as HTMLElement | null;
        const chip = chipOf(item);
        if (!item || !chip) return;
        event.preventDefault();
        chip.open = false;
        const slot = item.dataset.slot;
        setRole(chip, slot === '' || slot === undefined ? null : Number(slot), true);
    });
    // Another for the role the chip has: the chip of that role, wherever it stands then, has the focus.
    root.addEventListener('change', event => {
        const select = (event.target as Element | null)?.closest?.<HTMLSelectElement>('[data-role-other]'), chip = chipOf(select ?? null);
        const role = chip?.querySelector<HTMLElement>('.role-chip-face')?.dataset.role;
        if (!select || !chip || !role) return;
        const { value } = select;
        chip.open = false;
        host.choose(Number(role), value);
        keepFocus(`${scope} .role-chip-face[data-role="${role}"]`);
    });
    // The comparison's own keys (1–3 compare a slot) leave a focused chip alone: trackStageMode.ts keysLive.
    root.addEventListener('keydown', event => {
        const chip = chipOf(event.target), cells = cellsOf(event.target);
        if ((!chip && !cells) || event.ctrlKey || event.metaKey || event.altKey) return;
        if (cells && /^[0-3]$/.test(event.key)) { event.preventDefault(); event.stopImmediatePropagation(); if (!event.repeat) setCell(cells, Number(event.key)); }
        if (!chip) return;
        const inSelect = (event.target as Element | null)?.closest?.('select');
        if (/^[0-3]$/.test(event.key) && !inSelect) {
            event.preventDefault();
            event.stopImmediatePropagation();
            chip.open = false;
            setRole(chip, Number(event.key), true);
        } else if (event.key === 'Escape' && chip.open) {
            event.preventDefault();
            event.stopImmediatePropagation();
            chip.open = false;
            chip.querySelector<HTMLElement>('summary')?.focus();
        }
    }, true);
    // The menu is made as the chip opens (closed, the chip is its face alone: the legend's text stays the file's).
    root.addEventListener('toggle', event => {
        const chip = event.target as HTMLDetailsElement | null;
        if (!chip?.classList?.contains('role-chip')) return;
        const menu = chip.querySelector<HTMLElement>('.role-chip-menu');
        if (!menu) return;
        if (!chip.open) { menu.innerHTML = ''; return; }
        const role = chip.querySelector<HTMLElement>('.role-chip-face')?.dataset.role ?? '';
        const others = role === '' ? null : host.others(Number(role));
        menu.innerHTML = roleChipMenuHtml(role === '' ? null : Number(role), strings, others?.html ?? null);
        const select = menu.querySelector<HTMLSelectElement>('[data-role-other]');
        if (select && others) select.value = others.value;
    }, true);
    root.addEventListener('pointerdown', event => {
        const inside = chipOf(event.target);
        root.querySelectorAll<HTMLDetailsElement>('details.role-chip[open]').forEach(chip => { if (chip !== inside) chip.open = false; });
    }, true);
}
