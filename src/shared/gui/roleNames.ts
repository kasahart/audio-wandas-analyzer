/** What a role is called wherever it is written. Compare 1–3 have a number; from the fourth compared on, none (docs/display-rules/R05.md). */
import type { UiStrings } from '../i18n/strings';

/** Slots 0–3 have a number, a key and a colour of their own. */
export const hasNumber = (slot: number): boolean => slot < 4;

/** `text` with its "{n}" as the slot's number; a slot without a number takes the "{n}" away. */
export const withSlotNumber = (text: string, slot: number): string => (hasNumber(slot) ? text.replace('{n}', String(slot)) : text.replace(' {n}', ''));

/** A role's own name: the base, or the compared recording of its number. */
export const roleName = (slot: number, strings: Pick<UiStrings, 'entryBase' | 'dsSlotCompare'>): string => (slot === 0 ? strings.entryBase : withSlotNumber(strings.dsSlotCompare, slot));
