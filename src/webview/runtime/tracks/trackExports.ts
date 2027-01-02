/**
 * What the Export menu writes of the tracks: the rows as one image, the cursor spectrum's table, the loop as WAV and
 * the analysis report. The image and the table hold every shown track, also those out of view: what they lack is asked
 * for first, and they are written once it has come (or after EXPORT_WAIT_MS, as far as it got).
 */
import { buildMarkdownReport, buildNotebook, type ReportLoopRegion, type ReportTrack } from '../../../shared/report/analysisReport';
import { csvFile } from '../../../shared/utils/csv';
import { formatClockTime } from '../../../shared/utils/format';
import type { UiStrings } from '../../../shared/i18n/strings';
import { withoutLines } from '../../figure/exportTable';
import type { TracksFigureScreen } from '../../screens/tracksFigure';
import { composeTrackCanvases, rowSays, rowSaysPlaced, visibleExportCanvases } from '../common/exportDownloads';
import type { FileSaving } from '../common/fileSaving';
import type { TaskStatusState } from '../common/hintFooter';
import type { HostMessenger } from '../common/hostMessaging';
import { wavLoopRegions } from '../common/runtimeExports';
import type { ComparisonTrackState, LoopRegion } from '../common/types';
import { trackNameText } from './trackLaneHtml';
import type { TrackStore } from './trackStore';

/** How long an export waits for what it asked for (ms). */
const EXPORT_WAIT_MS = 30000;

/** The tracks a saved Recipe is for: those on screen that could be read, not the one shown for a look (#1589). */
export const tracksForRecipe = (store: Pick<TrackStore, 'activeIds' | 'isPassing' | 'require'>) => store.activeIds().filter(id => !store.isPassing(id))
    .map(id => store.require(id)).filter(({ runtime, result }) => !runtime.hidden && !result.error).map(({ result }) => result);

export interface TrackExportsDeps {
    document: Document;
    window: Pick<Window, 'setTimeout'>;
    strings: UiStrings;
    messaging: Pick<HostMessenger, 'post'>;
    saving: FileSaving;
    announce(text: string): void;
    readonly taskStatus: (text: string, state: TaskStatusState) => void;
    trackStore: Pick<TrackStore, 'activeIds' | 'require' | 'globalSpan' | 'isPassing'>;
    /** The cursor's place and the loop, as fractions of the tracks' time span. */
    cursor(): number;
    loop(): LoopRegion | null;
    titleOf(result: ComparisonTrackState): string;
    /** Every shown row drawn, in view or not, and what it lacks asked for. */
    drawEveryRow(): void;
    /** Whether a row's Figure still waits for an answer or its picture. */
    rowsBusy(): boolean;
    /** The cursor-spectrum requests open now. */
    openRequestIds(): ReadonlySet<string>;
    /** The cursor spectrum's Figure; null where there is none. */
    cursorFigure(): TracksFigureScreen | null;
    /** Asks for the cursor spectrum of every shown track where the cursor is; whether one is still on its way. */
    askCursorSpectra(): boolean;
    /** The cursor spectrum drawn of the answers in hand. */
    drawCursorSpectrum(): void;
}

export interface TrackExports {
    png(): void;
    csv(): void;
    wavLoop(): void;
    report(): void;
}

export function createTrackExports(deps: TrackExportsDeps): TrackExports {
    const { document, window, strings, messaging, saving, taskStatus, trackStore } = deps;
    // (One shown for a look is in no file.)
    const records = () => trackStore.activeIds().filter(trackId => !trackStore.isPassing(trackId)).map(trackId => trackStore.require(trackId));
    const tracksOnly = (pieces: HTMLElement[]): HTMLElement[] => pieces.filter(piece => !piece.closest('.track-row.is-passing'));
    const loopSeconds = (loop: LoopRegion): { start: number; end: number } => {
        const span = trackStore.globalSpan();
        return { start: span.startSec + loop.start * span.spanSec, end: span.startSec + loop.end * span.spanSec };
    };
    function refused(message: string, status: string = message): void {
        messaging.post({ type: 'show-info', message });
        taskStatus(status, 'failed');
    }
    const pngFailed = (): void => refused(strings.announceExportPngFailed || 'PNG export failed: no visible canvases');
    const csvFailed = (): void => refused(strings.announceExportCsvFailed || 'CSV export failed: no spectrum data at cursor', strings.announceExportCsvFailed);

    /** Whether any of the requests an export waits for is still open (one asked again after an error is not waited for). */
    function anyStillOpen(waitFor: ReadonlySet<string>): boolean {
        for (const id of deps.openRequestIds()) if (waitFor.has(id)) return true;
        return false;
    }
    function composePngWhenDetailed(waitFor: ReadonlySet<string>, deadline: number): void {
        const again = (): void => { window.setTimeout(() => composePngWhenDetailed(waitFor, deadline), 100); };
        // (The rows' Figures out of view are drawn for the image: their answers and pictures are waited for too.)
        if ((anyStillOpen(waitFor) || deps.rowsBusy()) && Date.now() < deadline) { again(); return; }
        deps.drawEveryRow();
        // Drawn again for the image (a row out of view lets its Figure go while the others are waited for): a Figure
        // made just now is waited for too, never copied while its picture is on its way.
        if (deps.rowsBusy() && Date.now() < deadline) { again(); return; }
        const wrapper = document.getElementById('tracks-wrapper');
        const pieces = tracksOnly(visibleExportCanvases(wrapper));
        // Still waiting at the deadline (the image is of the rows as far as they got), or a recording that could not
        // be analysed at all (it has no row: its error is said in its place on the page): the image is not whole.
        const late = deps.rowsBusy() || !!wrapper?.querySelector('[id^="track-error-overlay-"]');
        window.setTimeout(() => {
            // Each row's recording and channel, as its headers say them (they are beside the canvas, not in it); and
            // the words of a row that could not be drawn (failed, still waiting at the deadline, too short), as on the page.
            const composed = composeTrackCanvases(document, pieces, piece => {
                if (!piece.closest('.track-row-figure')) return '';
                const file = trackNameText(piece.closest('.track-row')?.querySelector('.track-name'));
                const channel = piece.closest('.track-channel-lane')?.querySelector('.track-channel-lane-label')?.textContent?.trim() ?? '';
                return [file, channel].filter(Boolean).join(' · ');
            }, rowSaysPlaced);
            // (A canvas larger than the browser can hold gives no PNG: "data:,".)
            const url = composed ? composed.toDataURL('image/png') : '';
            if (!url.startsWith('data:image/png')) { pngFailed(); return; }
            // Said as it is once it is saved: with rows that are not drawn, the notice says the image is not whole.
            const whole = !late && !pieces.some(piece => rowSays(piece) !== '');
            saving.save({ name: 'waveform-export.png', dataUrl: url }, whole ? strings.exportPngDone : strings.exportPngPartial);
        }, 0);
    }
    /**
     * Writes the cursor spectrum's CSV once every shown track's answers at the cursor are in and drawn. Like the PNG,
     * lanes out of view (and every lane under a folded panel) are asked first; a cursor moved while waiting asks every
     * track again there, so the file holds one cursor. `shownAt`: the cursor the Figure was last shown at for this file.
     */
    function writeCsvWhenAnswered(deadline: number, shownAt: number | null): void {
        const again = (at: number | null): void => { window.setTimeout(() => writeCsvWhenAnswered(deadline, at), 50); };
        if (shownAt === null || deps.cursor() !== shownAt) {
            if (deps.askCursorSpectra() && Date.now() < deadline) { again(null); return; }
            deps.drawCursorSpectrum();
            shownAt = deps.cursor();
        }
        const at = shownAt;
        const screen = deps.cursorFigure();
        const seen = screen?.inspect();
        if (seen && (seen.waiting || seen.pictureId === null) && Date.now() < deadline) { again(at); return; }
        if (!screen?.shown()) { csvFailed(); return; }
        // Every answer of the lines shown, written by the figure service from the answers the picture is of (第 6 節).
        void screen.exportCsv().then(written => {
            const looked = trackStore.activeIds().filter(id => trackStore.isPassing(id)), table = !looked.length ? written : withoutLines(written, line => looked.some(id => line.replace(/^held:/u, '').replace(/:\d+$/u, '') === id));
            if (table.status !== 'rows' || !table.header.length) { csvFailed(); return; }
            const csv = csvFile(table.header, table.rows);
            // Named by the id of the answers it holds (as the comparison's CSV is): another cursor, recording or
            // setting is another id, so two files of two moments are told apart.
            // With the cursor's time as the page shows it ("0:01.234" as 0-01.234), for a reader of the file's name.
            const span = trackStore.globalSpan();
            const time = formatClockTime(span.startSec + at * span.spanSec).replace(/[^0-9.]+/g, '-');
            saving.save({ name: `spectrum-export_${time}_${table.dataId}.csv`, csv }, strings.exportCsvDone);
        }, csvFailed);
    }
    return {
        png() {
            deps.drawEveryRow();
            if (tracksOnly(visibleExportCanvases(document.getElementById('tracks-wrapper'))).length === 0) { pngFailed(); return; }
            deps.announce(strings.announceExportPngStarted || 'PNG export started');
            taskStatus(strings.exportPngBusy, 'busy');
            composePngWhenDetailed(deps.openRequestIds(), Date.now() + EXPORT_WAIT_MS);
        },
        csv() {
            if (!records().length || !deps.cursorFigure()) { csvFailed(); return; }
            deps.announce(strings.announceExportCsvStarted || 'CSV export started');
            taskStatus(strings.exportCsvBusy, 'busy');
            writeCsvWhenAnswered(Date.now() + EXPORT_WAIT_MS, null);
        },
        wavLoop() {
            const loop = deps.loop();
            if (!loop) { messaging.post({ type: 'show-info', message: strings.exportWavNoLoop }); return; }
            const tracks = records();
            const { start, end } = loopSeconds(loop);
            const fileRegions = wavLoopRegions(tracks.filter(record => !record.runtime.hidden)
                .map(record => ({ filePath: record.result.filePath, offsetSeconds: record.runtime.offsetSeconds, durationSeconds: record.result.durationSeconds })), start, end);
            if (!fileRegions.length) { messaging.post({ type: 'show-info', message: strings.exportWavNoOverlap }); return; }
            messaging.post({ type: 'export-wav-loop', filePaths: fileRegions.map(region => region.filePath), fileRegions, startNorm: loop.start, endNorm: loop.end });
        },
        report() {
            const tracks: ReportTrack[] = records().map(record => ({ result: { ...record.result, fileName: deps.titleOf(record.result) }, offsetSeconds: record.runtime.offsetSeconds }));
            if (!tracks.length) { messaging.post({ type: 'show-info', message: strings.exportReportNoData }); return; }
            const loop = deps.loop(), within = loop && loopSeconds(loop);
            const region: ReportLoopRegion | undefined = within ? { globalStartSec: within.start, globalEndSec: within.end } : undefined;
            messaging.post({
                type: 'export-report-options',
                defaultName: (records()[0].result.fileName || 'analysis').replace(/.[^.]+$/, ''),
                markdownContent: buildMarkdownReport(tracks, region, new Date()),
                notebookContent: buildNotebook(tracks),
            });
        },
    };
}
