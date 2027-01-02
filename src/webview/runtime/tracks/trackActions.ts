/**
 * What is done to the tracks: files shown as tracks or taken off, a track's place among the others, its time offset.
 * Each keeps the choice of files, the rows, the sound and what is asked of the backend in step.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import type { SelectionSync } from '../common/selectionSync';
import type { TrackId, TracksStand } from '../common/types';
import type { createTrackLookup } from './trackLookup';
import type { TrackRecord, TrackStore } from './trackStore';

export interface TrackActionsDeps {
    document: Document;
    strings: Pick<UiStrings, 'announceTrackRemoved' | 'trackKept' | 'trackFirst' | 'trackLast'>;
    store: TrackStore;
    tracks: Pick<ReturnType<typeof createTrackLookup>, 'ofFile' | 'indexOf' | 'runtimeAt'>;
    selection: Pick<SelectionSync, 'has' | 'add' | 'remove' | 'clear' | 'paths' | 'passing' | 'isPassing' | 'lookAt'>;
    /** The host is asked for the files chosen now (`none`: they were all taken off). */
    ask(none?: boolean): void;
    /** How many of the files listed are chosen is shown again. */
    count(): void;
    /** A track goes: its sound, and what is kept and asked of it. */
    leaving(record: TrackRecord): void;
    /** What the host holds for a file taken off is let go, once the track is off: a host may answer with the tracks left before this returns. */
    release(filePath: string): void;
    /** Gone, for the folder's table: its tracks and roles; and for the table's marks, after any change. */
    gone(filePath: string): void;
    changed(): void;
    /** What is compared is about to change by the user's hand (`goingOn`: a drag not let go yet). */
    changing(goingOn?: boolean): void;
    /** An offset changed (`invalidate` what was asked at the old one, show the new). */
    offsetChanged(): void;
    /** The rows' names and which are hidden. */
    syncShown(): void;
    redraw(): void;
    askAtCursor(): void;
    announce(text: string): void;
    /** Said beside the control pressed. */
    say(text: string): void;
}

export function createTrackActions(deps: TrackActionsDeps) {
    const { document, strings, store, tracks, selection } = deps;
    /** The files as they stood, while some that were taken off are put back. */
    let stood: readonly string[] | null = null;
    /** A file chosen no more has no place to come back to, also where its track was still on its way. */
    function takeOff(filePath: string): void {
        selection.remove(filePath);
        if (selection.passing === filePath) selection.lookAt(null);
        store.returnsAfter(filePath, null);
    }
    function clear(): void {
        selection.clear();
        selection.lookAt(null);
        store.noneReturns();
    }
    /** Tracks are analysed (waveform, spectrogram) for the files compared from the entry table, or the old screen's. */
    function select(filePaths: readonly string[], replace = false): void {
        if (replace) clear();
        const wanted = filePaths.filter(filePath => replace || !selection.has(filePath));
        if (!wanted.length && !replace) return;
        for (const filePath of wanted) {
            store.allowExplicitSelection(filePath);
            const place = stood?.indexOf(filePath) ?? -1, after = stood && place >= 0 ? stood.slice(0, place) : undefined;
            selection.add(filePath, after);
            store.returnsAfter(filePath, after ?? null);
        }
        deps.count();
        deps.ask();
    }
    function reorder(from: TrackId, to: TrackId): void {
        if (!store.reorder(from, to)) return;
        const wrap = document.getElementById('stacked-wrap');
        for (const id of store.displayOrder) {
            const row = document.getElementById('track-row-' + tracks.indexOf(id));
            if (row) wrap?.appendChild(row);
        }
        deps.redraw();
        deps.askAtCursor();
    }
    /** A track's offset changed: spectra asked for at the old offset are stale, and every view of the offset follows. */
    function setOffset(index: number, seconds: number, ask = true): void {
        deps.changing(!ask);
        tracks.runtimeAt(index).offsetSeconds = seconds;
        deps.offsetChanged();
        deps.redraw();
        if (ask) deps.askAtCursor();
    }
    return {
        select, reorder, setOffset,
        /**
         * A recording shown for a look, under the tracks and no track itself, in the place of the one looked at before
         * (docs/design-spec.md D11); one that was a track is none from then on. No edit: nothing that is compared changes.
         */
        look(this: void, filePath: string): void {
            if (selection.passing === filePath) return;
            takeOff(filePath);
            store.allowExplicitSelection(filePath);
            selection.lookAt(filePath);
            deps.count();
            deps.ask();
            deps.changed();
            deps.redraw();
        },
        stand(this: void): TracksStand {
            const records = store.displayOrder.map(id => store.require(id)).filter(record => selection.has(record.result.filePath));
            return {
                files: [...new Set([...records.map(record => record.result.filePath), ...selection.paths])],
                offsets: records.map(record => [record.result.filePath, record.runtime.offsetSeconds] as const),
            };
        },
        /** `run` puts back files taken off: each track comes back to its place among `files`, not last. Returns the files that came back. */
        puttingBack(this: void, files: readonly string[], run: () => void): string[] {
            const before = new Set(selection.paths), outer = stood;
            stood = files;
            try { run(); } finally { stood = outer; }
            return selection.paths.filter(filePath => !before.has(filePath) && files.includes(filePath));
        },
        /** Shows files as tracks (each analysed if it is not yet), or takes them off the track view: one request for all of them. */
        setShown(this: void, filePaths: readonly string[], shown: boolean): void {
            if (shown) {
                // A hidden track asked for again is shown again.
                const hidden = filePaths.map(tracks.ofFile).filter(record => !!record?.runtime.hidden);
                for (const record of hidden) if (record) record.runtime.hidden = false;
                if (hidden.length) {
                    deps.syncShown();
                    deps.redraw();
                }
                select(filePaths);
            } else {
                const leaving = filePaths.filter(filePath => selection.has(filePath));
                for (const filePath of leaving) takeOff(filePath);
                if (leaving.length) {
                    deps.count();
                    deps.ask();
                }
            }
            deps.changed();
        },
        /** The one shown for a look is a track from now on. */
        keep(this: void, id: TrackId): void {
            const filePath = store.get(id)?.result.filePath;
            if (filePath === undefined || !selection.isPassing(filePath)) return;
            deps.changing();
            select([filePath]);
            deps.changed();
            deps.redraw();
            deps.announce(strings.trackKept);
        },
        hideAll(this: void): void {
            clear();
            deps.count();
            deps.ask(true);
        },
        moveBy: (index: number, seconds: number): void => setOffset(index, tracks.runtimeAt(index).offsetSeconds + seconds),
        remove(this: void, id: TrackId): void {
            const record = store.get(id);
            if (!record?.active) return;
            const { result, protocolIndex } = record;
            // (Its offset goes with its track, before its role does.)
            if (!selection.isPassing(result.filePath)) deps.changing();
            document.getElementById('track-row-' + protocolIndex)?.remove();
            deps.leaving(record);
            record.runtime.hidden = true;
            const place = store.displayOrder.indexOf(id);
            store.remove(id);
            deps.release(result.filePath);
            // Off the track view is off the entry table's tracks and slots too.
            takeOff(result.filePath);
            deps.count();
            deps.gone(result.filePath);
            deps.announce((strings.announceTrackRemoved || 'Track {n} removed').replace('{n}', String((place !== -1 ? place : protocolIndex) + 1)));
            deps.syncShown();
            deps.redraw();
            deps.askAtCursor();
        },
        /** One place up or down among the tracks shown; its menu stays open, so the button is there for the next step. */
        step(this: void, id: TrackId, by: -1 | 1): void {
            const shown = store.displayOrder.filter(other => !store.require(other).runtime.hidden && !store.isPassing(other));
            const next = shown[shown.indexOf(id) + by];
            const pressed = document.activeElement as HTMLElement | null;
            if (next === undefined) { deps.say(by < 0 ? strings.trackFirst : strings.trackLast); return; }
            reorder(id, next);
            pressed?.focus?.({ preventScroll: true });
        },
    };
}
