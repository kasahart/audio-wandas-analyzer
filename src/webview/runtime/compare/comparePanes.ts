/**
 * The comparison's model and panes: the base (a condition's median or one file), the compared
 * file and their difference, each as a region-average spectrum on one frequency axis. Pure apart
 * from `paintPane`, which only draws.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import type { ChannelSummary } from '../../../shared/analysis/analysisTypes';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { uncalibratedUnits } from '../../../shared/utils/format';
import { noNegativeZero, withMinus } from '../../../shared/utils/numberText';
import { nearestWords, type Nearest, type NearestStrings } from '../common/nearest';
import { levelKeyOf, medianInputOf, type LevelInput } from '../common/figureModel';

const level = (value: number): string => noNegativeZero(withMinus(value.toFixed(1)));

/** One entry of the overlay's legend: a line in its colour and dash, a name, its Leq, and ▶ for one file. */
export interface LegendItem {
    color: string;
    label: string;
    value?: string;
    /** ▶ plays this file. */
    path?: string;
    active?: boolean;
    held?: boolean;
    /** Its time offset, where it has one, after its name. */
    offset?: { text: string; hint: string };
    /** The file's memo: ✎, with the memo as its hint. */
    memo?: string;
    /** The file's role chip (roleChip.ts), before its line. */
    chipHtml?: string;
    /** Its ▶ shows ■ while it plays. */
    playing?: boolean;
    /** A median's: the recording heard in its place, named beside its ▶ (common/nearest.ts). */
    near?: Nearest & { playing?: boolean };
    /** Said in the hint footer over its label. */
    hint?: string;
    /** Markup of the caller's own at the item's end (the base group's ▾); interpolated values in it are escaped by the caller. */
    trailingHtml?: string;
}

/** ▶ of a median with the name of what it plays; where there is none to play it says so and why, and cannot be used. */
function nearestHtml(near: NonNullable<LegendItem['near']>, strings: NearestStrings): string {
    const { label, hint } = nearestWords(near, strings);
    return ` <button type="button" class="compare-play stage-base-nearest" data-action="stage-base-nearest" aria-pressed="${near.playing ? 'true' : 'false'}"${near.state === 'none' || near.state === 'reading' ? ' aria-disabled="true"' : ''} aria-description="${escapeHtml(hint)}" data-hint="${escapeHtml(hint)}">${near.playing ? '■' : '▶'} <span>${escapeHtml(label)}</span></button>`;
}

export function legendHtml(items: readonly LegendItem[], strings: Pick<UiStrings, 'comparePlay'> & NearestStrings): string {
    return items.map(item => {
        const mark = `<svg width="18" height="10" aria-hidden="true"><line x1="0" y1="5" x2="18" y2="5" stroke="${item.color}" stroke-width="${item.active ? 3 : 2}"/></svg>`;
        const play = item.path ? `<button type="button" class="compare-play" data-action="compare-play" data-path="${escapeHtml(item.path)}" aria-label="${escapeHtml(strings.comparePlay + ': ' + item.label)}" aria-pressed="${item.playing ? 'true' : 'false'}">${item.playing ? '■' : '▶'}</button>` : '';
        const value = item.value ? ` <span class="compare-value">${escapeHtml(item.value)}</span>` : '';
        const offset = item.offset ? ` <span class="compare-offset" title="${escapeHtml(item.offset.hint)}" data-hint="${escapeHtml(item.offset.hint)}">${escapeHtml(item.offset.text)}</span>` : '';
        const memo = item.memo ? ` <span class="compare-memo" data-memo title="${escapeHtml(item.memo)}" data-hint="${escapeHtml(item.memo)}">✎</span>` : '';
        return `<span class="compare-legend-item${item.active ? ' is-active' : ''}${item.held ? ' is-held' : ''}">${item.chipHtml ?? ''}${play}${mark}<span class="compare-legend-label"${item.hint ? ` title="${escapeHtml(item.hint)}" data-hint="${escapeHtml(item.hint)}"` : ''}>${escapeHtml(item.label)}</span>${item.near ? nearestHtml(item.near, strings) : ''}${offset}${value}${memo}${item.trailingHtml ?? ''}</span>`;
    }).join('');
}

/** The plot's left edge: room for the tick numbers and the level axis' name written up the side. */
export { PANE_LEFT } from '../common/paneLayout';

/** Uncalibrated levels as wandas names them: relative to full scale (audio), or to 1 input unit (a CSV, which has none). */
export function uncalibratedLevelInput(fullScale: boolean): LevelInput {
    return { unit: fullScale ? 'FS' : '', ref: 1, levelReferenceLabel: uncalibratedUnits(fullScale).level, calibrationStatus: 'uncalibrated', fullScale };
}

/**
 * A track's level reference for the steps view: as the entry table scanned it, else from the track's own analysis
 * (a file opened on its own, or a folder not rescanned yet): its channels' reference when they share one, as the scan
 * judges it (calibrated only if every channel is: a gain correction in FS shares dBFS with an uncalibrated channel),
 * else plain dB (channels calibrated apart share no reference).
 */
export function trackLevelInput(channels: ReadonlyArray<ChannelSummary | null | undefined>, scanned: (LevelInput & { channelCalibration?: ReadonlyArray<LevelInput['calibrationStatus']> }) | undefined, channel: number | null = null): LevelInput {
    // A channel read on its own names that channel's calibration (a file calibrated channel by channel), R4.
    const own = channel ? scanned?.channelCalibration?.[channel - 1] : undefined;
    if (scanned) return { unit: scanned.unit, ref: scanned.ref, levelReferenceLabel: scanned.levelReferenceLabel, calibrationStatus: own ?? scanned.calibrationStatus, fullScale: scanned.fullScale };
    const fullScale = channels.every(channel => !channel || channel.fullScale);
    const measured = channels.map(channel => channel?.measurement);
    const first = measured[0];
    // One level identity (figureModel.levelKeyOf: unit, reference value, level reference name) across the channels.
    const keyOf = (measurement: typeof first): string | null => (measurement ? levelKeyOf({ unit: measurement.referenceUnit, ref: measurement.referenceValue, levelReferenceLabel: measurement.levelReferenceLabel }) : null);
    const shared = !!first && measured.every(measurement => keyOf(measurement) === keyOf(first));
    if (first && shared) {
        const calibrationStatus = medianInputOf(measured)?.calibrationStatus === 'calibrated' ? 'calibrated' : 'uncalibrated';
        return { unit: first.referenceUnit, ref: first.referenceValue, levelReferenceLabel: first.levelReferenceLabel, calibrationStatus, fullScale };
    }
    // Channels of other references read together: named by the first one's, never a bare "dB" (C1). (A picture is
    // of one channel: its caller passes that one.)
    const calibrated = measured.find(measurement => measurement?.calibrationStatus === 'calibrated');
    return calibrated
        ? { unit: calibrated.referenceUnit, ref: calibrated.referenceValue, levelReferenceLabel: calibrated.levelReferenceLabel, calibrationStatus: calibrated.calibrationStatus, fullScale }
        : uncalibratedLevelInput(fullScale);
}

export { level as levelDb };
