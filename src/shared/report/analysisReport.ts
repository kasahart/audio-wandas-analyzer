// Markdown and Jupyter Notebook report builders for the comparison view's "Export report".
// Pure functions of the active tracks, so the runtime only gathers its state and posts the result.
import type { AnalysisResultWithError, ChannelSummary } from '../analysis/analysisTypes';
import { levelText, withMinus } from '../utils/numberText';
import { isWdfFile } from '../utils/audioTarget';
import { channelLabel, channelsForResult, formatMeasuredLevel, formatMeasurementNumber, formatReportDuration, uiNumber } from '../utils/format';

export interface ReportTrack {
    result: AnalysisResultWithError & { reportSourcePath?: string };
    /** Offset of the track on the global comparison timeline, in seconds. */
    offsetSeconds: number;
}

/** Loop region on the global (offset-adjusted) comparison timeline, in seconds. */
export interface ReportLoopRegion {
    globalStartSec: number;
    globalEndSec: number;
}

/** On one line, else as it is: a file's name keeps its own spaces (a full-width one, two in a row). */
function markdownInline(value: unknown): string {
    return String(value).replace(/[\t\n\v\f\r\u0085\u2028\u2029]+/g, ' ').trim();
}

function markdownTableCell(value: unknown): string {
    return markdownInline(value).split('|').join('\\|');
}

function reportLevel(channel: ChannelSummary, linearValue: number, levelValue: number | undefined): string {
    // As the lane's header writes it: in the channel's measured reference, else its source's as wandas named it.
    const named = channel.measurement ?? (channel.sourceLevelReferenceLabel ? { calibrationStatus: 'uncalibrated', levelReferenceLabel: channel.sourceLevelReferenceLabel } : undefined);
    return formatMeasuredLevel(linearValue, levelValue, named) ?? '—';
}

function formatReportDb(value: number | undefined, unit: string): string {
    return Number.isFinite(value) ? levelText(Number(value), markdownTableCell(unit)) : '—';
}

function pythonString(value: string): string {
    return JSON.stringify(value);
}

const CLIPPING_WORDS = { none: 'None', possible: '1 or 2', clipped: '3 or more' } as const;

/** A float file's peak can be beyond full scale: its count is of the samples beyond it, and says so. */
function samplesAtFullScale(channel: ChannelSummary): string {
    return channel.clipping === 'over'
        ? uiNumber(channel.clippingSampleCount ?? 0, 'en') + ' beyond 1.0 FS'
        : CLIPPING_WORDS[channel.clipping ?? 'none'];
}

export function buildMarkdownReport(tracks: readonly ReportTrack[], loop: ReportLoopRegion | undefined, generatedAt: Date): string {
    const now = generatedAt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const lines = [
        '# Audio Analysis Report',
        '',
        '**Generated:** ' + now,
        '',
        '## Tracks',
        '',
        '| File | Channel | Sample Rate | Duration | Channels | Peak |',
        '|------|---------|-------------|----------|----------|------|',
    ];
    tracks.forEach(function (track) {
        const r = track.result;
        const dur = r.durationSeconds ? formatReportDuration(r.durationSeconds) : '-';
        channelsForResult(r).forEach(function (ch: ChannelSummary, channelIndex: number) {
            const peak = ch ? markdownTableCell(reportLevel(ch, ch.peakAbsolute, ch.peakLevelDb)) : '-';
            lines.push('| ' + markdownTableCell(r.fileName) + ' | ' + markdownTableCell(channelLabel(r, channelIndex)) + ' | ' + r.sampleRateHz + ' Hz | ' + dur + ' | ' + r.channelCount + ' | ' + peak + ' |');
        });
    });
    lines.push('');
    const measuredTracks = tracks.filter(function (track) {
        return channelsForResult(track.result).some(function (channel) {
            return !!channel.measurement;
        });
    });
    if (measuredTracks.length > 0) {
        lines.push('## Calibration', '');
        lines.push('| File | Channel | State | Factor | Linear Unit | Level Reference | Source |');
        lines.push('|------|---------|-------|--------|-------------|-----------------|--------|');
        measuredTracks.forEach(function (track) {
            const r = track.result;
            channelsForResult(r).forEach(function (channel, channelIndex) {
                const measurement = channel.measurement;
                if (!measurement) { return; }
                lines.push('| ' + markdownTableCell(r.fileName)
                    + ' | ' + markdownTableCell(channelLabel(r, channelIndex))
                    + ' | ' + markdownTableCell(measurement.calibrationStatus)
                    + ' | ' + formatMeasurementNumber(measurement.factor)
                    + ' | ' + markdownTableCell(measurement.linearUnit)
                    + ' | ' + markdownTableCell(measurement.levelReferenceLabel)
                    + ' | ' + markdownTableCell(measurement.calibrationSource) + ' |');
            });
        });
        lines.push('', '## Measurements', '');
        lines.push('| File | Channel | Peak | Peak Level | Raw Peak | Samples at full scale |');
        lines.push('|------|---------|------|------------|----------|-----------------------|');
        measuredTracks.forEach(function (track) {
            const r = track.result;
            channelsForResult(r).forEach(function (channel, channelIndex) {
                const measurement = channel.measurement;
                if (!measurement) { return; }
                // A source without a full scale (CSV) has neither a full-scale peak nor clipping.
                const fullScale = channel.fullScale;
                lines.push('| ' + markdownTableCell(r.fileName)
                    + ' | ' + markdownTableCell(channelLabel(r, channelIndex))
                    + ' | ' + formatMeasurementNumber(channel.peakAbsolute) + ' ' + markdownTableCell(measurement.linearUnit)
                    // An absolute level named by its reference as wandas names it (never wandas' bare levelUnit "dB"), uncalibrated said so.
                    + ' | ' + formatReportDb(channel.peakLevelDb, (measurement.levelReferenceLabel || channel.sourceLevelReferenceLabel || '(reference unknown)') + (measurement.calibrationStatus === 'uncalibrated' ? ' (uncalibrated)' : ''))
                    + ' | ' + (fullScale ? formatMeasurementNumber(channel.rawPeakFullScale) + ' FS' : '—')
                    + ' | ' + (fullScale ? samplesAtFullScale(channel) : '—') + ' |');
            });
        });
        lines.push('');
    }
    if (loop && tracks.length > 0) {
        const globalStartSec = loop.globalStartSec;
        const globalEndSec = loop.globalEndSec;
        const globalDurationSec = Math.max(0, globalEndSec - globalStartSec);
        // Written to the millisecond; a shorter region with as many decimals (to the microsecond) as keep its
        // length from being written as zero, so a short transient's region is not written as nothing. (Ends a length
        // of at least half the last decimal apart are written apart.)
        let decimals = 3;
        while (decimals < 6 && globalDurationSec > 0 && /^[0.]+$/.test(withMinus(globalDurationSec.toFixed(decimals)))) decimals += 1;
        lines.push('## Loop Region');
        lines.push('');
        lines.push('- Time basis: global comparison timeline (offset-adjusted)');
        lines.push('- Global Start: ' + withMinus(globalStartSec.toFixed(decimals)) + ' s');
        lines.push('- Global End: ' + withMinus(globalEndSec.toFixed(decimals)) + ' s');
        lines.push('- Global Duration: ' + withMinus(globalDurationSec.toFixed(decimals)) + ' s');
        lines.push('');
        lines.push('| Track | Offset | Local Start | Local End | Local Duration | Status |');
        lines.push('|-------|--------|-------------|-----------|----------------|--------|');
        tracks.forEach(function (track) {
            const r = track.result;
            const dur = r.durationSeconds || 0;
            const offset = track.offsetSeconds;
            const localStart = globalStartSec - offset;
            const localEnd = globalEndSec - offset;
            const coveredStart = Math.max(0, localStart);
            const coveredEnd = Math.min(dur, localEnd);
            const inRange = dur > 0 && coveredEnd > coveredStart;
            const status = inRange
                ? ((localStart < 0 || localEnd > dur) ? 'Partial' : 'In range')
                : 'Out of range';
            const localStartText = inRange ? withMinus(coveredStart.toFixed(decimals)) + ' s' : '-';
            const localEndText = inRange ? withMinus(coveredEnd.toFixed(decimals)) + ' s' : '-';
            const localDurationText = inRange ? withMinus((coveredEnd - coveredStart).toFixed(decimals)) + ' s' : '-';
            lines.push('| ' + markdownTableCell(r.fileName) + ' | ' + withMinus(offset.toFixed(3)) + ' s | ' + localStartText + ' | ' + localEndText + ' | ' + localDurationText + ' | ' + status + ' |');
        });
        lines.push('');
    }
    lines.push('', '## Source paths', '', 'Source audio is not embedded; make these paths available when running the notebook.', '');
    tracks.forEach(track => lines.push('- ' + markdownTableCell(track.result.fileName) + ': ' + markdownTableCell(track.result.reportSourcePath ?? track.result.filePath)));
    return lines.join('\n');
}

/**
 * The lines that read a .wdf as the Analyzer does. `wd.load` gives the Frame with the calibration saved in it, which a
 * channel with none entered keeps. A factor entered is of the values the file gives, and wandas' `with_calibration`
 * replaces a Frame's factor: the two are multiplied, as `_entered_on` does in
 * python-backend/services/calibration_profile.py.
 */
function wdfLoadCode(variable: string, path: string, channels: readonly ChannelSummary[]): string[] {
    const code = [variable + ' = wd.load(' + pythonString(path) + ')'];
    const entered: string[] = [];
    channels.forEach(function (channel, index) {
        const measurement = channel.measurement;
        if (measurement?.calibrationStatus !== 'calibrated' || measurement.calibrationSource === 'embedded') { return; }
        entered.push('    ' + index + ': wd.ChannelCalibration(factor=' + variable + '.channels[' + index + '].calibration.factor * '
            + measurement.factor + ', unit=' + pythonString(measurement.linearUnit) + ', ref=' + measurement.referenceValue + '),');
    });
    if (entered.length > 0) {
        code.push(variable + ' = ' + variable + '.with_calibration({', ...entered, '})');
    }
    return code;
}

export function buildNotebook(tracks: readonly ReportTrack[]): string {
    const loadCode = tracks.map(function (track, resultIndex) {
        const result = track.result;
        const channels = channelsForResult(result);
        const variable = 'signal_' + (resultIndex + 1);
        const path = result.reportSourcePath ?? result.filePath;
        if (isWdfFile(result.fileName)) {
            return [...wdfLoadCode(variable, path, channels), variable + '.describe()'].join('\n');
        }
        const code = [variable + ' = wd.read(' + pythonString(path) + ')'];
        if (channels.some(function (channel) {
            return channel.measurement?.calibrationStatus === 'calibrated';
        })) {
            code.push(variable + ' = ' + variable + '.with_calibration([');
            channels.forEach(function (channel) {
                const measurement = channel.measurement;
                const calibrated = measurement?.calibrationStatus === 'calibrated';
                code.push('    wd.ChannelCalibration(factor=' + (calibrated ? measurement.factor : 1)
                    + ', unit=' + pythonString(calibrated ? measurement.linearUnit : '')
                    + ', ref=' + (calibrated ? measurement.referenceValue : 1) + '),');
            });
            code.push('])');
        }
        code.push(variable + '.describe()');
        return code.join('\n');
    }).join('\n\n');
    const nb = {
        nbformat: 4,
        nbformat_minor: 5,
        metadata: {
            kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' },
            language_info: { name: 'python', version: '3.11' }
        },
        cells: [
            {
                cell_type: 'markdown',
                id: 'title',
                metadata: {},
                source: ['# Audio Analysis Report\n', '\nGenerated by WaveGaze Audio Analyzer\n', '\nSource audio is not embedded. Place audio at the paths listed below; browser exports use numbered file aliases.\n']
            },
            {
                cell_type: 'code',
                id: 'imports',
                metadata: {},
                outputs: [],
                source: ['import wandas as wd\n']
            },
            {
                cell_type: 'markdown',
                id: 'files-header',
                metadata: {},
                source: ['## Files\n']
            },
            {
                cell_type: 'code',
                id: 'load-files',
                metadata: {},
                outputs: [],
                source: [loadCode]
            }
        ]
    };
    return JSON.stringify(nb, null, 2);
}
