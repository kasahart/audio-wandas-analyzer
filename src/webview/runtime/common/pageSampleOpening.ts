import type { UiStrings } from '../../../shared/i18n/strings';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import { isCondition } from '../../../shared/dataset/conditions';
import { sampleSetText } from '../../../shared/samples/sampleSetText';
import type { ComparisonState } from '../../state/comparison';
import type { SampleOpeningMessage } from '../../../shared/samples/sampleOpeningMessage';
import type { TrackId } from './types';
import { createSampleOpening, type SampleOpening, type SampleOpeningDeps } from './sampleOpening';
import type { SampleNote } from './sampleNote';
import { createSampleTour, type TourLine } from './sampleTour';

interface TrackResult { filePath: string; error?: unknown; channelCount: number }

/** What an opening sets on the page: the parts whose own setters the controls use. */
export interface SampleOpeningPage {
    document: Document;
    strings: UiStrings;
    compareView: { shown(): boolean; showTracks(): void };
    trackActions: { select(filePaths: readonly string[], replace: boolean): void };
    entryScreen: { pickedLine(): string | null; tracksChanged(): void; loaded(): boolean; slotsOnlyIn(folder: string): void; setSort(column: 'value', descending: boolean): void; openPictures: SampleOpeningDeps['openPictures']; compareOn: SampleOpeningDeps['compare']; compareGroups: SampleOpeningDeps['compareGroups']; rowInfo(line: string): { label: string } };
    comparison: Pick<ComparisonState, 'slots' | 'compared' | 'quietly'>;
    arrangements: { now(): string; goTo(stop: 'tiles'): void };
    /** The recording that sounds, a track's or a tile's, and the band it sounds through. */
    sounds: { soundingFile(): string | null; begun(): boolean };
    band: { heard(): object | null };
    selection: { has(filePath: string): boolean };
    store: { activeIds(): readonly TrackId[]; require(id: TrackId): { result: TrackResult } };
    tracks: { ofFile(filePath: string): { id: TrackId; result: TrackResult } | null | undefined };
    layout: { readonly touchPlays: boolean; readonly spectrumCollapsed: boolean; setSpectrumCollapsed(collapsed: boolean): void };
    pair: { readonly reference: { trackId: TrackId; channelIndex: number } | null; setReference(reference: { trackId: TrackId; channelIndex: number }): void };
    moveCursor: SampleOpeningDeps['moveCursor'];
    spectrum: { harmonicsNear(trackId: string, nearHz: number, cursor: number): ReturnType<SampleOpeningDeps['harmonicsNear']> };
    view: { readonly cursor: number };
    note: SampleNote;
}

export interface PageSampleOpening extends SampleOpening {
    /** What is compared, on screen or playing may have changed: the line on the next step follows (sampleTour.ts). */
    sync(): void;
    /** The comparison was exported. */
    exported(): void;
    /** "Show the answer": the finished comparison the set was made for. */
    answer(): void;
    /** The line's ✕, or another folder: it and what is left of the opening go. */
    close(): void;
}

/** A sample set just opened shows what it was made to show (sampleOpening.ts), with the controls' own setters. */
export function createPageSampleOpening({ document, strings, compareView, trackActions, entryScreen, selection, store, tracks, layout, pair, moveCursor, spectrum, view, note, comparison, arrangements, sounds, band }: SampleOpeningPage): PageSampleOpening {
    const lineOf = (line: string | null, slot: number): TourLine | null => (line ? { filePath: isCondition(line) ? null : fileOfKey(line), key: line, name: entryScreen.rowInfo(line).label, slot } : null);
    const lineAt = (slot: number): TourLine | null => lineOf(comparison.slots()[slot] ?? null, slot);
    const tour = createSampleTour({
        document, strings, note, requestAnimationFrame: run => { requestAnimationFrame(run); }, now: () => performance.now(), after: (run, ms) => { setTimeout(run, ms); },
        page: () => ({
            arrangement: arrangements.now(), rolePlays: layout.touchPlays && ['tiles', 'compare', 'tracks'].includes(arrangements.now()), picked: lineOf(entryScreen.pickedLine(), -1), compared: lineAt(comparison.compared()), base: lineAt(0),
            sounding: sounds.soundingFile(), making: !sounds.begun(), band: band.heard() !== null,
        }),
    });
    const opening = createSampleOpening({
        // The set's tracks take the place of those shown before (another set's), as the host's own opening did, on the
        // tracks view: the comparison's view hides the cursor spectrum.
        showFiles: filePaths => { if (compareView.shown()) compareView.showTracks(); trackActions.select(filePaths, true); entryScreen.tracksChanged(); },
        oldTracksShown: () => store.activeIds().some(id => !selection.has(store.require(id).result.filePath)),
        track: filePath => {
            const record = tracks.ofFile(filePath);
            if (!record) return undefined;
            return record.result.error ? 'failed' : { id: record.id, channels: record.result.channelCount };
        },
        openSpectrum: () => { if (layout.spectrumCollapsed) layout.setSpectrumCollapsed(false); },
        setReference: trackId => {
            const now = pair.reference;
            if (now?.trackId !== trackId || now.channelIndex !== 0) pair.setReference({ trackId: trackId as TrackId, channelIndex: 0 });
        },
        moveCursor,
        harmonicsNear: (trackId, nearHz) => spectrum.harmonicsNear(trackId, nearHz, view.cursor),
        tableReady: () => entryScreen.loaded(),
        sortByValue: () => entryScreen.setSort('value', true),
        openPictures: basePath => { entryScreen.openPictures(basePath); arrangements.goTo('tiles'); },
        compare: (basePath, comparedPath, operation) => entryScreen.compareOn(basePath, comparedPath, operation),
        compareGroups: (base, compared, operation) => entryScreen.compareGroups(base, compared, operation),
        events: document,
        now: () => Date.now(),
        // The line says what is on screen (the order of the table, its first recording, the peak to look at), so it comes
        // once that is there, never while Python starts; an opening that ended short of it gets no line.
        shown: message => { if (message.tour) tour.begin(message.tour); else note.show(sampleSetText(message.set, strings).look); },
    });
    const close = (): void => { opening.cancel(); tour.end(); note.show(null); };
    // (What a set shows by itself is no edit of the user's.)
    const begin = (message: SampleOpeningMessage): void => comparison.quietly(() => { close();
        const [first] = message.tracks;
        if (first) entryScreen.slotsOnlyIn(first.replace(/[\\/][^\\/]*$/, ''));
        opening.begin(message);
    });
    return {
        ...opening, begin, close,
        progress() { comparison.quietly(() => opening.progress()); tour.sync(); },
        sync: () => tour.sync(),
        exported: () => tour.exported(),
        answer() { const answer = tour.answer(); if (answer) begin(answer); },
    };
}
