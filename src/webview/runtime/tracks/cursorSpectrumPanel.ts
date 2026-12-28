/**
 * The cursor spectrum: the lines of every shown track's channels at the time cursor on one Figure
 * (charts/cursorSpectrum.ts), with what stands beside it: the header's time and analysis window, its harmonic lines
 * and the legend. What the lines are of is asked for and kept by cursorAnswers.ts; no value of a line passes through.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { channelsForResult, formatClockTime } from '../../../shared/utils/format';
import { frequencyText, secondsText, withMinus } from '../../../shared/utils/numberText';
import { cursorLineId, cursorLineOf, cursorSpectrum, harmonicOf, harmonicsAfterClick, type CursorHarmonics, type CursorSpectrumLine, type HarmonicsClick } from '../../charts/cursorSpectrum';
import { markShown, type FigureInspection, type FigurePick } from '../../figure/index';
import type { SettingsRange, TracksFigureDeps, TracksFigurePaint, TracksFigureScreen } from '../../screens/tracksFigure';
import type { TrackId } from '../common/types';
import type { CursorAnswersKeeper } from './cursorAnswers';
import { ShownSpectrumCursor } from './spectrumCommitHold';
import type { TrackRecord, TrackStore } from './trackStore';

export interface CursorSpectrumPanelDeps {
    document: Document;
    strings: UiStrings;
    /** Makes the Figure of the bottom panel's kind in its host. */
    figure(deps: Pick<TracksFigureDeps, 'host' | 'readout' | 'empty' | 'ranged' | 'read' | 'drawn' | 'letGo' | 'picked' | 'banded' | 'guideLabel'>): TracksFigureScreen;
    trackStore: Pick<TrackStore, 'get' | 'require' | 'displayOrder' | 'globalSpan'>;
    answers: Pick<CursorAnswersKeeper, 'cursor' | 'localNorm' | 'ask' | 'heldAt' | 'onTheWay' | 'holding' | 'windowBand' | 'forget'>;
    playing(): boolean;
    /** The panel is not on the page now (the comparison is open): its header names the cursor. */
    hidden(): boolean;
    /** The band every ▶ plays through, drawn on the figure; null: none. */
    listenBand(): { low: number; high: number } | null;
    /** An Alt+drag across the figure picks that band; the answer takes it back. */
    banded(x: readonly [number, number]): () => void;
    /** The figure's box takes the height the layout gives it. */
    fitHeight(): void;
    /** A line's name in the readout, the legend and the CSV. */
    nameOf(record: TrackRecord, channel: number): string;
    colourOf(record: TrackRecord): string;
    settingsRange(): SettingsRange;
    /** The range across was set here, and the frequency read here: for the pair figure, which shares the axis (R8, R7). */
    ranged: NonNullable<TracksFigureDeps['ranged']>;
    read: NonNullable<TracksFigureDeps['read']>;
    /** A picture has been drawn. */
    drawn(): void;
    /** Whether the peaks are marked, as it was kept; `keepPeakMarks` keeps a change. */
    peakMarks: boolean;
    keepPeakMarks(on: boolean): void;
}

export type CursorSpectrumPanel = ReturnType<typeof createCursorSpectrumPanel>;

export function createCursorSpectrumPanel(deps: CursorSpectrumPanelDeps) {
    const { document, strings, trackStore, answers } = deps;
    /** The cursor spectrum's Figure, in the element it was made for (the results pane may be built again). */
    let made: { host: HTMLElement; screen: TracksFigureScreen } | null = null;
    /** The cursor spectrum's harmonic lines: the line clicked, the frequency they start from and the time (s) of the spectrum it was read on; none until a click. */
    let harmonics: (CursorHarmonics & { readonly seconds: number }) | null = null;
    /** Whether the cursor spectrum marks its peaks (the ▼ button on the spectrum's own bar; kept). Off: no harmonic lines either. */
    let peakMarks = deps.peakMarks;
    /** The cursor the picture is of, which its header names. */
    const shownCursor = new ShownSpectrumCursor();
    /** The cursor and the lines of the picture on its way, said beside the figure once it is on show. */
    let toShow: { norm: number; lines: CursorSpectrumLine[] } | null = null;

    /** A cursor spectrum line's recording, by its id in the spec (charts/cursorSpectrum.ts). */
    function lineRecord(line: string) {
        const of = cursorLineOf(line);
        const record = of ? trackStore.get(of.track as TrackId) : undefined;
        return of && record ? { record, channel: of.channel } : null;
    }
    const paint: TracksFigurePaint = {
        name(line) { const of = lineRecord(line); return of ? deps.nameOf(of.record, of.channel) : line; },
        colour(line) { const of = lineRecord(line); return of ? deps.colourOf(of.record) : '#7f7f7f'; },
    };

    /** A place of the time cursor (its part of the tracks' whole span), in seconds. */
    const secondsAt = (norm: number): number => { const span = trackStore.globalSpan(); return span.startSec + norm * span.spanSec; };
    /** The time of the picture on show: while the last one is kept, its own. */
    const shownSeconds = (): number => secondsAt(deps.hidden() ? answers.cursor() : shownCursor.at(answers.cursor()));

    /** Whether the harmonic lines were taken from the spectrum of this time, as the header writes the two: times written alike are never called another time. */
    const takenAt = (of: { readonly seconds: number }, seconds: number): boolean => formatClockTime(of.seconds) === formatClockTime(seconds);

    /** The Figure, in the element the page has for it now; null where there is none. */
    function screen(): TracksFigureScreen | null {
        const host = document.getElementById('spectrum-overlay-plot');
        if (!host) {
            made?.screen.hide();
            made = null;
            return null;
        }
        if (made?.host !== host) {
            made?.screen.hide();
            const empty = document.getElementById('spectrum-overlay-empty');
            const readout = document.getElementById('spectrum-freq-readout');
            made = {
                host,
                screen: deps.figure({
                    host,
                    ...(readout ? { readout } : {}),
                    empty: none => { if (empty) empty.hidden = !none; },
                    ranged: deps.ranged,
                    read: deps.read,
                    drawn: () => { pictureArrived(); deps.drawn(); },
                    letGo: keys => answers.forget(keys),
                    picked: pointClicked,
                    banded: x => deps.banded(x),
                    guideLabel: (_lane, guide) => harmonicGuideLabel(guide),
                }),
            };
        }
        return made.screen;
    }
    /**
     * A click on a point of the figure: its harmonic lines start from the line's peak mark beside it (or from the
     * point), and a click on their first line takes them away (charts/cursorSpectrum.ts), or takes them anew from a peak
     * there when they are of another time than the spectrum shown. A double click resets the
     * zoom, so its first press is taken back.
     */
    function pointClicked(pick: FigurePick): (() => void) | void {
        if (!peakMarks) return;
        const lane = made?.screen.inspect()?.lanes.find(item => item.id === pick.lane);
        if (!lane?.range) return;
        const before = harmonics;
        const marks = lane.guides.flatMap(guide => (guide.line !== undefined && guide.upPx !== undefined && markShown(guide.upPx, lane.frame) ? [{ line: guide.line, at: guide.at }] : []));
        const click: HarmonicsClick = {
            line: pick.line, x: pick.point.x, near: pick.near, lane: lane.lines.map(line => line.id), range: lane.range.x, log: lane.xLog,
            // The marks shown: one zoomed out of the lane's frame is not drawn, so a click is not beside it.
            peaks: marks.filter(mark => mark.line === pick.line).map(mark => mark.at),
            marks,
        };
        let after = harmonicsAfterClick(before, click);
        if (before && !after && !takenAt(before, shownSeconds())) {
            // On their first line, but they are of another time: a peak of the spectrum shown is beside the click
            // (a steady tone has it at the same place), so they are taken from it anew, as the header's hint says.
            const anew = harmonicsAfterClick(null, click);
            if (anew && marks.some(mark => mark.line === anew.line && mark.at === anew.at)) after = anew;
        }
        // A click that changes nothing (the plot's empty part) asks for no picture, and a double click has nothing to take back.
        if (after === before) return;
        harmonics = after && { ...after, seconds: shownSeconds() };
        draw();
        return () => { harmonics = before; draw(); };
    }
    /** What a harmonic line says: its multiple, and the first the frequency they start from (the place the figure service drew it at). */
    function harmonicGuideLabel(guide: { at: number; id?: string }): string | undefined {
        const multiple = harmonicOf(guide);
        return multiple === null ? undefined : multiple === 1 ? frequencyText(guide.at) : `${multiple}×`;
    }
    /** The harmonic lines go (the ✕ beside their header, as a click on their first line). */
    function clearHarmonics(): void {
        if (!harmonics) return;
        // ✕ hides itself with the note: hand keyboard focus to the ▼ Peaks button beside the figure, not the page.
        const hadFocus = document.activeElement?.closest('#spectrum-harmonics') != null;
        harmonics = null;
        draw();
        if (hadFocus) document.querySelector<HTMLElement>('#spectrum-zoom-toolbar [data-action="peak-marks"]')?.focus();
    }
    /**
     * While harmonic lines are drawn, the spectrum's header says what they are (multiples of where the user clicked:
     * the peak beside the click, or the bin read) and offers their ✕: nothing on the plot says so, and in vibration work "1X" reads as the
     * running speed (#990). Hidden when none is drawn: no click yet, marks off, or their line not on show. The lines
     * stay as the cursor goes on; with the picture of another time (`cursor`) the words say which one they were taken from.
     */
    function writeHarmonicsHeader(lines: readonly CursorSpectrumLine[], cursor: number): void {
        const holder = document.getElementById('spectrum-harmonics');
        if (!holder) return;
        const shown = peakMarks && harmonics !== null && lines.some(line => line.id === harmonics?.line);
        holder.hidden = !shown;
        const text = holder.querySelector<HTMLElement>('.spectrum-harmonics-text');
        if (!shown || !text || !harmonics) return;
        const frequency = frequencyText(harmonics.at), time = formatClockTime(harmonics.seconds);
        const elsewhere = !takenAt(harmonics, secondsAt(cursor));
        const fill = (words: string): string => words.replace('{frequency}', () => frequency).replace('{time}', () => time);
        text.textContent = fill(elsewhere ? strings.harmonicsShownFrom : strings.harmonicsShown);
        if (elsewhere) text.setAttribute('data-hint', fill(strings.hintHarmonicsFrom)); else text.removeAttribute('data-hint');
    }
    /** The cursor spectrum's peak marks on or off: off, its harmonic lines go too and a click starts none; the setting is kept. */
    function togglePeakMarks(): void {
        peakMarks = !peakMarks;
        deps.keepPeakMarks(peakMarks);
        if (!peakMarks) harmonics = null;
        for (const button of Array.from(document.querySelectorAll<HTMLElement>('[data-action="peak-marks"]'))) {
            button.classList.toggle('is-active', peakMarks);
            button.setAttribute('aria-pressed', String(peakMarks));
        }
        draw();
    }
    /**
     * The panel's legend: each line's colour and name, so overlaid lines are named without a hover. (The level's name
     * is on each lane's axis.) Rebuilt only when what it says changes: the figure is shown again on every cursor move.
     */
    function writeLegend(lines: readonly CursorSpectrumLine[]): void {
        const el = document.getElementById('spectrum-axis-legend');
        if (!el) return;
        const named = lines.map(line => ({ colour: paint.colour(line.id), label: paint.name(line.id) }));
        const key = JSON.stringify(named);
        if (el.getAttribute('data-legend-key') === key) return;
        el.setAttribute('data-legend-key', key);
        el.replaceChildren();
        el.hidden = named.length === 0;
        const text = (className: string, value: string): HTMLElement => { const made = document.createElement('span'); made.className = className; made.textContent = value; return made; };
        const item = document.createElement('span');
        item.className = 'spectrum-axis-legend-item';
        for (const line of named) {
            const swatch = document.createElement('span');
            swatch.className = 'spectrum-axis-legend-swatch';
            swatch.style.background = line.colour;
            item.appendChild(swatch);
            // A long file name is cut, not the channel after it: two channels of one recording stay apart.
            const cut = line.label.indexOf(' / ');
            const label = text('spectrum-axis-legend-label', cut < 0 ? line.label : '');
            if (cut >= 0) {
                label.appendChild(text('spectrum-axis-legend-file', line.label.slice(0, cut)));
                label.appendChild(text('spectrum-axis-legend-channel', line.label.slice(cut)));
            }
            item.appendChild(label);
        }
        el.appendChild(item);
    }

    /**
     * Shows the cursor spectrum: the lines of every shown track's channels at the cursor, in the rows' order
     * (charts/cursorSpectrum.ts), handed to the Figure. A track the cursor is outside of has no line.
     *
     * While a shown track's answers are on their way the last picture stays (the real lines of a moment before), so
     * the lines of a picture are always of one time, the header's. Stopped, that is until every track's arrive or the
     * hold runs out (SpectrumCommitHold); playing, until every track's of the time asked at arrive
     * (cursorAnswers.ts).
     */
    function draw() {
        const figure = screen();
        if (!figure) {
            return;
        }
        deps.fitHeight();
        const playing = deps.playing(), cursor = answers.cursor();
        const lines: CursorSpectrumLine[] = [];
        let pending = false;
        trackStore.displayOrder.forEach(function (trackId) {
            const record = trackStore.require(trackId);
            const localNorm = answers.localNorm(record, cursor);
            if (record.runtime.hidden || record.result.error || localNorm === null || localNorm >= 1) {
                return;
            }
            answers.ask(record, cursor);
            const held = answers.heldAt(record, cursor);
            if (!held) {
                pending = pending || answers.onTheWay(record, cursor);
                return;
            }
            const channels = channelsForResult(record.result);
            held.channels.forEach(function (channel) {
                if (channel.key === undefined) return;
                // The answer names the whole recording's level extent of what the line is (the whole-file STFT's, or
                // the band levels' across the recording): the level axis is of it, so it stays still as the cursor
                // moves in every mode (#1060, #1062).
                lines.push({ id: cursorLineId(trackId, channel.channelIndex), key: channel.key, level: channel.level,
                    calibrated: channels[channel.channelIndex]?.measurement?.calibrationStatus === 'calibrated',
                    ...(channel.extent !== undefined ? { extent: channel.extent } : {}) });
            });
        });
        if (pending && figure.shown() && (playing || answers.holding())) {
            // The last picture stays: its header keeps that picture's time (ShownSpectrumCursor).
            shownCursor.keep();
            return;
        }
        // With the picture asked for: the header says what its harmonic lines are (a kept picture keeps its own).
        writeHarmonicsHeader(lines, cursor);
        figure.show(cursorSpectrum(lines, harmonics, peakMarks, deps.listenBand()), paint, deps.settingsRange());
        if (figure.inspect()?.mapped) {
            // The picture of these lines is on its way and the one before stays on show: the header's time and the
            // legend stay that picture's until this one arrives (pictureArrived).
            shownCursor.keep();
            toShow = { norm: cursor, lines };
            return;
        }
        toShow = null;
        shownCursor.drawn(cursor);
        writeLegend(lines);
    }
    function pictureArrived() {
        if (!toShow) return;
        const next = toShow;
        toShow = null;
        shownCursor.drawn(next.norm);
        // The cursor went on meanwhile: this picture is a kept one already.
        if (next.norm !== answers.cursor()) shownCursor.keep();
        writeLegend(next.lines);
        writeCursorTime();
    }
    function writeCursorTime() {
        const el = document.getElementById('spectrum-cursor-time');
        if (el) {
            // While the last picture is kept, its time: the lines, readouts and window caption are of that picture.
            el.textContent = '@ ' + formatClockTime(shownSeconds()) + analysisWindowCaption();
        }
    }
    function analysisWindowCaption() {
        const gs = trackStore.globalSpan();
        const captions = new Set<string>();
        // (Asked with no track left too: a hold that waits for nothing any more is let go, and its timer with it.)
        answers.holding();
        for (const trackId of trackStore.displayOrder) {
            const band = answers.windowBand(trackStore.require(trackId).protocolIndex, 0);
            if (band) {
                const ms = (band.endNorm - band.startNorm) * gs.spanSec * 1000;
                // Written by the plots' own number text (a true minus): "−0.012–0.010 s (21.33 ms)".
                captions.add(strings.spectrumAnalysisWindow + (band.window ? ' ' + band.window : '') + ' '
                    + withMinus((gs.startSec + band.startNorm * gs.spanSec).toFixed(3)) + '–' + secondsText(gs.startSec + band.endNorm * gs.spanSec, 3)
                    + ' (' + withMinus(ms.toFixed(ms < 10 ? 2 : 1)) + ' ms)');
            }
        }
        if (captions.size === 0) {
            return '';
        }
        return '  ' + (captions.size === 1 ? captions.values().next().value : strings.spectrumAnalysisWindowPerTrack);
    }
    /** The part of each axis of the cursor spectrum on screen, as the host and the tests are told it. */
    function zoomParts(): { specFreqStart: number; specFreqEnd: number; specDbMin: number | null; specDbMax: number | null } {
        const lane = made?.screen.inspect()?.lanes[0];
        const x = lane?.part?.x, y = lane?.part?.y;
        const up = lane?.range && y && (y.start > 0 || y.end < 1) ? lane.range.y : null;
        return { specFreqStart: x?.start ?? 0, specFreqEnd: x?.end ?? 1, specDbMin: up ? up[0] : null, specDbMax: up ? up[1] : null };
    }

    return {
        screen, draw, writeCursorTime, zoomParts, togglePeakMarks, clearHarmonics,
        /** The picture on show, as the tests and the snapshot read it; null before there is one. */
        inspect: (): FigureInspection | null => made?.screen.inspect() ?? null,
        peaksMarked: () => peakMarks,
        /**
         * The harmonic lines from the track's peak beside `nearHz` (a sample's opening): 'waiting' while the picture on
         * show is not of `cursor`, 'none' where no peak stands beside it.
         */
        harmonicsNear(trackId: string, nearHz: number, cursor: number): 'waiting' | 'none' | 'drawn' {
            const lineId = cursorLineId(trackId, 0);
            // The picture at the cursor set, not one before it (a kept one, or one still on its way).
            if (toShow || !shownCursor.isDrawnAt(cursor)) return 'waiting';
            const lane = made?.screen.inspect()?.lanes.find(item => item.lines.some(line => line.id === lineId));
            if (!lane) return 'waiting';
            if (!peakMarks) return 'none';
            const marks = lane.guides.filter(guide => guide.line === lineId && guide.upPx !== undefined && markShown(guide.upPx, lane.frame));
            const nearest = marks.reduce<typeof marks[number] | undefined>((best, mark) => (!best || Math.abs(mark.at - nearHz) < Math.abs(best.at - nearHz) ? mark : best), undefined);
            // Only a peak beside the frequency the recording was made with: another peak would draw the wrong story.
            if (!nearest || Math.abs(nearest.at - nearHz) > 0.1 * nearHz) return 'none';
            harmonics = { line: lineId, at: nearest.at, seconds: secondsAt(cursor) };
            draw();
            return 'drawn';
        },
    };
}
