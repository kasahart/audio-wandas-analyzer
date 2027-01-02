import { createAnswerSlot, type AnswerSlot } from '../common/answerStore';
import type {
    ComparisonTrackState,
    LazyRequestState,
    CursorAnswers,
    TimelineSpan,
    TrackId,
    TrackRuntimeState,
} from '../common/types';
import { placeAfter } from '../../../shared/utils/directorySelection';
import { HostRequests } from '../common/hostRequests';
import { OWN_COLORS } from '../../../shared/gui/roleColors';

export interface TrackRecord {
    readonly id: TrackId;
    /** The track's analysis, as the host last sent it (the store's slot behind it: TrackStore.applyAnalysisUpdate). */
    readonly result: ComparisonTrackState;
    protocolIndex: number;
    active: boolean;
    readonly runtime: TrackRuntimeState;
    /** What the track asked the host for: its cursor spectrum ('slice') and its held line's (heldSpectrum.ts). */
    readonly requests: HostRequests<LazyRequestState | null>;
    /** The cursor spectrum's kept answers last named by the backend (their keys and window; checked against the cursor by cursorAnswersAt). */
    readonly cursorAnswers: AnswerSlot<CursorAnswers>;
    /** The kept answers of the line held of this track (heldSpectrum.ts), where one is. */
    readonly heldAnswers: AnswerSlot<CursorAnswers>;
    /**
     * The file changed on disk after this analysis (a lazy answer came back stale-source): asking again cannot mend it,
     * so the rows ask nothing more and say so until the track is analysed again (cleared with the analysis state).
     */
    sourceChanged: boolean;
    /** Counts the analyses this track has had: the host's list sent again with the same result for it is the same analysis, whose answers and pictures stay. */
    readonly analysed: number;
}

/** A record with the slot its analysis is kept in: only the store writes it. */
interface KeptRecord extends TrackRecord {
    readonly analysis: AnswerSlot<ComparisonTrackState>;
    analysed: number;
}

/** Whether the host sent a recording's result again as it was (another recording was added or taken off). */
function sameAnalysis(before: ComparisonTrackState, next: ComparisonTrackState): boolean {
    const keys = new Set([...Object.keys(before), ...Object.keys(next)] as Array<keyof ComparisonTrackState>);
    // (Neither the page's own name for the track nor where its sound is fetched from is of the analysis.)
    keys.delete('trackId');
    keys.delete('audioSource');
    return [...keys].every(key => JSON.stringify(before[key]) === JSON.stringify(next[key]));
}

export interface ReconcileResult {
    added: TrackId[];
    removed: TrackId[];
    protocolOrderChanged: boolean;
}

export class TrackStore {
    private readonly records = new Map<TrackId, KeptRecord>();
    private readonly locallyRemovedIds = new Map<TrackId, string>();
    /** Files whose tracks come back: the files each stands behind (returnsAfter). */
    private readonly returning = new Map<string, readonly string[]>();
    private protocolOrder: TrackId[] = [];
    private nextTrackId = 1;
    displayOrder: TrackId[] = [];
    private fastestRate = 0;

    constructor(
        results: readonly ComparisonTrackState[],
        private readonly createRuntime: () => TrackRuntimeState,
        /** A file shown for a look alone, no track (common/selectionSync.ts). */
        private readonly looks: (filePath: string) => boolean = () => false,
    ) {
        results.forEach((result, protocolIndex) => {
            const record = this.createRecord(result, protocolIndex);
            this.protocolOrder.push(record.id);
            this.displayOrder.push(record.id);
            this.assignOwnColor(record);
        });
        this.noteRates();
    }

    /** The fastest sample rate (Hz) of the recordings the host last sent: one closed since still counts. */
    get fastestRateHz(): number { return this.fastestRate; }

    private noteRates(): void {
        this.fastestRate = Math.max(0, ...this.activeResults().map(result => result.sampleRateHz || 0));
    }

    /**
     * Gives a new track the own colour (roleColors.ownColor) the tracks on screen use least, the first such: up to as many
     * tracks as there are colours, each has a different one. A track keeps its colour while it stays.
     */
    private assignOwnColor(record: TrackRecord): void {
        const uses = OWN_COLORS.map(() => 0);
        this.records.forEach((other) => {
            if (other !== record && other.active && other.runtime.ownColorIndex !== undefined) uses[other.runtime.ownColorIndex % uses.length]++;
        });
        record.runtime.ownColorIndex = uses.indexOf(Math.min(...uses));
    }

    get(id: TrackId): TrackRecord | undefined {
        return this.records.get(id);
    }

    require(id: TrackId): TrackRecord {
        const record = this.records.get(id);
        if (!record) {
            throw new Error(`Unknown TrackId: ${id}`);
        }
        return record;
    }

    idAtProtocolIndex(index: number): TrackId | null {
        if (!Number.isInteger(index) || index < 0 || index >= this.protocolOrder.length) {
            return null;
        }
        const id = this.protocolOrder[index];
        const record = this.records.get(id);
        return record?.active ? id : null;
    }

    protocolIndexForId(id: TrackId): number | null {
        const record = this.records.get(id);
        return record?.active ? record.protocolIndex : null;
    }

    activeIds(): TrackId[] {
        return this.protocolOrder.filter((id) => this.records.get(id)?.active);
    }

    globalSpan(): TimelineSpan {
        let startSec = Infinity, endSec = -Infinity;
        this.activeIds().forEach((id) => {
            const record = this.require(id);
            if (record.runtime.hidden || record.result.error) {
                return;
            }
            const off = record.runtime.offsetSeconds;
            const dur = record.result.durationSeconds || 0;
            startSec = Math.min(startSec, off);
            endSec = Math.max(endSec, off + dur);
        });
        if (!isFinite(startSec)) {
            startSec = 0;
        }
        if (!isFinite(endSec) || endSec <= startSec) {
            endSec = startSec + 1;
        }
        return { startSec, endSec, spanSec: endSec - startSec };
    }

    remove(id: TrackId): boolean {
        const record = this.records.get(id);
        if (!record?.active) {
            return false;
        }
        record.active = false;
        this.locallyRemovedIds.set(id, record.result.filePath);
        this.clearAsyncState(record);
        this.records.delete(id);
        this.displayOrder = this.displayOrder.filter((candidate) => candidate !== id);
        return true;
    }

    allowExplicitSelection(filePath: string): void {
        this.locallyRemovedIds.forEach((removedPath, id) => {
            if (removedPath === filePath) {
                this.locallyRemovedIds.delete(id);
            }
        });
    }

    /** The track of `filePath`, once it is made, stands behind those of `after`, not last; null: last, as any other. */
    returnsAfter(filePath: string, after: readonly string[] | null): void {
        if (after) this.returning.set(filePath, after); else this.returning.delete(filePath);
    }

    /** All the files are taken off, or are another folder's: none comes back to a place. */
    noneReturns(): void { this.returning.clear(); }

    reorder(fromId: TrackId, toId: TrackId): boolean {
        const fromPosition = this.displayOrder.indexOf(fromId);
        const toPosition = this.displayOrder.indexOf(toId);
        if (fromPosition === -1 || toPosition === -1) {
            return false;
        }
        this.displayOrder.splice(fromPosition, 1);
        this.displayOrder.splice(toPosition, 0, fromId);
        this.passingLast();
        return true;
    }

    /** Drawn for a look alone: compared, exported and counted nowhere (docs/design-spec.md D11). */
    isPassing(id: TrackId): boolean { return this.looks(this.require(id).result.filePath); }

    /** One looked at stands under the tracks. */
    passingLast(): void {
        this.displayOrder = [...this.displayOrder.filter(id => !this.isPassing(id)), ...this.displayOrder.filter(id => this.isPassing(id))];
    }

    /** The results of the active tracks, in protocol order: what the runtime's protocol indices point into. */
    activeResults(): ComparisonTrackState[] {
        return this.activeIds().map(id => this.require(id).result);
    }

    /**
     * The host's new results replace the old ones: each track keeps its identity, its runtime state and the audio
     * source it already plays from. Returns what changed and the new protocol-ordered results.
     */
    applyAnalysisUpdate(results: ComparisonTrackState[]): ReconcileResult & { results: ComparisonTrackState[] } {
        const reconciliation = this.reconcile(results, (nextResult, previousResult) =>
            Object.assign({}, nextResult, { audioSource: previousResult?.audioSource || nextResult.audioSource || '' }));
        this.passingLast();
        this.noteRates();
        return { ...reconciliation, results: this.activeResults() };
    }

    reconcile(
        results: ComparisonTrackState[],
        mergeResult: (next: ComparisonTrackState, previous?: ComparisonTrackState) => ComparisonTrackState,
    ): ReconcileResult {
        const previousProtocolOrder = this.activeIds();
        const previousProtocolIndices = new Map(previousProtocolOrder.map((id) => [id, this.require(id).protocolIndex]));
        const candidatesByPath = new Map<string, KeptRecord[]>();
        this.protocolOrder.forEach((id) => {
            const record = this.records.get(id);
            if (!record?.active) {
                return;
            }
            const candidates = candidatesByPath.get(record.result.filePath) ?? [];
            candidates.push(record);
            candidatesByPath.set(record.result.filePath, candidates);
        });
        const locallyRemovedByPath = new Map<string, number>();
        this.locallyRemovedIds.forEach((filePath) => {
            locallyRemovedByPath.set(filePath, (locallyRemovedByPath.get(filePath) ?? 0) + 1);
        });

        const previousDisplayOrder = this.displayOrder.slice();
        const nextProtocolOrder: TrackId[] = [];
        const retained = new Set<TrackId>();
        const added: TrackId[] = [];

        results.forEach((nextResult, protocolIndex) => {
            const candidates = candidatesByPath.get(nextResult.filePath);
            const existing = candidates?.shift();
            if (existing) {
                const merged = mergeResult(nextResult, existing.result);
                // (A file written since is analysed anew, also where its result reads alike.)
                const same = !existing.sourceChanged && sameAnalysis(existing.result, merged);
                existing.analysis.set({ ...merged, trackId: existing.id });
                existing.protocolIndex = protocolIndex;
                existing.active = true;
                // What is on its way was asked under the list before; what has come is of this analysis still.
                if (same) existing.requests.clear(); else { existing.analysed += 1; this.clearAnalysisState(existing); }
                retained.add(existing.id);
                nextProtocolOrder.push(existing.id);
                return;
            }
            const tombstoneCount = locallyRemovedByPath.get(nextResult.filePath) ?? 0;
            if (tombstoneCount > 0) {
                locallyRemovedByPath.set(nextResult.filePath, tombstoneCount - 1);
                return;
            }
            const nextProtocolIndex = nextProtocolOrder.length;
            const record = this.createRecord(mergeResult(nextResult), nextProtocolIndex);
            retained.add(record.id);
            added.push(record.id);
            nextProtocolOrder.push(record.id);
        });

        const removed: TrackId[] = [];
        this.records.forEach((record) => {
            if (record.active && !retained.has(record.id)) {
                record.active = false;
                this.clearAsyncState(record);
                removed.push(record.id);
                this.records.delete(record.id);
            }
        });
        nextProtocolOrder.forEach((id, protocolIndex) => {
            this.require(id).protocolIndex = protocolIndex;
        });
        // Colours for the new tracks once the tracks gone have given theirs back.
        added.forEach((id) => this.assignOwnColor(this.require(id)));
        this.protocolOrder = nextProtocolOrder;
        const retainedDisplay = previousDisplayOrder.filter((id) => retained.has(id));
        this.displayOrder = retainedDisplay;
        for (const id of added) {
            const { filePath } = this.require(id).result, after = this.returning.get(filePath);
            const place = after ? placeAfter(this.displayOrder.map(shown => this.require(shown).result.filePath), after) : this.displayOrder.length;
            this.displayOrder.splice(place, 0, id);
            this.returning.delete(filePath);
        }
        const protocolOrderChanged = previousProtocolOrder.length !== nextProtocolOrder.length
            || previousProtocolOrder.some((id, index) => id !== nextProtocolOrder[index])
            || nextProtocolOrder.some((id, index) => previousProtocolIndices.get(id) !== index);
        return { added, removed, protocolOrderChanged };
    }

    private createRecord(result: ComparisonTrackState, protocolIndex: number): TrackRecord {
        const id = `track-${this.nextTrackId++}` as TrackId;
        const analysis = createAnswerSlot<ComparisonTrackState>();
        analysis.set(result);
        const record: KeptRecord = {
            id,
            analysis,
            get result() {
                const kept = analysis.get();
                if (!kept) throw new Error(`No analysis is kept of ${id}`);
                return kept;
            },
            protocolIndex,
            active: true,
            runtime: this.createRuntime(),
            requests: new HostRequests(),
            cursorAnswers: createAnswerSlot<CursorAnswers>(),
            heldAnswers: createAnswerSlot<CursorAnswers>(),
            sourceChanged: false,
            analysed: 1,
        };
        result.trackId = id;
        this.records.set(id, record);
        return record;
    }

    private clearAnalysisState(record: TrackRecord): void {
        record.sourceChanged = false;
        this.clearAsyncState(record);
    }

    private clearAsyncState(record: TrackRecord): void {
        record.requests.clear();
        record.cursorAnswers.clear();
        record.heldAnswers.clear();
    }
}
