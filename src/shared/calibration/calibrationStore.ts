import {
    appliedCalibration, calibratedChannels, cloneProfile, defaultReferenceOf, identityChannel, profilesEqual,
    validateCalibrationValueInput, validateCalibrationFactorInput, profileForChannels, calibrationPickerStrings,
    describeChannelCalibration, type AppliedCalibration, type CalibrationChannelDescriptor, type SourceLevel,
} from '../analysis/calibrationModel';
import { fillTemplate, type UiStrings } from '../i18n/strings';
import { backendErrorCode } from '../protocol/backendProtocol';
import { baseName } from '../analysis/entryMetadata';
import type { CalibrationDialogs } from './calibrationDialogs';
import type {
    AnalysisResultWithError,
    CalibrationProfile,
    ChannelCalibrationDefinition,
} from '../analysis/analysisTypes';

/** What the profiles are stored under, in each host's own store. */
export const CALIBRATION_PROFILES_KEY = 'audioWandasAnalyzer.calibrationProfiles.v1';
const PROFILE_UNCHANGED = Symbol('profile-unchanged');

/** One recording of a bulk write: written only while its stored profile is still `expected`. */
export interface CalibrationBulkEntry {
    filePath: string;
    expected: CalibrationProfile | undefined;
    next: CalibrationProfile;
    /** Asked inside the write, after any save queued before it: false leaves the recording as it is (its file changed). */
    unchanged?: () => Promise<boolean>;
    /** The recording's analysisRevision when the plan was confirmed: any write since (same values included) leaves it. */
    expectedRevision?: number;
    /** The content the survey read of the file (checked unchanged by `unchanged`): what it holds now (#901). */
    contentRead?: string;
}

export interface CalibrationBulkOutcome {
    written: string[];
    /** Their calibration changed after the plan was made: left as they are. */
    changed: string[];
    /** Names this bulk write for its undo (undoBulk); absent when nothing was written. */
    bulkId?: number;
    /** undoBulk only: the write named is no longer the last bulk write (or was undone already), so nothing was done. */
    gone?: boolean;
}

export interface CalibrationChangeEvent {
    /** The recording's {@link CalibrationStoreHost.fileKey}; compare it to a panel's paths through that same function. */
    filePath: string;
    analysisRevision: number;
}

/** What differs between the hosts: where the profiles are kept, what names a recording there, and the dialogs. */
export interface CalibrationStoreHost {
    /** The stored profiles by {@link fileKey}, as they are now. */
    profiles(): Record<string, CalibrationProfile>;
    save(profiles: Record<string, CalibrationProfile>): PromiseLike<void>;
    /** Runs one read, check and save with no other page's between them, where other pages keep profiles in the same place. */
    exclusive?(write: () => Promise<void>): Promise<void>;
    /** The one name of a recording, whichever of its paths is given. */
    fileKey(filePath: string): string;
    strings(): UiStrings;
    dialogs: Pick<CalibrationDialogs, 'pick' | 'input' | 'info'>;
}

/**
 * Whether `stored` is `attempted` or `attempted` bound to a content since (bindContent): a bind changes no value, so a
 * request made under the unbound profile still speaks for the stored one (its stale-calibration discard, #901).
 */
function sameExceptBinding(stored: CalibrationProfile, attempted: CalibrationProfile): boolean {
    const unbound: CalibrationProfile = {
        schemaVersion: stored.schemaVersion,
        channels: stored.channels.map((channel, index) => {
            if (attempted.channels[index]?.sourceContentId !== undefined) return { ...channel };
            const { sourceContentId: _bound, ...values } = channel;
            return values;
        }),
    };
    return profilesEqual(unbound, attempted);
}
const sameProfile = (left: CalibrationProfile | undefined, right: CalibrationProfile | undefined): boolean =>
    left === undefined || right === undefined ? left === right : profilesEqual(left, right);

function channelDescriptors(result: AnalysisResultWithError, strings: UiStrings): CalibrationChannelDescriptor[] {
    return (result.channels ?? []).map((channel, channelIndex) => ({
        channelIndex,
        label: channel.label || fillTemplate(strings.calibrationChannelFallback, { n: channelIndex + 1 }),
        measurement: channel.measurement,
        rawPeakFullScale: channel.rawPeakFullScale,
    }));
}

/**
 * The calibration profiles a host keeps, their analysis revisions, and the questions one is entered with. One store per
 * activation (or page) owns the revision counters, the change listeners and the write queue.
 */
export class CalibrationProfileStore {
    private readonly analysisRevisions = new Map<string, number>();
    private readonly listeners = new Set<(event: CalibrationChangeEvent) => void>();
    private writeQueue: Promise<void> | undefined;
    /** The last bulk write, by canonical key: what each recording had before and was given. Undone once. */
    private lastBulk: { id: number; record: Array<{ key: string; before: CalibrationProfile | undefined; after: CalibrationProfile; revision: number }> } | undefined;
    private bulkCount = 0;
    /** The content each file held when it was last analysed or scanned under its calibration, by canonical key. */
    private readonly readContent = new Map<string, string>();
    private readonly appliedListeners = new Set<(filePath: string) => void>();

    constructor(private readonly host: CalibrationStoreHost) {}

    onDidChange(listener: (event: CalibrationChangeEvent) => void): { dispose(): void } {
        this.listeners.add(listener);
        return { dispose: () => { this.listeners.delete(listener); } };
    }

    /**
     * Fires with a file's canonical key when {@link applied} changed because a read of the file named another content
     * (#901) or gave an older calibration its content (#1348): no value changed, so nothing is analysed again; only the
     * folder table's mark, and the calibrations an export takes from it, follow.
     */
    onDidChangeApplied(listener: (filePath: string) => void): { dispose(): void } {
        this.appliedListeners.add(listener);
        return { dispose: () => { this.appliedListeners.delete(listener); } };
    }

    /**
     * The calibrations of the file's channels that apply to the file as it was last read (#901): one confirmed for
     * its content, or for no content yet. Until the file is read under it, a stored calibrated channel is taken to
     * apply. The backend decides for each analysis (resolve_calibration_profile); this only words the folder table's
     * mark, which is each channel's own.
     */
    applied(filePath: string): AppliedCalibration[] {
        const key = this.host.fileKey(filePath);
        const stored = this.profiles()[key];
        const read = this.readContent.get(key);
        return calibratedChannels(stored).filter((channel) => !read || !channel.sourceContentId || channel.sourceContentId === read).map(appliedCalibration);
    }

    /** The channels (from 0) {@link applied} has a calibration for: the ones the folder table marks. */
    applies(filePath: string): number[] {
        return this.applied(filePath).map((channel) => channel.channelIndex);
    }

    /**
     * A read of the file (an analysis or a scan, under `applied` or under no calibration) named its content:
     * remembered for {@link applies} whether or not a calibration was sent, and a stored calibration that names no
     * content yet is bound to it ({@link bindContent}) when it is the one applied.
     */
    async contentRead(filePath: string, applied: CalibrationProfile | undefined, sourceContentId: string): Promise<void> {
        const key = this.host.fileKey(filePath);
        const before = JSON.stringify(this.applied(key));
        this.readContent.set(key, sourceContentId);
        if (applied) await this.bindContent(key, applied, sourceContentId);
        if (JSON.stringify(this.applied(key)) !== before) {
            for (const listener of this.appliedListeners) listener(key);
        }
    }

    profile(filePath: string): CalibrationProfile | undefined {
        const stored = this.profiles()[this.host.fileKey(filePath)];
        return stored ? cloneProfile(stored) : undefined;
    }

    analysisRevision(filePath: string): number {
        return this.analysisRevisions.get(this.host.fileKey(filePath)) ?? 0;
    }

    async discardStale(filePath: string, error: unknown, failedProfile: CalibrationProfile): Promise<boolean> {
        if (backendErrorCode(error) !== 'stale-calibration') {
            return false;
        }
        let discarded = false;
        await this.persistProfile(filePath, (current) => {
            if (!current || !sameExceptBinding(current, failedProfile)) {
                return PROFILE_UNCHANGED;
            }
            discarded = true;
            return undefined;
        });
        return discarded;
    }

    /**
     * Binds the calibrated channels of a profile stored before calibrations named their file's content (#896) to the
     * content an analysis under that same profile read (#901), so a later file of other content under the name no
     * longer gets them. Only while the stored profile is still the one applied. The values do not change: no revision
     * bump, no change event, nothing analysed again.
     */
    async bindContent(filePath: string, applied: CalibrationProfile, sourceContentId: string): Promise<boolean> {
        const key = this.host.fileKey(filePath);
        let bound = false;
        await this.enqueueWrite(async () => {
            const next = { ...this.profiles() };
            const current = next[key];
            if (!current || !profilesEqual(current, applied)) { return; }
            // A calibrated channel stored without a content takes the one read; the rest are kept as they are.
            const updated: CalibrationProfile = {
                schemaVersion: current.schemaVersion,
                channels: current.channels.map((channel) => channel.status === 'calibrated' && !channel.sourceContentId
                    ? { ...channel, sourceContentId }
                    : { ...channel }),
            };
            if (profilesEqual(updated, current)) { return; }
            next[key] = updated;
            await this.host.save(next);
            bound = true;
        });
        return bound;
    }

    /** Asks for one channel's calibration of a displayed track and stores it; the channels come from the track, not the Webview. */
    async configureTrack(result: AnalysisResultWithError): Promise<void> {
        const [first] = result.channels ?? [];
        if (!first) {
            void this.host.dialogs.info(this.host.strings().calNoChannels);
            return;
        }
        await this.configureProfile(result.filePath, channelDescriptors(result, this.host.strings()), {
            unit: first.sourceUnit,
            levelReferenceLabel: first.sourceLevelReferenceLabel,
        }, result.sourceContentId);
    }

    /**
     * `source` is wandas' unit and level label for the file as read, before calibration, which words the uncalibrated
     * choice. `sourceContentId` names the content of the file the track shows: the values entered are confirmed for it,
     * and the backend stops applying them when the file holds other content (calibration_profile.py).
     */
    private async configureProfile(
        filePath: string, channels: CalibrationChannelDescriptor[], source: SourceLevel, sourceContentId: string | undefined,
    ): Promise<boolean> {
        const strings = this.host.strings(), { dialogs } = this.host;
        const wording = calibrationPickerStrings(strings, source);
        const channelName = (index: number, label: string): string => fillTemplate(strings.calChannelLabel, { n: index + 1, label });

        const current = profileForChannels(this.profile(filePath), channels);
        const resetAll: unique symbol = Symbol('reset-all');
        const picked = await dialogs.pick<number | typeof resetAll>(
            [
                ...channels.map((channel) => ({
                    icon: 'settings-gear',
                    label: channelName(channel.channelIndex, channel.label),
                    description: describeChannelCalibration(strings, wording, current.channels[channel.channelIndex], channel.measurement),
                    value: channel.channelIndex,
                })),
                // Last: the first entry is the one a bare Enter takes, and this one drops the saved values.
                {
                    icon: 'discard',
                    label: wording.calResetAllLabel,
                    description: strings.calResetAllDescription,
                    value: resetAll,
                },
            ],
            fillTemplate(strings.calConfigurePlaceholder, { file: baseName(filePath) }),
        );
        if (picked === undefined) {
            return false;
        }

        if (picked === resetAll) {
            await this.persistProfile(filePath, () => undefined);
            void dialogs.info(fillTemplate(wording.calResetDone, { file: baseName(filePath) }));
            return true;
        }

        const channelIndex = picked;
        const channel = channels.find((candidate) => candidate.channelIndex === channelIndex);
        if (!channel) {
            throw new Error(`Calibration channel was not found: ${channelIndex}`);
        }
        const existing = current.channels[channelIndex] ?? identityChannel(channel);
        const name = channelName(channelIndex, channel.label);
        const mode = await dialogs.pick(
            [
                {
                    label: strings.calModeCalibratedLabel,
                    description: wording.calModeCalibratedDescription,
                    value: 'calibrated' as const,
                },
                {
                    label: wording.calModeUncalibratedLabel,
                    description: wording.calModeUncalibratedDescription,
                    value: 'uncalibrated' as const,
                },
            ],
            name,
        );
        if (!mode) {
            return false;
        }

        if (mode === 'uncalibrated') {
            await this.persistChannel(filePath, channels, channelIndex, identityChannel(channel));
            return true;
        }

        const factor = await dialogs.input({
            title: fillTemplate(strings.calFactorTitle, { channel: name }),
            prompt: wording.calFactorPrompt,
            value: existing.status === 'calibrated' ? String(existing.factor) : '1',
            validate: (value) => validateCalibrationFactorInput(value, channel.rawPeakFullScale, strings),
        });
        if (factor === undefined) {
            return false;
        }

        const unit = await dialogs.input({
            title: fillTemplate(strings.calUnitTitle, { channel: name }),
            prompt: strings.calUnitPrompt,
            value: existing.status === 'calibrated' ? existing.unit : 'Pa',
            validate: (value) => value.trim() ? undefined : strings.calUnitRequired,
        });
        if (unit === undefined) {
            return false;
        }
        const normalizedUnit = unit.trim();

        // The reference stored is of the unit it was given in: another unit starts from its own.
        const defaultReference = existing.status === 'calibrated' && existing.unit === normalizedUnit
            ? existing.referenceValue
            : defaultReferenceOf(normalizedUnit);
        const referenceValue = await dialogs.input({
            title: fillTemplate(strings.calReferenceTitle, { channel: name }),
            prompt: normalizedUnit === 'Pa'
                ? strings.calReferencePromptPa
                : fillTemplate(strings.calReferencePrompt, { unit: normalizedUnit }),
            value: String(defaultReference),
            validate: (value) => validateCalibrationValueInput(value, strings),
        });
        if (referenceValue === undefined) {
            return false;
        }

        await this.persistChannel(filePath, channels, channelIndex, {
            channelIndex,
            expectedLabel: channel.label,
            status: 'calibrated',
            source: 'manual',
            factor: Number(factor),
            unit: normalizedUnit,
            referenceValue: Number(referenceValue),
            ...(sourceContentId ? { sourceContentId } : {}),
        });
        return true;
    }

    /**
     * Writes many recordings' profiles in one save (Calibrate all, #900). Inside the write queue each recording is
     * checked again: one whose stored profile is no longer the one the plan was made from is left as it is. Nothing
     * is written when the save fails; the change events follow a successful save, one per recording written.
     */
    async writeBulk(entries: readonly CalibrationBulkEntry[]): Promise<CalibrationBulkOutcome> {
        const outcome: CalibrationBulkOutcome = { written: [], changed: [] };
        await this.enqueueWrite(async () => {
            const next = { ...this.profiles() };
            const written: Array<{ key: string; before: CalibrationProfile | undefined; after: CalibrationProfile }> = [];
            for (const entry of entries) {
                const key = this.host.fileKey(entry.filePath);
                const current = next[key];
                const revisionMoved = entry.expectedRevision !== undefined && (this.analysisRevisions.get(key) ?? 0) !== entry.expectedRevision;
                if (!sameProfile(current, entry.expected) || revisionMoved || (entry.unchanged && !await entry.unchanged())) {
                    outcome.changed.push(entry.filePath);
                    continue;
                }
                next[key] = cloneProfile(entry.next);
                if (entry.contentRead) this.readContent.set(key, entry.contentRead);
                written.push({ key, before: current ? cloneProfile(current) : undefined, after: cloneProfile(entry.next) });
                outcome.written.push(entry.filePath);
            }
            if (written.length === 0) return;
            await this.host.save(next);
            this.notify(written.map(({ key }) => key));
            this.bulkCount += 1;
            // Each recording's revision after this write: any later write of it (even of the same values) moves it.
            this.lastBulk = { id: this.bulkCount, record: written.map(entry => ({ ...entry, revision: this.analysisRevisions.get(entry.key) ?? 0 })) };
            outcome.bulkId = this.bulkCount;
        });
        return outcome;
    }

    /**
     * Puts back what bulk write `bulkId` replaced, once, in one save, while it is still the last bulk write: only
     * recordings whose profile is still the one it wrote (calibrated again since, they stay as they are).
     */
    async undoBulk(bulkId: number): Promise<CalibrationBulkOutcome> {
        const outcome: CalibrationBulkOutcome = { written: [], changed: [] };
        await this.enqueueWrite(async () => {
            if (this.lastBulk?.id !== bulkId) { outcome.gone = true; return; }
            const { record } = this.lastBulk;
            const next = { ...this.profiles() };
            const restored: string[] = [];
            for (const { key, before, after, revision } of record) {
                // Written again since (a track's calibration, even of the same values, moves the revision): kept.
                // A scan or analysis since may have bound an older channel to its content (bindContent): no value changed, so it is still undone.
                const stored = next[key];
                if (!stored || !sameExceptBinding(stored, after) || (this.analysisRevisions.get(key) ?? 0) !== revision) { outcome.changed.push(key); continue; }
                if (before) next[key] = cloneProfile(before); else delete next[key];
                restored.push(key);
            }
            if (restored.length > 0) await this.host.save(next);
            this.lastBulk = undefined;
            outcome.written.push(...restored);
            this.notify(restored);
        });
        return outcome;
    }

    /**
     * Another page changed the stored profiles from `before` to `after`: as after a write here, each recording whose
     * values changed gets a new revision and is analysed again. One only bound to its content (bindContent) keeps both.
     */
    changedElsewhere(before: Record<string, CalibrationProfile>, after: Record<string, CalibrationProfile>): void {
        const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => !sameProfile(before[key], after[key]));
        const boundOnly = (key: string): boolean => !!before[key] && !!after[key] && sameExceptBinding(after[key], before[key]);
        this.notify(changed.filter(key => !boundOnly(key)));
        for (const key of changed.filter(boundOnly)) for (const listener of this.appliedListeners) listener(key);
    }

    private notify(keys: readonly string[]): void {
        for (const key of keys) {
            const analysisRevision = this.bumpAnalysisRevision(key);
            for (const listener of this.listeners) {
                listener({ filePath: key, analysisRevision });
            }
        }
    }

    /** Runs one write after the ones before it (one at a time, whichever way they were asked for). */
    private async enqueueWrite(write: () => Promise<void>): Promise<void> {
        const previous = this.writeQueue ?? Promise.resolve();
        const operation = previous.catch(() => undefined).then(() => (this.host.exclusive ? this.host.exclusive(write) : write()));
        this.writeQueue = operation;
        try {
            await operation;
        } finally {
            if (this.writeQueue === operation) {
                this.writeQueue = undefined;
            }
        }
    }

    private profiles(): Record<string, CalibrationProfile> {
        return this.host.profiles();
    }

    private bumpAnalysisRevision(canonicalPath: string): number {
        const next = (this.analysisRevisions.get(canonicalPath) ?? 0) + 1;
        this.analysisRevisions.set(canonicalPath, next);
        return next;
    }

    private async persistProfile(
        filePath: string,
        updateProfile: (
            current: CalibrationProfile | undefined,
        ) => CalibrationProfile | undefined | typeof PROFILE_UNCHANGED,
    ): Promise<void> {
        const key = this.host.fileKey(filePath);
        await this.enqueueWrite(async () => {
            const next = { ...this.profiles() };
            const current = next[key] ? cloneProfile(next[key]) : undefined;
            const updated = updateProfile(current);
            if (updated === PROFILE_UNCHANGED) { return; }
            if (updated) {
                next[key] = cloneProfile(updated);
            } else {
                delete next[key];
            }
            await this.host.save(next);
            this.notify([key]);
        });
    }

    private async persistChannel(
        filePath: string,
        channels: CalibrationChannelDescriptor[],
        channelIndex: number,
        channel: ChannelCalibrationDefinition,
    ): Promise<void> {
        // The values were confirmed for the content the track read: that is what the file holds now (#901).
        if (channel.sourceContentId) this.readContent.set(this.host.fileKey(filePath), channel.sourceContentId);
        await this.persistProfile(filePath, (stored) => {
            const latest = profileForChannels(stored, channels);
            latest.channels[channelIndex] = channel;
            return latest.channels.some((entry) => entry.status === 'calibrated') ? latest : undefined;
        });
    }
}
