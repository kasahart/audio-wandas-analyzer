/**
 * The tracks' rows as elements: each one's html, and what of a row follows its track after it is built (its name against
 * the other rows' names, role, time offset, its file changed on disk, its analysis failed, shown or hidden). What is drawn
 * in a row is its Figure's (screens/trackRowsScreen.ts), what its buttons do trackRowEvents.ts's.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { channelLabel, channelsForResult } from '../../../shared/utils/format';
import { buttonMatching } from '../common/domAdapter';
import { isPythonEnvError } from '../common/pythonEnvironmentLabels';
import type { ComparisonTrackState, TrackId } from '../common/types';
import { channelMetricSummaryHtml } from './calibrationDecorations';
import { shownNames, type ShownNames } from '../common/nameParts';
import { channelLaneHtml, trackNameHtml, trackRowHtml } from './trackLaneHtml';
import { trackRowFigureId } from './trackCanvasIds';
import type { TrackRecord, TrackStore } from './trackStore';

export interface TrackRowsBoxDeps {
    document: Document;
    strings: UiStrings;
    trackStore: TrackStore;
    /** A recording's name as every screen writes it. */
    titleOf: (result: Pick<ComparisonTrackState, 'fileName' | 'filePath'>) => string;
    roleChip: {
        /** A recording's role chip; `index`: the track it is of, whose own colour it has without a role. */
        html(filePath: string, index: number | null): string;
        /** What its face shows: the slot's number ('' for none) and the words. */
        shown(filePath: string): { slot: string; text: string };
    };
    rolesChanged(): void;
    /** The button that takes a channel as the base of the transfer function. */
    pairReferenceButton(trackId: TrackId, channelIndex: number): string;
    audioHtml(trackId: TrackId, index: number, source: string): string;
    /** What the box says with no row in it. */
    emptyText(): string;
    choosePython(): void;
}

export interface TrackRowsBox {
    html(): string;
    /** The rows in `wrap` made again for the tracks there are now. The plots of a track of the same analysis stay the very elements they were, so their pictures stay on screen (R3). */
    rebuild(wrap: HTMLElement): void;
    /** The rows' <audio> elements. */
    audioHtml(): string;
    /** Each header's name drawn again against the tracks shown now (a track taken off or hidden may have been what one differed from). */
    syncNames(): void;
    /** The role chips follow the slots (set here, on the entry table or on the comparison's legend). */
    syncRoleChips(): void;
    /** Each track whose file changed after it was analysed shows its "analyse again" button; the others hide it. */
    syncSourceChanged(): void;
    /** A track that could not be analysed says why over its row. */
    syncErrors(): void;
    /** The rows of the tracks not hidden, and the words where there is none. */
    syncShown(): void;
    syncOffsets(): void;
}

export function createTrackRowsBox(deps: TrackRowsBoxDeps): TrackRowsBox {
    const { document, strings, trackStore, titleOf } = deps;
    const laneHtml = ({ id: trackId, protocolIndex: trackIndex, result }: TrackRecord, channelIndex: number): string => {
        const channels = channelsForResult(result);
        return channelLaneHtml({
            trackId,
            trackIndex,
            channelIndex,
            channelCount: channels.length,
            channelLabel: channelLabel(result, channelIndex),
            metricSummaryHtml: channelMetricSummaryHtml(channels[channelIndex], strings.peakLabel),
            splitHint: strings.hintTrackSplit,
            splitLabel: strings.trackSplitLabel,
            referenceButtonHtml: channels.length > 1 ? deps.pairReferenceButton(trackId, channelIndex) : undefined,
        });
    };
    const rowHtml = (record: TrackRecord, names: ShownNames): string => {
        const { id: trackId, protocolIndex: trackIndex, result } = record, channels = channelsForResult(result);
        return trackRowHtml({
            trackId,
            trackIndex,
            fileName: titleOf(result),
            filePath: result.filePath,
            channelCount: result.channelCount,
            sampleRateHz: result.sampleRateHz,
            durationSeconds: result.durationSeconds,
            declaredSeconds: result.declaredSeconds,
            channels,
            roleChipHtml: deps.roleChip.html(result.filePath, trackIndex),
            playable: !!result.audioSource,
            lanesHtml: channels.map((_, channelIndex) => laneHtml(record, channelIndex)).join(''),
            referenceButtonHtml: channels.length === 1 ? deps.pairReferenceButton(trackId, 0) : undefined,
            namesShown: names,
        }, strings);
    };
    let shownNow: { key: string; names: ShownNames } | null = null;
    /** The names of the tracks shown (not hidden): a header keeps the parts of its name that differ from the others (#943). The same object while they are the same. */
    function namesShown(): ShownNames {
        const names = trackStore.displayOrder.map(id => trackStore.require(id)).filter(record => !record.runtime.hidden).map(record => titleOf(record.result));
        const key = names.join('\n');
        if (shownNow?.key !== key) shownNow = { key, names: shownNames(names) };
        return shownNow.names;
    }
    /** What each header's name element was drawn from (one built with its row has none yet). */
    const nameDrawnFor = new WeakMap<Element, { own: string; names: ShownNames }>();
    /** The analysis each track's row was last built of. */
    const builtOf = new Map<string, number>();
    const html = (): string => {
        const names = namesShown();
        builtOf.clear();
        return trackStore.displayOrder.map(trackId => {
            const record = trackStore.require(trackId);
            builtOf.set(trackId, record.analysed);
            return rowHtml(record, names);
        }).join('');
    };
    /** Each channel's plot in the rows under `root`, by its track and channel. */
    const plots = (root: HTMLElement): Map<string, HTMLElement> => new Map(Array.from(root.querySelectorAll<HTMLElement>('.track-channel-lane'), lane =>
        [lane.dataset.trackId + '/' + lane.dataset.channelIndex, lane.querySelector<HTMLElement>('.track-row-figure')] as const).filter((entry): entry is [string, HTMLElement] => entry[1] !== null));
    const errorOverlay = (index: number, error: string): HTMLElement => {
        const overlay = document.createElement('div');
        overlay.id = 'track-error-overlay-' + index;
        overlay.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:8px;background:var(--track-bg);z-index:2';
        const msg = document.createElement('span');
        msg.style.cssText = 'color:#e8637a;font-size:12px;text-align:center;white-space:pre-wrap;word-break:break-all;max-height:3em;overflow:hidden';
        msg.textContent = strings.analysisFailed + error;
        msg.title = error;
        overlay.appendChild(msg);
        if (isPythonEnvError(error)) {
            const btn = document.createElement('button');
            btn.className = 'track-btn';
            btn.style.cssText = 'font-size:12px;padding:2px 8px';
            btn.textContent = strings.configurePython || 'Configure Python environment';
            btn.addEventListener('click', () => deps.choosePython());
            overlay.appendChild(btn);
        }
        return overlay;
    };
    return {
        html,
        rebuild(wrap) {
            const before = plots(wrap), of = new Map(builtOf), made = document.createElement('div');
            made.innerHTML = html();
            const after = plots(made);
            for (const trackId of trackStore.displayOrder) {
                const { analysed, protocolIndex, result } = trackStore.require(trackId);
                if (of.get(trackId) !== analysed) continue;
                channelsForResult(result).forEach((_, channel) => {
                    const plot = before.get(trackId + '/' + channel), place = after.get(trackId + '/' + channel);
                    if (!plot || !place) return;
                    // (The track may stand at another place in the host's list now, which its plot is found by.)
                    plot.id = trackRowFigureId(protocolIndex, channel);
                    place.replaceWith(plot);
                });
            }
            wrap.replaceChildren(...Array.from(made.children));
        },
        audioHtml: () => trackStore.activeIds().map(trackId => {
            const { protocolIndex, result } = trackStore.require(trackId);
            return result.audioSource ? deps.audioHtml(trackId, protocolIndex, result.audioSource) : '';
        }).join(''),
        syncNames() {
            const names = namesShown();
            trackStore.displayOrder.forEach(trackId => {
                const { protocolIndex, result } = trackStore.require(trackId);
                const name = document.querySelector('#track-row-' + protocolIndex + ' .track-title-row .track-name');
                if (!name) return;
                // Drawn again only when the names it is drawn against changed (this runs on every render).
                const own = titleOf(result), last = nameDrawnFor.get(name);
                if (last?.own === own && last.names === names) return;
                const fresh = document.createElement('div');
                fresh.innerHTML = trackNameHtml(own, result.filePath, names);
                const drawn = fresh.firstElementChild;
                if (!drawn) return;
                nameDrawnFor.set(drawn, { own, names });
                name.replaceWith(drawn);
            });
        },
        syncRoleChips() {
            let roleChanged = false;
            document.querySelectorAll<HTMLDetailsElement>('.track-header details.role-chip').forEach(chip => {
                const filePath = chip.dataset.filePath ?? '';
                const shown = deps.roleChip.shown(filePath);
                const face = chip.querySelector<HTMLElement>('.role-chip-face');
                if (chip.open || !face || (face.dataset.role === shown.slot && face.textContent === shown.text)) return;
                if (face.dataset.role !== shown.slot) roleChanged = true;
                // The chip's own track (a file opened twice is two tracks, each its own colour).
                const trackId = chip.closest<HTMLElement>('.track-row')?.dataset.trackId as TrackId | undefined;
                chip.outerHTML = deps.roleChip.html(filePath, trackId ? trackStore.protocolIndexForId(trackId) : null);
            });
            if (roleChanged) deps.rolesChanged();
        },
        syncSourceChanged() {
            trackStore.displayOrder.forEach(trackId => {
                const button = buttonMatching(document, '[data-action="reanalyze-changed"][data-track-id="' + trackId + '"]');
                if (button) button.hidden = !trackStore.require(trackId).sourceChanged;
            });
        },
        syncErrors() {
            trackStore.displayOrder.forEach(trackId => {
                const { protocolIndex, result, runtime } = trackStore.require(trackId);
                if (runtime.hidden) return;
                document.getElementById('track-error-overlay-' + protocolIndex)?.remove();
                if (result.error) document.getElementById('track-row-' + protocolIndex)?.appendChild(errorOverlay(protocolIndex, result.error));
            });
        },
        syncShown() {
            const rows = Array.from(document.querySelectorAll<HTMLElement>('.track-row'));
            // まず各行の display を更新する
            rows.forEach(row => {
                const trackId = row.getAttribute('data-track-id') as TrackId | null;
                if (trackId && trackStore.protocolIndexForId(trackId) !== null) row.style.display = trackStore.require(trackId).runtime.hidden ? 'none' : 'flex';
            });
            // 次に空状態を判定する（削除済み or 全非表示）
            const emptyState = document.getElementById('empty-state');
            if (!emptyState) return;
            emptyState.classList.toggle('is-visible', rows.every(row => row.style.display === 'none'));
            const message = emptyState.querySelector('p');
            const text = deps.emptyText();
            if (message && message.textContent !== text) message.textContent = text;
        },
        syncOffsets() {
            trackStore.displayOrder.forEach(trackId => {
                const { protocolIndex, runtime } = trackStore.require(trackId);
                const value = document.getElementById('offset-val-' + protocolIndex);
                if (!value) return;
                const offset = runtime.offsetSeconds;
                value.textContent = (offset >= 0 ? '+' : '') + offset.toFixed(3) + 's';
                // A shifted track keeps its offset in sight; at 0 the row is out of the way.
                value.closest('.track-row')?.classList.toggle('is-shifted', offset !== 0);
            });
        },
    };
}
