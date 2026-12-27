import type { ChannelSummary } from '../../../shared/analysis/analysisTypes';
import type { UiStrings } from '../../../shared/i18n/strings';
import { channelsForResult, formatMeasuredLevel, uiNumber, uncalibratedUnits } from '../../../shared/utils/format';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { levelText as dbText } from '../../../shared/utils/numberText';
import { hintAttr } from '../common/hintFooter';
import type { ComparisonTrackState } from '../common/types';

interface CalibrationSummary {
    text: string;
    title: string;
    /** A stored calibration of a channel is not applied: the file's content changed since it was entered. */
    sourceChanged?: boolean;
}

type Channel = ChannelSummary | null | undefined;

type CalibrationButtonStrings = Pick<UiStrings, 'calibrationButtonLabel' | 'calibrationButtonTitle' | 'calibrationButtonAria'>;
export type CalibrationBadgeStrings = Pick<UiStrings, 'entryCalibrated' | 'entryUncalibrated' | 'calibrationBadgePartial' | 'calibrationBadgeUncalibratedHint' | 'calibrationBadgeRawHint' | 'calibrationBadgePartialHint' | 'calibrationFactorLabel' | 'calibrationBadgeSourceChangedHint'>;

function measurementFor(channel: Channel) {
    return channel && channel.measurement ? channel.measurement : null;
}

export function peakText(channel: Channel, peakLabel: string): string | null {
    const measurement = measurementFor(channel);
    const text = measurement && channel && formatMeasuredLevel(channel.peakAbsolute, Number(channel.peakLevelDb), measurement);
    return text ? peakLabel + ' ' + text : null;
}

function levelText(channel: ChannelSummary, levelDb: number | undefined): string {
    if (!Number.isFinite(levelDb)) { return '—'; }
    // Named by its reference, as the level axes are (R7): never bare dB for an absolute level.
    // Without a reference sent, an uncalibrated channel's is known by its source (full scale or raw units), never guessed.
    const reference = channel.measurement?.levelReferenceLabel ?? channel.sourceLevelReferenceLabel ?? (typeof channel.fullScale === 'boolean' ? uncalibratedUnits(channel.fullScale).level : undefined);
    return reference ? dbText(Number(levelDb), reference) : '—';
}

export function channelMetricSummaryHtml(channel: Channel, peakLabel: string): string {
    const peakDb = channel ? levelText(channel, channel.peakLevelDb) : '—';
    return '<span>' + escapeHtml(peakText(channel, peakLabel) ?? peakLabel + ' ' + peakDb) + '</span>';
}

/**
 * The track's calibration as its badge says it. A channel whose stored calibration was set aside because the file's
 * content changed since it was entered (#895, the backend's `calibrationSourceChanged`) marks the badge with "!" and
 * the hint says why and how to calibrate again (#913).
 */
export function calibrationSummary(channels: Channel[], strings: CalibrationBadgeStrings): CalibrationSummary {
    const applied = appliedCalibrationSummary(channels, strings);
    const setAside = channels.filter(channel => measurementFor(channel)?.calibrationSourceChanged).length;
    return setAside === 0 ? applied : {
        text: applied.text + ' !',
        title: strings.calibrationBadgeSourceChangedHint.replace('{n}', String(setAside)) + ' | ' + applied.title,
        sourceChanged: true,
    };
}

function appliedCalibrationSummary(channels: Channel[], strings: CalibrationBadgeStrings): CalibrationSummary {
    const calibrated = channels.flatMap(channel => {
        const measurement = measurementFor(channel);
        return measurement?.calibrationStatus === 'calibrated' ? [measurement] : [];
    });
    if (calibrated.length === 0) {
        // A source without a full scale (CSV) is uncalibrated in raw input units, not FS.
        return channels.every(channel => !channel || channel.fullScale)
            ? { text: `${strings.entryUncalibrated} ${channels.find(channel => channel?.sourceLevelReferenceLabel)?.sourceLevelReferenceLabel ?? ''}`.trim(), title: strings.calibrationBadgeUncalibratedHint }
            : { text: strings.entryUncalibrated, title: strings.calibrationBadgeRawHint };
    }
    if (calibrated.length !== channels.length) {
        return { text: strings.calibrationBadgePartial, title: strings.calibrationBadgePartialHint };
    }
    const units = Array.from(new Set(calibrated.map(measurement => measurement.linearUnit)));
    return {
        text: units.length === 1 ? `${strings.entryCalibrated}: ${units[0]}` : strings.entryCalibrated,
        title: calibrated.map(function (measurement) {
            return measurement.linearUnit + '; ' + strings.calibrationFactorLabel + ' ' + measurement.factor + '; ' + measurement.levelReferenceLabel;
        }).join(' | '),
    };
}

export type ClipBadgeStrings = Pick<UiStrings, 'uiLocale' | 'clipBadgePossible' | 'clipBadgeOver' | 'clipBadgeTitle' | 'clipBadgePossibleTitle' | 'clipBadgeOverTitle'>;

/** The track's clipping badge: its worst channel's, with that channel's count of samples in the hint; '' without any. */
export function clipBadgeHtml(channels: Channel[], strings: ClipBadgeStrings): string {
    const kinds = [
        { clipping: 'clipped', text: 'CLIP', title: strings.clipBadgeTitle, className: 'clip-badge' },
        { clipping: 'over', text: strings.clipBadgeOver, title: strings.clipBadgeOverTitle, className: 'clip-badge is-unsure' },
        { clipping: 'possible', text: strings.clipBadgePossible, title: strings.clipBadgePossibleTitle, className: 'clip-badge is-unsure' },
    ] as const;
    for (const kind of kinds) {
        const counts = channels.flatMap(channel => channel?.clipping === kind.clipping ? [channel.clippingSampleCount ?? 0] : []);
        if (counts.length === 0) { continue; }
        const title = kind.title.replace('{n}', uiNumber(Math.max(...counts), strings.uiLocale));
        return '<span class="' + kind.className + '"' + hintAttr(title) + '>' + escapeHtml(kind.text) + '</span>';
    }
    return '';
}

const CALIBRATION_STYLES = [
    '.calibration-badge{display:inline-block;border:1px solid var(--line);border-radius:2px;padding:0 3px;margin-left:3px;font-size:12px;font-weight:700;color:var(--accent-text);white-space:nowrap}',
    '.calibration-badge.is-source-changed{border-style:dashed}',
    '.calibration-overlay-warning{position:absolute;inset:6px 10px;z-index:4;display:flex;align-items:center;justify-content:center;text-align:center;padding:12px;background:var(--track-bg);color:var(--muted);font-size:12px;border:1px dashed var(--line);border-radius:4px}',
].join('');

export function ensureCalibrationStyles(document: Document): void {
    if (document.getElementById('calibration-runtime-styles')) { return; }
    const style = document.createElement('style');
    style.id = 'calibration-runtime-styles';
    style.textContent = CALIBRATION_STYLES;
    document.head.appendChild(style);
}

export function calibrationBadgeHtml(channels: Channel[], strings: CalibrationBadgeStrings): string {
    const summary = calibrationSummary(channels, strings);
    return '<span class="calibration-badge' + (summary.sourceChanged ? ' is-source-changed' : '') + '"' + hintAttr(summary.title) + '>' + escapeHtml(summary.text) + '</span>';
}

// The button has no listener of its own: the runtime's click delegation posts calibrationRequest().
export function calibrationButtonHtml(trackId: string, strings: CalibrationButtonStrings): string {
    return '<button class="track-btn" data-action="configure-calibration" data-track-id="' + escapeHtml(trackId) + '"'
        + hintAttr(strings.calibrationButtonTitle) + ' aria-label="' + escapeHtml(strings.calibrationButtonAria) + '">'
        + escapeHtml(strings.calibrationButtonLabel) + '</button>';
}

export function calibrationRequest(trackIndex: number, result: ComparisonTrackState) {
    return {
        type: 'configure-calibration' as const,
        trackIndex,
        filePath: result.filePath,
        channels: channelsForResult(result).map((channel: Channel, channelIndex: number) => ({
            channelIndex,
            label: (channel && channel.label) || 'Channel ' + (channelIndex + 1),
        })),
    };
}
