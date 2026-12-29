import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hintAttr } from './hintFooter';

/** The mark of a recording whose file ends before the length its header says (a copy that stopped, a recorder that lost power); '' for any other. */
export function cutBadgeHtml(seconds: number | undefined, declared: number | undefined, strings: Pick<UiStrings, 'cutBadge' | 'cutBadgeTitle'>): string {
    if (seconds === undefined || declared === undefined) return '';
    const text = (value: number): string => value.toFixed(value < 10 ? 2 : 1);
    const title = strings.cutBadgeTitle.replace('{seconds}', text(seconds)).replace('{declared}', text(declared));
    return '<span class="clip-badge is-unsure"' + hintAttr(title) + '>' + escapeHtml(strings.cutBadge) + '</span>';
}
