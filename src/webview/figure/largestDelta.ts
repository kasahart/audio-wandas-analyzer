/**
 * Where a Figure's Δ lane is largest in the confirmed range (第 5 節 オ), in words: the figure service chose the point, its
 * band and the two values it is the difference of (figures/headline.py); they are only written here, as a read of that
 * point writes them. Which words, and when they are shown, is the screen's (screens/deltaHeadline.ts).
 */
import { amountText, frequencyText, levelText, secondsText, signedText, spacingDecimals } from '../../shared/utils/numberText';
import type { Picture, PictureLane } from './picturePoints';

/** Where a Δ of levels is largest, in words: the frequency, the amount without its sign, and whether the compared line is the one above. */
export interface HeadlinePeak { at: string; amount: string; above: boolean; /** The Δ itself (dB), signed. */ value: number; /** Every recording the Δ is taken of is calibrated (R4). */ calibrated: boolean }

/** Where a Δ is largest, the range across the person chose for it to be looked for in (null: none, all of it), and whether the picture's axis reaches it (a log frequency axis is drawn from 20 Hz, R18). */
export interface HeadlinePoint { x: number; within: [number, number] | null; drawn: boolean }

export interface LargestDelta {
    /** The point as a readout writes it, or why there is none (empty while waiting, or without a Δ lane). */
    headline: string;
    /** The frequency band the point stands in (Hz, low then high), as the picture says it; null while there is no point, and for a Δ not over frequency. */
    headlineBand: [number, number] | null;
    /** That band in words (empty: none). */
    headlineBandText: string;
    /** The point of a Δ of levels over frequency, in words; null where it is none. */
    headlinePeak: HeadlinePeak | null;
    /** The point of any Δ as the figure service gave it. */
    headlinePoint: HeadlinePoint | null;
}

export interface LargestDeltaWords {
    /** The words of the point, with the two values or without, and of a Δ that has none. */
    words(): { stageMaxDelta: string; stageMaxDeltaOnly: string; stageNoDelta: string; plotLargestIn: string };
    /** Whether a line's answers are still the ones drawn: of a stale one (either side) nothing is said, as no point of it is read. */
    readable(line: string): boolean;
    /** Why a declared Δ is not drawn; empty while it may still come. */
    none(picture: Picture): string;
    inDb(lane: PictureLane): boolean;
    acrossText(lane: PictureLane, x: number, step: number | undefined): string;
    /** A value of the Δ, and the unit a level of its two lines is written in. */
    valueText(lane: PictureLane, value: number): string;
    levelUnit(lane: PictureLane): string;
    /** The range across the person chose (a zoom, or typed); an end not chosen is null. */
    chosen(): ReadonlyArray<number | null>;
    /** Whether every recording a line is taken of is calibrated. */
    calibrated(line: string): boolean;
}

export function largestDelta(picture: Picture | null, on: LargestDeltaWords): LargestDelta {
    const said = (headline: string): LargestDelta => ({ headline, headlineBand: null, headlineBandText: '', headlinePeak: null, headlinePoint: null });
    if (!picture) return said('');
    const lane = picture.lanes.find(item => item.axis.quantity === 'delta');
    // No Δ drawn: nothing to say while its base is on its way (計算ア); where the service left a recording out of the Δ for
    // good (another unit or reference, another axis or sample rate), why there is none.
    if (!lane?.lines.length) return said(on.none(picture));
    if (!lane.lines.every(line => on.readable(line.id))) return said('');
    const words = on.words(), peak = picture.headlines.find(item => item.lane === lane.id);
    if (!peak) return said(words.stageNoDelta);
    const signal = lane.kind === 'band', db = !signal && on.inDb(lane), { sides, band, x, value } = peak;
    // A time signal's: its sample's time (to its sample period) and its values in the signal's unit.
    const at = signal ? secondsText(x, spacingDecimals(peak.xStep, 2, 6)) : on.acrossText(lane, x, peak.xStep);
    const delta = signal ? signedText(value, false, lane.axis.unit) : on.valueText(lane, value);
    const side = (of: number): string => (db ? levelText(of, on.levelUnit(lane)) : amountText(of, signal ? lane.axis.unit : lane.axis.of === 'phase' ? '°' : lane.axis.valueUnit));
    const parts: Record<string, string> = { at, delta, ...(sides ? { base: side(sides.base), compared: side(sides.compared) } : {}) };
    const within = chosenRange(lane, on.chosen());
    const end = (place: number): string => (signal || lane.axis.x === 'time' ? secondsText(place, 2) : lane.axis.x === 'frequency' || lane.axis.x === 'band' ? frequencyText(place) : on.acrossText(lane, place, peak.xStep));
    const where = within ? words.plotLargestIn.replace('{span}', `${end(within[0])}–${end(within[1])}`) : '';
    return {
        headline: (sides ? words.stageMaxDelta : words.stageMaxDeltaOnly).replace(/\{(\w+)\}/gu, (whole, key: string) => parts[key] ?? whole) + where,
        headlineBand: band ? [band.low, band.high] : null,
        headlineBandText: band ? `${frequencyText(band.low)}–${frequencyText(band.high)}` : '',
        headlinePeak: lane.kind === 'lines' && lane.axis.x === 'frequency' && db && lane.range ? { at, amount: delta.replace(/^[+−]/u, ''), value, above: value > 0, calibrated: on.calibrated(peak.line) } : null,
        headlinePoint: { x, within, drawn: !lane.range || (x >= lane.range.x[0] && x <= lane.range.x[1]) },
    };
}

/** The range the point was looked for in, where the person chose one: an end not chosen is the axis's own, and a frequency's lower one 0 Hz on either scale (figures/service.py). */
function chosenRange(lane: PictureLane, [low = null, high = null]: ReadonlyArray<number | null>): [number, number] | null {
    if (!lane.range || (low === null && high === null)) return null;
    return [low ?? (lane.axis.x === 'frequency' ? 0 : lane.range.x[0]), high ?? lane.range.x[1]];
}
