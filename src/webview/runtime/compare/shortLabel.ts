import { escapeHtml } from '../../../shared/utils/webviewEscaping';

/**
 * A label of which a narrow page shows only a part, `short`, so that it is one label with one name: what is left out
 * stands in parts of its own (`label-more`, compareStyles.ts). (It may begin a sentence in one label and not in another.) A `short` not in the label leaves it whole.
 */
export function shortLabelHtml(label: string, short: string): string {
    const at = short ? label.toLowerCase().indexOf(short.toLowerCase()) : -1;
    if (at < 0) return escapeHtml(label);
    const more = (text: string): string => (text ? `<span class="label-more">${escapeHtml(text)}</span>` : '');
    return more(label.slice(0, at)) + `<span>${escapeHtml(label.slice(at, at + short.length))}</span>` + more(label.slice(at + short.length));
}
