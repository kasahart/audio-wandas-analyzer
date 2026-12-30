/**
 * A recording's role chip (base 0, compare 1–3, or none): on each track's header and on the comparison's legend.
 * Its menu sets the same slots as the entry table's 0–3, and offers another recording or condition for the role it has; with the chip focused, 0–3 set the role too (never by
 * where the pointer is). Taking the role off keeps the track.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { inkOnRole, ROLE_COLORS } from '../../../shared/gui/roleColors';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hasNumber, roleName } from '../../../shared/gui/roleNames';
import { hintAttr } from '../common/hintFooter';

export type RoleChipStrings = Pick<UiStrings, 'roleChipHint' | 'roleChipOther' | 'roleNone' | 'roleChoose' | 'entryBase' | 'dsSlotCompare'>;

export interface RoleChipRole { slot: number; ch: number | null }

/** What the chip says: the slot, with the channel when a channel row is slotted (「1 ch2」); ＋ without a role. */
export function roleChipText(role: RoleChipRole | undefined): string {
    return role ? `${role.slot}${role.ch ? ` ch${role.ch}` : ''}` : '＋';
}

/**
 * The chip; `fallback` colours a chip without a role (the track's own colour). Its menu is made when it opens.
 * `named` (the comparison's legend) spells the role out with a ▾ (「基準 ▾」) and, without one, offers to choose it with
 * a neutral outlined 「役割 ▾」: there the colour is the role's alone, and a first-time user sees what the chip is for.
 */
export function roleChipHtml(filePath: string, role: RoleChipRole | undefined, fallback: string, strings: RoleChipStrings, named = false): string {
    const text = !named ? roleChipText(role) : (role ? `${roleName(role.slot, strings)}${role.ch ? ` ch${role.ch}` : ''}` : strings.roleChoose) + ' ▾';
    // (Compared without a number: it has no colour of the roles', its line's own is beside the chip.)
    const coloured = role && hasNumber(role.slot);
    const style = coloured ? 'background:' + ROLE_COLORS[role.slot] + ';color:' + inkOnRole(role.slot) : named ? '' : '--role-fallback:' + fallback;
    return '<details class="role-chip' + (named ? ' is-named' : '') + '" data-file-path="' + escapeHtml(filePath) + '">'
        + '<summary class="role-chip-face' + (coloured ? '' : ' is-none') + '"' + (style ? ' style="' + style + '"' : '') + ' data-role="' + (role ? role.slot : '') + '"'
        + hintAttr(strings.roleChipHint) + ' aria-label="' + escapeHtml((named ? text.replace(/ ▾$/, '') : role ? roleName(role.slot, strings) : strings.roleNone) + ' — ' + strings.roleChipHint) + '">' + escapeHtml(text) + '</summary>'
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
    setRole(filePath: string, slot: number | null): void;
    /** What else can have the role of `slot`: a select's options and the one chosen; null: none is offered. And another chosen for it. */
    others(slot: number): { html: string; value: string } | null;
    choose(slot: number, value: string): void;
}

/** Handles every role chip under `root`: its menu, 0–3 on a focused chip, and a press elsewhere closing an open menu. */
export function attachRoleChips(root: Document, host: RoleChipHost, strings: RoleChipStrings): void {
    const chipOf = (target: EventTarget | null): HTMLDetailsElement | null => ((target as Element | null)?.closest?.('details.role-chip') as HTMLDetailsElement | null) ?? null;
    /** Sets the role and keeps the focus on that recording's chip, which a redraw may replace (the next 0–3 still lands there). */
    const setRole = (chip: HTMLDetailsElement, slot: number | null, focused: boolean): void => {
        const filePath = chip.dataset.filePath ?? '';
        const scope = scopeOf(chip);
        host.setRole(filePath, slot);
        if (focused) keepFocus(scope + ' details.role-chip[data-file-path="' + CSS.escape(filePath) + '"] > summary');
    };
    const scopeOf = (chip: Element): string => (chip.closest('[data-stage-legend]') ? '[data-stage-legend]' : '.track-header');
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
        const { value } = select, scope = scopeOf(chip);
        chip.open = false;
        host.choose(Number(role), value);
        keepFocus(`${scope} .role-chip-face[data-role="${role}"]`);
    });
    // The comparison's own keys (1–3 compare a slot) leave a focused chip alone: trackStageMode.ts keysLive.
    root.addEventListener('keydown', event => {
        const chip = chipOf(event.target);
        if (!chip || event.ctrlKey || event.metaKey || event.altKey) return;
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
