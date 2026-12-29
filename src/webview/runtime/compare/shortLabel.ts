import { escapeHtml } from '../../../shared/utils/webviewEscaping';

/**
 * A label of which a narrow page shows only a part, `short`, so that it is one label with one name: what is left out
 * stands in parts of its own (`label-more`, comparisonDocument.ts). A `short` not in the label leaves it whole.
 */
export function shortLabelHtml(label: string, short: string): string {
    const at = short ? label.indexOf(short) : -1;
    if (at < 0) return escapeHtml(label);
    const more = (text: string): string => (text ? `<span class="label-more">${escapeHtml(text)}</span>` : '');
    return more(label.slice(0, at)) + `<span>${escapeHtml(short)}</span>` + more(label.slice(at + short.length));
}
