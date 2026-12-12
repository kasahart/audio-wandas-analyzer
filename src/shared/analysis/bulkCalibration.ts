import type { CalibrationProfile, ChannelCalibrationDefinition } from './analysisTypes';
import { cloneProfile, identityCalibrationProfile, profileForChannels } from './calibrationModel';

/**
 * Calibrate all (the folder table, #900): which recordings get one calibration of one channel, and the profile each
 * is written with. The rules only; the numbers (content id, the factors a channel may take) come from the backend
 * (python-backend/services/calibration_survey.py) and the prompts and the store are the extension's.
 */

/**
 * One recording as the backend read it for Calibrate all: `version` is the file on disk when it was read (size, times
 * to the nanosecond and inode, taken before and after the read), `time` when it was recorded ({@link RecordingTime}).
 */
export interface BulkSurveyedFile {
    filePath: string;
    contentId: string;
    /** `embedded`: the file holds a calibration of the channel (a .wdf), which Calibrate all leaves as it is. */
    channels: ReadonlyArray<{ label: string; peak: number; factorMin: number; factorMax: number; embedded?: boolean }>;
    version: string;
    time: RecordingTime;
}

/**
 * When a recording was made, for the dates Calibrate all shows: the time its name says (the trend view's rule,
 * python-backend/services/recording_time.py), else the file's modification time. A copy from a recorder or a sync
 * often gives every file one modification time, which would say nothing about the recordings (#944).
 *
 * `nameSeconds` is the name's time as the backend answers it: seconds since 1970 counted as if the name's digits were
 * UTC. It is written in UTC, so that it shows the name's digits whatever the zone (the trend view's date axis does the
 * same), and two names compare by it. `ms` is a real instant: the modification time, or for a name the same digits
 * in the local zone, used only to compare with a recording whose name says no time (a digit time that the local zone
 * skips, at a daylight saving change, moves by the hour there).
 */
export interface RecordingTime {
    ms: number;
    nameSeconds?: number;
}

export function recordingTime(timeInName: number | undefined, mtimeMs: number): RecordingTime {
    if (timeInName === undefined || !Number.isFinite(timeInName)) return { ms: mtimeMs };
    const digits = new Date(timeInName * 1000);
    const ms = new Date(
        digits.getUTCFullYear(), digits.getUTCMonth(), digits.getUTCDate(),
        digits.getUTCHours(), digits.getUTCMinutes(), digits.getUTCSeconds(),
    ).getTime();
    return { ms, nameSeconds: timeInName };
}

/** Earlier first: two names by their digits, anything else by the instant. */
export function compareRecordingTimes(a: RecordingTime, b: RecordingTime): number {
    return a.nameSeconds !== undefined && b.nameSeconds !== undefined ? a.nameSeconds - b.nameSeconds : a.ms - b.ms;
}

/** How a recording time is written: `date(ms, utc)` writes an instant, in UTC when asked (a name's digits). */
export function recordingTimeText(time: RecordingTime, date: (ms: number, utc: boolean) => string): string {
    return time.nameSeconds !== undefined ? date(time.nameSeconds * 1000, true) : date(time.ms, false);
}

/** A recording the backend could not read (missing, not audio, non-finite samples): never written. */
export interface BulkUnreadableFile {
    filePath: string;
    error: string;
}

export type BulkSurvey = BulkSurveyedFile | BulkUnreadableFile;

export const isSurveyed = (survey: BulkSurvey): survey is BulkSurveyedFile => !('error' in survey);

export interface BulkChannel {
    channelIndex: number;
    label: string;
}

export interface BulkValues {
    factor: number;
    unit: string;
    referenceValue: number;
}

/**
 * The channel's calibration as it applies to the file read now: `source-changed` is one entered for other content
 * (#895), which the backend does not apply, so Calibrate all counts it with the uncalibrated ones.
 */
export type BulkChannelState = 'uncalibrated' | 'calibrated' | 'source-changed';

const descriptors = (file: BulkSurveyedFile) => file.channels.map((channel, channelIndex) => ({ channelIndex, label: channel.label }));

/** The stored profile as it applies to the file's channels now (a profile of other channels counts as none). */
export function currentProfile(stored: CalibrationProfile | undefined, file: BulkSurveyedFile): CalibrationProfile {
    return profileForChannels(stored, descriptors(file));
}

export function channelState(stored: CalibrationProfile | undefined, file: BulkSurveyedFile, channelIndex: number): BulkChannelState {
    const entry = currentProfile(stored, file).channels[channelIndex];
    if (entry?.status !== 'calibrated') return 'uncalibrated';
    return entry.sourceContentId && entry.sourceContentId !== file.contentId ? 'source-changed' : 'calibrated';
}

/** The channels the recordings have, by position and name, and how many recordings have each: the choice offered. */
export function channelChoices(surveys: readonly BulkSurvey[]): Array<BulkChannel & { files: number }> {
    const counts = new Map<string, BulkChannel & { files: number }>();
    for (const file of surveys.filter(isSurveyed)) {
        file.channels.forEach((channel, channelIndex) => {
            const key = JSON.stringify([channelIndex, channel.label]);
            const found = counts.get(key) ?? { channelIndex, label: channel.label, files: 0 };
            found.files += 1;
            counts.set(key, found);
        });
    }
    return [...counts.values()].sort((a, b) => a.channelIndex - b.channelIndex || b.files - a.files || a.label.localeCompare(b.label));
}

const hasChannel = (file: BulkSurveyedFile, channel: BulkChannel): boolean => file.channels[channel.channelIndex]?.label === channel.label;

/**
 * The values to start from: those of the most recently recorded recording of the list ({@link RecordingTime}) whose
 * channel is calibrated (applying to it as it is now), and which recording that is. None when no recording of the
 * list has one.
 */
export function latestCalibrated(
    surveys: readonly BulkSurvey[], profileOf: (filePath: string) => CalibrationProfile | undefined, channel: BulkChannel,
): { values: BulkValues; filePath: string; time: RecordingTime } | undefined {
    let latest: { values: BulkValues; filePath: string; time: RecordingTime } | undefined;
    for (const file of surveys.filter(isSurveyed)) {
        if (!hasChannel(file, channel)) continue;
        const stored = profileOf(file.filePath);
        if (channelState(stored, file, channel.channelIndex) !== 'calibrated') continue;
        const entry = currentProfile(stored, file).channels[channel.channelIndex];
        if (latest && compareRecordingTimes(latest.time, file.time) >= 0) continue;
        latest = { values: { factor: entry.factor, unit: entry.unit, referenceValue: entry.referenceValue }, filePath: file.filePath, time: file.time };
    }
    return latest;
}

/** One recording to write: the profile it has now (written only if it still has it) and the one it gets. */
export interface BulkWrite {
    filePath: string;
    expected: CalibrationProfile | undefined;
    next: CalibrationProfile;
    /** Its channel was calibrated (and applied) before: the write overwrites it. */
    overwrites: boolean;
    version: string;
    /** When it was recorded. */
    time: RecordingTime;
    /** The content the survey read, which the written channel is confirmed for. */
    contentId: string;
}

export interface BulkPlan {
    writes: BulkWrite[];
    /** Calibrated already, left as they are (not overwriting). */
    keptCalibrated: string[];
    /** Without the channel at that position and of that name. */
    withoutChannel: string[];
    /** The factor is outside the range the channel's peak allows (the backend's own rule). */
    outOfRange: string[];
    unreadable: BulkUnreadableFile[];
    /** The written recordings' earliest and latest recording times ({@link compareRecordingTimes}), for the confirmation. */
    span?: { from: RecordingTime; to: RecordingTime };
}

/** The profile a recording is written with: its other channels as they are, the chosen one calibrated for its content. */
export function bulkProfile(stored: CalibrationProfile | undefined, file: BulkSurveyedFile, channel: BulkChannel, values: BulkValues): CalibrationProfile {
    // A stored channel at the same position with the same name is kept even when the file's other channels changed:
    // writing one channel never resets another's calibration.
    const identity = identityCalibrationProfile(descriptors(file));
    const base: CalibrationProfile = {
        schemaVersion: 1,
        channels: identity.channels.map(entry => {
            const kept = stored?.channels.find(candidate => candidate.channelIndex === entry.channelIndex && candidate.expectedLabel === entry.expectedLabel);
            return kept ? { ...kept } : entry;
        }),
    };
    const written: ChannelCalibrationDefinition = {
        channelIndex: channel.channelIndex,
        expectedLabel: channel.label,
        status: 'calibrated',
        source: 'manual',
        factor: values.factor,
        unit: values.unit,
        referenceValue: values.referenceValue,
        sourceContentId: file.contentId,
    };
    return cloneProfile({ schemaVersion: base.schemaVersion, channels: base.channels.map(entry => (entry.channelIndex === channel.channelIndex ? written : entry)) });
}

type Verdict =
    | { kind: 'write'; write: BulkWrite }
    | { kind: 'kept' | 'without' | 'range'; filePath: string }
    | { kind: 'unreadable'; file: BulkUnreadableFile };

function verdictOf(
    survey: BulkSurvey, profileOf: (filePath: string) => CalibrationProfile | undefined, channel: BulkChannel, values: BulkValues, overwrite: boolean,
): Verdict {
    if (!isSurveyed(survey)) return { kind: 'unreadable', file: survey };
    if (!hasChannel(survey, channel)) return { kind: 'without', filePath: survey.filePath };
    const stored = profileOf(survey.filePath);
    const calibrated = channelState(stored, survey, channel.channelIndex) === 'calibrated';
    if (calibrated && !overwrite) return { kind: 'kept', filePath: survey.filePath };
    // The file's own calibration (a .wdf) with none entered over it: a factor entered would be of its values in the
    // physical unit, not of the input the other recordings give, so one calibration for all is never written to it.
    if (!calibrated && survey.channels[channel.channelIndex].embedded) return { kind: 'kept', filePath: survey.filePath };
    const { factorMin, factorMax } = survey.channels[channel.channelIndex];
    if (!(values.factor >= factorMin && values.factor <= factorMax)) return { kind: 'range', filePath: survey.filePath };
    return {
        kind: 'write',
        write: { filePath: survey.filePath, expected: stored, next: bulkProfile(stored, survey, channel, values), overwrites: calibrated, version: survey.version, time: survey.time, contentId: survey.contentId },
    };
}

export function planBulkCalibration(
    surveys: readonly BulkSurvey[],
    profileOf: (filePath: string) => CalibrationProfile | undefined,
    channel: BulkChannel,
    values: BulkValues,
    overwrite: boolean,
): BulkPlan {
    const verdicts = surveys.map(survey => verdictOf(survey, profileOf, channel, values, overwrite));
    const pathsOf = (kind: 'kept' | 'without' | 'range'): string[] =>
        verdicts.flatMap(verdict => (verdict.kind === kind ? [verdict.filePath] : []));
    const writes = verdicts.flatMap(verdict => (verdict.kind === 'write' ? [verdict.write] : []));
    const times = writes.map(write => write.time).sort(compareRecordingTimes);
    return {
        writes,
        keptCalibrated: pathsOf('kept'),
        withoutChannel: pathsOf('without'),
        outOfRange: pathsOf('range'),
        unreadable: verdicts.flatMap(verdict => (verdict.kind === 'unreadable' ? [verdict.file] : [])),
        ...(times.length ? { span: { from: times[0], to: times[times.length - 1] } } : {}),
    };
}

/**
 * How many recordings of the list have the channel calibrated by the file itself (a .wdf) with none entered over it:
 * left as they are whichever choice is made, so they are counted with neither the uncalibrated nor those to overwrite.
 */
export function fileCalibratedCount(surveys: readonly BulkSurvey[], profileOf: (filePath: string) => CalibrationProfile | undefined, channel: BulkChannel): number {
    return surveys.filter(isSurveyed)
        .filter(file => hasChannel(file, channel) && file.channels[channel.channelIndex].embedded === true
            && channelState(profileOf(file.filePath), file, channel.channelIndex) !== 'calibrated')
        .length;
}

/** How many recordings of the list have the channel calibrated now (the overwrite choice says so). */
export function calibratedCount(surveys: readonly BulkSurvey[], profileOf: (filePath: string) => CalibrationProfile | undefined, channel: BulkChannel): number {
    return surveys.filter(isSurveyed)
        .filter(file => hasChannel(file, channel) && channelState(profileOf(file.filePath), file, channel.channelIndex) === 'calibrated')
        .length;
}
