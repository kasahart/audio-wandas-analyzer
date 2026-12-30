/**
 * The base and what is compared, changed at the figure: a role's chip there (roleChip.ts) and the base group's ▾ offer
 * what the folder's list offers, so on a narrow page the list need not be opened for it (docs/design-spec.md D11).
 */
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { uiNumber } from '../../../shared/utils/format';
import type { UiStrings } from '../../../shared/i18n/strings';
import type { Slots } from '../../state/comparison';

/** A choice as a select shows it: its options' markup and the one chosen. */
export interface FigureChoices { html: string; value: string }

export interface EntryAtFigureDeps {
    strings: Pick<UiStrings, 'dsBaseMore' | 'uiLocale'>;
    /** Whether the folder's list is there at all. */
    listed(): boolean;
    /** The base field over the list, which decides what a choice of it does. */
    baseSelect: HTMLSelectElement;
    slots(): Readonly<Slots>;
    baseCondition(): string | null;
    /** The list's lines as they stand: recordings, conditions, sets. */
    lines(): readonly string[];
    nameOf(key: string): string;
    replace(slot: number, key: string): void;
}

export interface EntryAtFigure {
    /** The base field's choices, or null while no folder is listed. */
    baseChoices(): FigureChoices | null;
    /** Chooses in the base field, as a change there does (#1050). */
    chooseBase(value: string): void;
    /** What can have the role of `slot` instead of what has it: the base field's choices, or the list's lines not compared yet. */
    othersFor(slot: number): FigureChoices | null;
    chooseFor(slot: number, value: string): void;
}

/** As many as the base field offers: a filter brings the rest. */
const MOST = 200;

export function createEntryAtFigure(deps: EntryAtFigureDeps): EntryAtFigure {
    const { baseSelect, strings } = deps;
    const baseChoices = (): FigureChoices | null => (deps.listed() ? { html: baseSelect.innerHTML, value: baseSelect.value } : null);
    function chooseBase(value: string): void {
        if (!deps.listed() || ![...baseSelect.options].some(option => option.value === value)) return;
        baseSelect.value = value;
        baseSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return {
        baseChoices, chooseBase,
        othersFor(slot) {
            if (slot === 0) return baseChoices();
            const own = deps.slots()[slot];
            if (!own || !deps.listed()) return null;
            const taken = new Set([...deps.slots(), deps.baseCondition()]), others = [...new Set(deps.lines())].filter(key => !taken.has(key));
            const option = (key: string): string => `<option value="${escapeHtml(key)}">${escapeHtml(deps.nameOf(key))}</option>`;
            const more = others.length > MOST ? `<option disabled>${escapeHtml(strings.dsBaseMore.replace('{n}', uiNumber(others.length - MOST, strings.uiLocale)))}</option>` : '';
            return { html: [own, ...others.slice(0, MOST)].map(option).join('') + more, value: own };
        },
        chooseFor(slot, value) {
            if (slot === 0) chooseBase(value);
            else if (value !== deps.slots()[slot]) deps.replace(slot, value);
        },
    };
}
