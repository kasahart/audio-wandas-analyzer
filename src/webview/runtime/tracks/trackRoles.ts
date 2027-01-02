/**
 * A track's number in its header, as its cells (common/roleCells.ts), and the button over the headers that takes the
 * tracks without one off together (docs/design-spec.md D11). Which number a track has is the folder table's to say.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { uiNumber } from '../../../shared/utils/format';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import type { ComparisonState } from '../../state/comparison';
import { slotsOfFile } from '../common/entrySlots';
import { hintAttr } from '../common/hintFooter';
import { OTHER_CELL, roleCellsHtml, type RoleCellStrings } from '../common/roleCells';
import type { SelectionSync } from '../common/selectionSync';
import { passingCount, syncPassingRows, type PassingStrings } from './passingRows';

export interface TrackRolesDeps {
    document: Document;
    strings: RoleCellStrings & PassingStrings & Pick<UiStrings, 'looseTake' | 'looseTakeHint' | 'looseMakeRoom' | 'uiLocale'>;
    comparison: Pick<ComparisonState, 'slots'>;
    /** The tracks, and the recording shown for a look beside them. */
    selection: Pick<SelectionSync, 'paths' | 'passing' | 'isPassing'>;
    /** The number a file's track has, and the channel where it is one channel's. */
    role(filePath: string): { slot: number; ch: number | null } | undefined;
    nameOf(filePath: string): string;
    /** The tracks compared in no place. */
    loose(): string[];
    /** The recordings that wait for a track, which those would leave room for. */
    waiting(): string[];
    /** A file's row in the tracks, where there is one. */
    rowOf(filePath: string): Element | null;
}

/** A track asked for comes into sight once its row is drawn; one that takes longer (a long file on its way) does not move the page under the user later. */
const REVEAL_MS = 10_000;

export function createTrackRoles(deps: TrackRolesDeps) {
    const { document, strings, comparison } = deps;
    let revealing: { filePath: string; until: number } | null = null;
    /** What a track's cells show: the number ('' for none), and the channel it is given for. */
    function shown(filePath: string): { slot: number; ch: number | null } {
        const role = deps.role(filePath);
        // (Compared without a number, it has no role's colour, and is "other" among the cells.)
        return role ?? { slot: slotsOfFile(comparison.slots(), filePath)[0] ?? -1, ch: null };
    }
    function html(filePath: string, colour: string): string {
        const { slot, ch } = shown(filePath);
        // (A numbered one is drawn in its role's colour, not in its own.)
        return `<span class="track-roles" data-file-path="${escapeHtml(filePath)}" data-role="${slot}/${ch ?? ''}">${roleCellsHtml({ key: filePath, name: deps.nameOf(filePath), slot, of: 'track', colour: slot >= 0 && slot < OTHER_CELL ? undefined : colour, tab: true }, strings)}${ch ? `<span class="track-roles-ch">ch${ch}</span>` : ''}</span>`;
    }
    return {
        html,
        /** Whether the cells drawn are of another number than the track has now. */
        stale(cells: HTMLElement): boolean {
            const { slot, ch } = shown(cells.dataset.filePath ?? '');
            return cells.dataset.role !== `${slot}/${ch ?? ''}`;
        },
        reveal(filePath: string): void { revealing = { filePath, until: Date.now() + REVEAL_MS }; this.drawn(); },
        /** The tracks were drawn: the button over them follows, and the one waited for comes into sight. */
        drawn(): void {
            const box = document.getElementById('ruler-spacer'), files = deps.loose();
            if (box) {
                const text = files.length > 1 ? strings.looseTake.replace('{n}', uiNumber(files.length, strings.uiLocale)) : '';
                const count = deps.selection.passing === null ? '' : passingCount(deps.selection.paths.length, strings);
                if (box.textContent !== count + text) {
                    box.innerHTML = (count && `<span class="tracks-count">${escapeHtml(count)}</span>`) + (text && `<button type="button" class="track-btn" data-action="tracks-drop-loose"${hintAttr(strings.looseTakeHint)}>${escapeHtml(text)}</button>`);
                    box.classList.toggle('has-loose', !!(count || text));
                }
            }
            syncPassingRows(document, strings, file => deps.selection.isPassing(file));
            // (On the line that names what was not added, in every view: the same, and what was asked for comes in their place.)
            const room = document.querySelector<HTMLElement>('[data-action="left-out-room"]'), waiting = deps.waiting();
            if (room) {
                const names = waiting.slice(0, 2).map(file => deps.nameOf(file)).join(', ') + (waiting.length > 2 ? ` (+${waiting.length - 2})` : '');
                const text = waiting.length ? strings.looseMakeRoom.replace('{n}', uiNumber(files.length, strings.uiLocale)).replace('{names}', () => names) : '';
                room.hidden = !text;
                if (room.textContent !== text) room.textContent = text;
            }
            if (!revealing) return;
            const row = deps.rowOf(revealing.filePath);
            if (!row && Date.now() < revealing.until) return;
            revealing = null;
            row?.scrollIntoView({ block: 'nearest' });
        },
    };
}
