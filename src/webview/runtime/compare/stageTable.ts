/**
 * The table under Compare's spectrum of bands: a row for the base and for each line compared, the mean level in each
 * cell; a cell whose difference from the base has a 95 % interval on one side of 0 is marked ▲ (higher) or ▼ (lower).
 * It says what the numbers are and picks no row and no band. The numbers come whole from screens/conditionTable.ts.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { frequencyText, levelText, signedText } from '../../../shared/utils/numberText';
import { TABLE_LINE } from '../../charts/conditionTable';
import type { ConditionTableView, TableColumns, TableNames } from '../../screens/conditionTable';

/** From this many rows on (the base and two conditions) the table is open unless it was closed by hand. */
const OPEN_ROWS = 3;

type StageTableWords = Pick<UiStrings, 'stageTable' | 'stageTableHint' | 'stageTableHead' | 'stageTableMark' | 'stageTableCell' | 'stageTableCellInterval'>;

/** The table's markup, of the service's columns. Exported for its test. */
export function stageTableHtml(columns: TableColumns, names: TableNames, words: StageTableWords): string {
    const column = (line: string): TableColumns[number] | undefined => columns.find(item => item.line === line);
    const lines = [{ name: names.base, level: column(TABLE_LINE.base), delta: undefined, base: true },
        ...names.compare.map((name, at) => ({ name, level: column(TABLE_LINE.level(at + 1)), delta: column(TABLE_LINE.delta(at + 1)), base: false }))];
    // (A line may have fewer bands than another: another sampling rate.)
    const bands = [...new Set(lines.flatMap(line => line.level?.xs ?? []))].sort((a, b) => a - b);
    const at = (of: TableColumns[number] | undefined, values: ReadonlyArray<number | null> | undefined, band: number): number | null => values?.[of?.xs.indexOf(band) ?? -1] ?? null;
    let marked = false;
    const rows = lines.map(({ name, level, delta, base }) => `<tr><th scope="row" title="${escapeHtml(name)}">${escapeHtml(name)}</th>${bands.map(band => {
        const value = at(level, level?.values, band), away = at(delta, delta?.values, band), low = at(delta, delta?.low, band), high = at(delta, delta?.high, band);
        if (value === null) return '<td>—</td>';
        const side = low !== null && low > 0 ? '▲' : high !== null && high < 0 ? '▼' : '';
        marked ||= !!side;
        const said = base || away === null ? '' : low === null || high === null ? words.stageTableCell.replace('{delta}', () => signedText(away))
            : words.stageTableCellInterval.replace('{delta}', () => signedText(away)).replace('{low}', () => signedText(low)).replace('{high}', () => signedText(high));
        const text = `${side ? `<span class="stage-table-mark" aria-hidden="true">${side}</span>` : ''}${escapeHtml(levelText(value, ''))}`;
        return `<td${side ? ' class="is-apart"' : ''}${said ? ` title="${escapeHtml(`${frequencyText(band)}: ${said}`)}"` : ''}>${text}${side ? `<span class="sr-only"> ${escapeHtml(said)}</span>` : ''}</td>`;
    }).join('')}</tr>`).join('');
    const axis = lines.find(line => line.level)?.level?.axis ?? '';
    return `<p class="stage-table-caption" id="stage-table-caption">${escapeHtml(words.stageTableHead.replace('{axis}', () => axis))}${marked ? ` ${escapeHtml(words.stageTableMark)}` : ''}</p>`
        + `<div class="stage-table-scroll" tabindex="0" role="region" aria-labelledby="stage-table-caption"><table><thead><tr><td></td>${bands.map(band => `<th scope="col">${escapeHtml(frequencyText(band))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** The table's place, right after `after` (the figure), with its button. */
export function createStageTable(document: Document, after: HTMLElement, words: StageTableWords): ConditionTableView {
    const root = document.createElement('div'), hint = escapeHtml(words.stageTableHint);
    root.className = 'stage-table';
    root.hidden = true;
    root.innerHTML = `<button type="button" class="tb-link" data-action="stage-table" aria-controls="stage-table-body" data-hint="${hint}" aria-description="${hint}">${escapeHtml(words.stageTable)}</button><div id="stage-table-body"></div>`;
    const [button, body] = root.children as unknown as [HTMLButtonElement, HTMLElement];
    after.after(root);
    /** Opened or closed by hand; null: by how many rows there are. */
    let chosen: boolean | null = null;
    return {
        offer(rows) {
            const open = rows !== null && (chosen ?? rows >= OPEN_ROWS);
            root.hidden = rows === null;
            body.hidden = !open;
            button.setAttribute('aria-expanded', String(open));
            return open;
        },
        // (The numbers before stay, faint, until the new ones are in.)
        busy() { body.setAttribute('aria-busy', 'true'); },
        write(columns, names) {
            body.innerHTML = columns ? stageTableHtml(columns, names, words) : '';
            body.removeAttribute('aria-busy');
        },
        onToggle(listener) { button.addEventListener('click', () => { chosen = button.getAttribute('aria-expanded') !== 'true'; listener(); }); },
    };
}
