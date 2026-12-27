import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';

/** A length of time for an estimate, in the largest unit that keeps it a small number ("40 s", "12 min", "3 h"). */
export function estimateText(strings: Pick<UiStrings, 'trendSeconds' | 'trendMinutes' | 'trendHours'>, seconds: number): string {
    if (seconds < 90) return fillTemplate(strings.trendSeconds, { n: Math.max(1, Math.round(seconds)) });
    if (seconds < 90 * 60) return fillTemplate(strings.trendMinutes, { n: Math.round(seconds / 60) });
    return fillTemplate(strings.trendHours, { n: Math.round(seconds / 3600) });
}
