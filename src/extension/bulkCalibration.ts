import * as fs from 'fs/promises';
import * as path from 'path';
import {
    calibratedCount, channelChoices, fileCalibratedCount, latestCalibrated, planBulkCalibration, isSurveyed, recordingTime, recordingTimeText,
    type BulkChannel, type BulkPlan, type BulkSurvey, type BulkValues,
} from '../shared/analysis/bulkCalibration';
import { defaultReferenceOf, validateCalibrationValueInput } from '../shared/analysis/calibrationModel';
import { fillTemplate, type UiStrings } from '../shared/i18n/strings';
import { userErrorText } from '../shared/protocol/backendProtocol';
import type { CalibrationProfile } from '../shared/analysis/analysisTypes';
import type { CalibrationBulkEntry, CalibrationBulkOutcome } from './calibrationStore';

/**
 * Calibrate all (the folder table's button, #900): reads the listed recordings through the backend, asks for one
 * channel's calibration and writes it to every recording the rules give (shared/analysis/bulkCalibration.ts) in one
 * save. What it asks and tells goes through {@link BulkCalibrationUi}, so the whole sequence runs in a test.
 */

export interface BulkCalibrationUi {
    /** Runs `work` under a cancellable progress notification; `step` advances it by one recording of `total`. */
    progress<T>(title: string, total: number, work: (step: () => void, cancelled: () => boolean) => Promise<T>): Promise<T | undefined>;
    pick<T>(items: Array<{ label: string; description?: string; detail?: string; value: T }>, placeHolder: string): Promise<T | undefined>;
    input(options: { title: string; prompt: string; value: string; validate: (value: string) => string | undefined }): Promise<string | undefined>;
    /** A modal question with one action: true when it was pressed. */
    confirm(message: string, detail: string, action: string): Promise<boolean>;
    /** Says `message`; with `action`, resolves true when that button was pressed. */
    info(message: string, action?: string): Promise<boolean>;
}

export interface BulkCalibrationDeps {
    strings: UiStrings;
    ui: BulkCalibrationUi;
    /** `timeInName`: the time the file's name says it was recorded, when it says one (shared/analysis/bulkCalibration.ts `recordingTime`). */
    survey: (filePath: string) => Promise<{ contentId: string; timeInName?: number; channels: Array<{ label: string; peak: number; factorMin: number; factorMax: number; embedded?: boolean }> }>;
    store: {
        profile(filePath: string): CalibrationProfile | undefined;
        analysisRevision(filePath: string): number;
        writeBulk(entries: readonly CalibrationBulkEntry[]): Promise<CalibrationBulkOutcome>;
        undoBulk(bulkId: number): Promise<CalibrationBulkOutcome>;
    };
    /** The file on disk now: a version that any rewrite changes (size, times in ns, inode), and its modification time. */
    stat?: (filePath: string) => Promise<{ version: string; mtimeMs: number }>;
    /** How an instant is written for the person (their locale), in UTC: recording times are wall-clock digits held as UTC. */
    date?: (ms: number) => string;
}

const SURVEY_CONCURRENCY = 4;

const defaultDate = (ms: number): string => new Date(ms).toLocaleString(undefined, { timeZone: 'UTC' });

/** A replacement keeps none of size, modification and status-change time in ns, and inode all equal (a `cp -p` changes the status-change time and the inode). */
async function fileVersion(filePath: string): Promise<{ version: string; mtimeMs: number }> {
    const stat = await fs.stat(filePath, { bigint: true });
    return { version: [stat.size, stat.mtimeNs, stat.ctimeNs, stat.ino].join(':'), mtimeMs: Number(stat.mtimeMs) };
}

async function surveyAll(filePaths: readonly string[], deps: BulkCalibrationDeps, step: () => void, cancelled: () => boolean): Promise<BulkSurvey[] | undefined> {
    const stat = deps.stat ?? fileVersion;
    const surveys: BulkSurvey[] = new Array<BulkSurvey>(filePaths.length);
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < filePaths.length && !cancelled()) {
            const index = next++;
            const filePath = filePaths[index];
            try {
                const before = await stat(filePath);
                const read = await deps.survey(filePath);
                const after = await stat(filePath);
                // Written to while it was read: its content id may be of neither version.
                if (after.version !== before.version) throw new Error(deps.strings.bulkCalChangedWhileRead);
                surveys[index] = { filePath, contentId: read.contentId, channels: read.channels, version: before.version, time: recordingTime(read.timeInName, before.mtimeMs) };
            } catch (error) {
                surveys[index] = { filePath, error: userErrorText(error, deps.strings) };
            }
            step();
        }
    };
    await Promise.all(Array.from({ length: Math.min(SURVEY_CONCURRENCY, filePaths.length) }, worker));
    return cancelled() ? undefined : surveys;
}

function channelName(strings: UiStrings, channel: BulkChannel): string {
    return fillTemplate(strings.calChannelLabel, { n: channel.channelIndex + 1, label: channel.label });
}

async function askValues(deps: BulkCalibrationDeps, channel: BulkChannel, surveys: readonly BulkSurvey[]): Promise<BulkValues | undefined> {
    const { strings, ui } = deps;
    const date = deps.date ?? defaultDate;
    const latest = latestCalibrated(surveys, filePath => deps.store.profile(filePath), channel);
    const title = fillTemplate(strings.bulkCalTitle, { channel: channelName(strings, channel) });
    const from = latest
        ? fillTemplate(strings.bulkCalPrefillFrom, { file: path.basename(latest.filePath), date: recordingTimeText(latest.time, date) })
        // A .wdf that holds its own calibration of the channel is not a starting value (Calibrate all leaves it as it
        // is), but the list is not uncalibrated either: say so (#944).
        : surveys.some(file => isSurveyed(file) && file.channels[channel.channelIndex]?.label === channel.label && file.channels[channel.channelIndex]?.embedded)
            ? strings.bulkCalPrefillNoneEmbedded
            : strings.bulkCalPrefillNone;
    const factor = await ui.input({ title, prompt: `${strings.bulkCalFactorPrompt} ${from}`, value: latest ? String(latest.values.factor) : '1', validate: value => validateCalibrationValueInput(value, strings) });
    if (factor === undefined) return undefined;
    const unit = await ui.input({
        title, prompt: strings.calUnitPrompt, value: latest?.values.unit ?? 'Pa',
        validate: value => (value.trim() ? undefined : strings.calUnitRequired),
    });
    if (unit === undefined) return undefined;
    const normalizedUnit = unit.trim();
    const reference = await ui.input({
        title,
        prompt: normalizedUnit === 'Pa' ? strings.calReferencePromptPa : fillTemplate(strings.calReferencePrompt, { unit: normalizedUnit }),
        value: String(latest && latest.values.unit === normalizedUnit ? latest.values.referenceValue : defaultReferenceOf(normalizedUnit)),
        validate: value => validateCalibrationValueInput(value, strings),
    });
    if (reference === undefined) return undefined;
    return { factor: Number(factor), unit: normalizedUnit, referenceValue: Number(reference) };
}

function planLines(strings: UiStrings, plan: BulkPlan, date: (ms: number) => string): string[] {
    const overwrites = plan.writes.filter(write => write.overwrites).length;
    return [
        ...(plan.span ? [fillTemplate(strings.bulkCalConfirmSpan, { from: recordingTimeText(plan.span.from, date), to: recordingTimeText(plan.span.to, date) })] : []),
        ...(overwrites ? [fillTemplate(strings.bulkCalConfirmOverwrite, { n: overwrites })] : []),
        ...(plan.keptCalibrated.length ? [fillTemplate(strings.bulkCalKept, { n: plan.keptCalibrated.length })] : []),
        ...(plan.withoutChannel.length ? [fillTemplate(strings.bulkCalWithoutChannel, { n: plan.withoutChannel.length })] : []),
        ...(plan.outOfRange.length ? [fillTemplate(strings.bulkCalOutOfRange, { n: plan.outOfRange.length })] : []),
        ...(plan.unreadable.length ? [fillTemplate(strings.bulkCalUnreadable, { n: plan.unreadable.length })] : []),
    ];
}

/**
 * The whole of Calibrate all for the recordings `filePaths` (the folder table's listed rows, already checked to be
 * the panel's). Resolves once it is written (or given up); the undo stays offered on the notification.
 */
export async function calibrateAll(filePaths: readonly string[], deps: BulkCalibrationDeps): Promise<void> {
    const { strings, ui } = deps;
    const date = deps.date ?? defaultDate;
    const files = [...new Set(filePaths)];
    if (files.length === 0) { await ui.info(strings.bulkCalNoFiles); return; }

    const surveys = await ui.progress(fillTemplate(strings.bulkCalReading, { n: files.length }), files.length,
        (step, cancelled) => surveyAll(files, deps, step, cancelled));
    if (!surveys) return;
    if (!surveys.some(isSurveyed)) { await ui.info(strings.bulkCalNoneReadable); return; }

    const choices = channelChoices(surveys);
    const channel = choices.length === 1
        ? choices[0]
        : await ui.pick(choices.map(choice => ({
            label: channelName(strings, choice),
            description: fillTemplate(strings.bulkCalChannelFiles, { n: choice.files }),
            value: choice,
        })), strings.bulkCalPickChannel);
    if (!channel) return;

    const profileOf = (filePath: string) => deps.store.profile(filePath);
    const calibrated = calibratedCount(surveys, profileOf, channel);
    let overwrite = false;
    if (calibrated > 0) {
        const readable = surveys.filter(isSurveyed).filter(file => file.channels[channel.channelIndex]?.label === channel.label).length;
        const picked = await ui.pick([
            { label: fillTemplate(strings.bulkCalScopeUncalibrated, { n: readable - calibrated - fileCalibratedCount(surveys, profileOf, channel) }), description: strings.bulkCalScopeUncalibratedDetail, value: false },
            { label: fillTemplate(strings.bulkCalScopeOverwrite, { n: calibrated }), value: true },
        ], fillTemplate(strings.bulkCalScopePlaceholder, { n: calibrated }));
        if (picked === undefined) return;
        overwrite = picked;
    }

    const values = await askValues(deps, channel, surveys);
    if (!values) return;

    // The plan fixes each recording's profile and file version now; the write leaves out any that changed since.
    const plan = planBulkCalibration(surveys, profileOf, channel, values, overwrite);
    const revisions = new Map(plan.writes.map(write => [write.filePath, deps.store.analysisRevision(write.filePath)]));
    const lines = planLines(strings, plan, date);
    if (plan.writes.length === 0) { await ui.info([strings.bulkCalNothing, ...lines].join(' ')); return; }
    const confirmed = await ui.confirm(
        fillTemplate(strings.bulkCalConfirm, { n: plan.writes.length }),
        [fillTemplate(strings.bulkCalConfirmValues, { channel: channelName(strings, channel), factor: values.factor, unit: values.unit, reference: values.referenceValue }), ...lines].join('\n'),
        strings.bulkCalApply,
    );
    if (!confirmed) return;

    // Each recording is checked again inside the store's write, after any save queued before it: its file must be
    // the one read (else the content id written would be of other sound) and its calibration the one planned.
    const stat = deps.stat ?? fileVersion;
    const outcome = await deps.store.writeBulk(plan.writes.map(write => ({
        filePath: write.filePath,
        expected: write.expected,
        next: write.next,
        expectedRevision: revisions.get(write.filePath),
        contentRead: write.contentId,
        unchanged: async () => (await stat(write.filePath).catch(() => undefined))?.version === write.version,
    })));
    let changed = 0;
    changed += outcome.changed.length;
    const done = [
        fillTemplate(strings.bulkCalDone, { n: outcome.written.length, channel: channelName(strings, channel) }),
        ...(changed ? [fillTemplate(strings.bulkCalChangedMeanwhile, { n: changed })] : []),
    ].join(' ');
    const { bulkId } = outcome;
    if (outcome.written.length === 0 || bulkId === undefined) { await ui.info(done); return; }
    // One notification; its Undo puts back this write once, in the background of whatever the person does next.
    void ui.info(done, strings.bulkCalUndo).then(async undo => {
        if (!undo) return;
        const undone = await deps.store.undoBulk(bulkId);
        if (undone.gone) { await ui.info(strings.bulkCalUndoGone); return; }
        await ui.info([
            fillTemplate(strings.bulkCalUndone, { n: undone.written.length }),
            ...(undone.changed.length ? [fillTemplate(strings.bulkCalUndoKept, { n: undone.changed.length })] : []),
        ].join(' '));
    });
}
