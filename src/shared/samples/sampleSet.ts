/**
 * Synthetic recordings to try the app with when no audio is at hand. They come in
 * sets by what one wants to do, so a first look opens only what that needs:
 *
 * - `inspect`: twelve fans off the line, three seconds each. Eight are normal; four have a fault of their own kind (a
 *   bearing whine, a loose part that ticks, a blade that rubs, an imbalance). `scores.csv` gives each fan an
 *   anomaly score, as an inspection system would. The set to begin with: it opens on the twelve pictures and leads
 *   from finding one that differs to exporting the comparison (SampleTour).
 * - `start`: a normal fan and one with a bearing whine. Two tracks: play, waveform, spectrogram, and a line that
 *   only one of them has.
 * - `designs`: noise of three designs, three takes each, named by the design. B and C each differ from A in one range of
 *   frequencies by more than the takes of one design do, and nowhere else: conditions of several recordings, compared.
 * - `run-up`: a gearbox speeding up. Its gear-mesh orders climb across the spectrogram and ring up a fixed
 *   resonance on the way; the cursor spectrum's peaks and harmonics show the orders.
 * - `shaker`: white noise into a structure (`input.wav`) and what a sensor on it picked up (`response.wav`): make
 *   the input the reference track to read the structure's two resonances off the transfer function and coherence.
 * - `monitor` (VS Code only): a calibrator and four months of one fan recorded every weekday morning, for Calibrate
 *   all and the trend view.
 *
 * Every visitor gets the same files: the noise is seeded. They are built where they are used (no audio is shipped)
 * as 16-bit mono WAV, and depend on nothing but this module.
 */
export const SAMPLE_RATE_HZ = 16000;

/** A file of a sample set: its path below the set's folder ("fan-01.wav") and its bytes. */
export interface SampleFile {
    path: string;
    bytes: Uint8Array;
}

/** A small deterministic generator (uniform in -1..1), so every visitor gets the same recordings. */
function noise(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
    };
}

/** A one-pole low-pass of `input`: its corner (Hz) where the level has fallen 3 dB. */
function lowPass(input: Float64Array, cornerHz: number): Float64Array {
    const a = 1 - Math.exp(-2 * Math.PI * cornerHz / SAMPLE_RATE_HZ);
    const out = new Float64Array(input.length);
    let y = 0;
    input.forEach((x, n) => { y += a * (x - y); out[n] = y; });
    return out;
}

/** A resonance (RBJ band-pass biquad, 0 dB at its centre) of `input`. */
function resonance(input: Float64Array, centreHz: number, q: number): Float64Array {
    const w = 2 * Math.PI * centreHz / SAMPLE_RATE_HZ;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const [b0, b2, a1, a2] = [alpha / a0, -alpha / a0, -2 * Math.cos(w) / a0, (1 - alpha) / a0];
    const out = new Float64Array(input.length);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    input.forEach((x, n) => {
        const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
        out[n] = y;
        [x2, x1, y2, y1] = [x1, x, y1, y];
    });
    return out;
}

function whiteNoise(length: number, seed: number): Float64Array {
    const random = noise(seed);
    return Float64Array.from({ length }, () => random());
}

const add = (a: Float64Array, b: Float64Array): Float64Array => a.map((value, n) => value + b[n]);

/** A fan's own sound: blade-pass tones (seven blades) over airflow noise that swells once per turn. */
interface Fan {
    /** Turns per second. */
    turnHz: number;
    /** Overall level (linear). */
    gain: number;
    seed: number;
}

const BLADES = 7;
const FAN_SECONDS = 3;

function fanSound({ turnHz, gain, seed }: Fan): Float64Array {
    const length = SAMPLE_RATE_HZ * FAN_SECONDS;
    // Airflow rumbles low and falls off fast: a fault above 2 kHz stands out of it, as on a real fan.
    const air = add(lowPass(lowPass(whiteNoise(length, seed), 250), 250).map(value => 0.7 * value), lowPass(whiteNoise(length, seed + 1), 3000).map(value => 0.012 * value));
    return air.map((value, n) => {
        const t = n / SAMPLE_RATE_HZ;
        let tone = 0;
        for (let k = 1; k <= 8; k++) tone += Math.sin(2 * Math.PI * k * BLADES * turnHz * t + 0.7 * k) / k ** 1.3;
        const swell = 1 + 0.15 * Math.sin(2 * Math.PI * turnHz * t);
        return gain * (0.05 * tone + value * swell);
    });
}

/** A worn bearing: a 2.8 kHz whine whose pitch wobbles once per turn. */
function whine(fan: Fan): Float64Array {
    return fanSound(fan).map((value, n) => {
        const t = n / SAMPLE_RATE_HZ;
        return value + 0.015 * Math.sin(2 * Math.PI * 2800 * t + 0.6 * Math.sin(2 * Math.PI * fan.turnHz * t));
    });
}

/** A loose part: a 3.5 kHz tick every quarter second. */
function ticks(fan: Fan): Float64Array {
    const every = SAMPLE_RATE_HZ / 4;
    return fanSound(fan).map((value, n) => {
        const since = (n % every) / SAMPLE_RATE_HZ;
        return value + 0.25 * Math.exp(-since / 0.003) * Math.sin(2 * Math.PI * 3500 * since);
    });
}

/** A blade that rubs: a 2–4 kHz hiss in a short burst once per turn. */
function rub(fan: Fan): Float64Array {
    const hiss = resonance(whiteNoise(SAMPLE_RATE_HZ * FAN_SECONDS, fan.seed + 7), 3000, 1.5);
    return fanSound(fan).map((value, n) => {
        const phase = (n / SAMPLE_RATE_HZ * fan.turnHz) % 1;
        return value + 0.15 * hiss[n] * Math.exp(-((phase - 0.5) ** 2) / 0.01);
    });
}

/** An imbalance: a strong component at the turning rate and twice it (low: plain on a log frequency axis). */
function imbalance(fan: Fan): Float64Array {
    return fanSound(fan).map((value, n) => {
        const t = n / SAMPLE_RATE_HZ;
        return value + 0.08 * Math.sin(2 * Math.PI * fan.turnHz * t) + 0.025 * Math.sin(4 * Math.PI * fan.turnHz * t + 1);
    });
}

/** The twelve fans: each its own speed, level and noise, and a fault on four of them; and the score each was given. */
const FANS: Array<{ fault?: (fan: Fan) => Float64Array; score: number; line: string; built: string }> = [
    { score: 0.12, line: 'A', built: '2026-11-02' },
    { score: 0.18, line: 'A', built: '2026-11-02' },
    { score: 0.09, line: 'B', built: '2026-11-02' },
    { fault: whine, score: 0.81, line: 'B', built: '2026-11-03' },
    { score: 0.21, line: 'A', built: '2026-11-03' },
    { score: 0.15, line: 'B', built: '2026-11-03' },
    { fault: imbalance, score: 0.58, line: 'A', built: '2026-11-04' },
    { score: 0.24, line: 'B', built: '2026-11-04' },
    { fault: ticks, score: 0.93, line: 'A', built: '2026-11-04' },
    { score: 0.11, line: 'B', built: '2026-11-05' },
    { fault: rub, score: 0.66, line: 'B', built: '2026-11-05' },
    { score: 0.31, line: 'A', built: '2026-11-05' },
];

/** Fan `index` of the line (0–11), recorded as a sound or a faulty fan as FANS says. */
function fanRecording(index: number): Uint8Array {
    // Spread like a real batch: speeds within ±1.5 %, levels within ±1 dB.
    const fan = { turnHz: 24 * (1 + 0.015 * Math.sin(index * 2.3)), gain: 10 ** (Math.sin(index * 1.7) / 20), seed: 101 + 10 * index };
    return wavBytes((FANS[index].fault ?? fanSound)(fan));
}

const fanName = (index: number): string => `fan-${String(index + 1).padStart(2, '0')}.wav`;

/** The twelve fans and `scores.csv`, with a row for every fan. */
function fanFiles(): SampleFile[] {
    const files = FANS.map((_, index) => ({ path: fanName(index), bytes: fanRecording(index) }));
    const csv = ['filename,score,line,built', ...FANS.map(({ score, line, built }, index) => `${fanName(index)},${score},${line},${built}`)].join('\n') + '\n';
    return [...files, { path: 'scores.csv', bytes: new TextEncoder().encode(csv) }];
}

/** A level raised or lowered by `gainDb` around `centreHz` (RBJ peaking biquad), the rest of `input` as it was. */
function peaking(input: Float64Array, centreHz: number, q: number, gainDb: number): Float64Array {
    const w = 2 * Math.PI * centreHz / SAMPLE_RATE_HZ, gain = 10 ** (gainDb / 40), alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha / gain, middle = -2 * Math.cos(w) / a0;
    const [b0, b2, a2] = [(1 + alpha * gain) / a0, (1 - alpha * gain) / a0, (1 - alpha / gain) / a0];
    const out = new Float64Array(input.length);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    input.forEach((x, n) => {
        const y = b0 * x + middle * x1 + b2 * x2 - middle * y1 - a2 * y2;
        out[n] = y;
        [x2, x1, y2, y1] = [x1, x, y1, y];
    });
    return out;
}

/** What each design was made with: the range in which its level differs from design A's (none: A itself). */
export const DESIGNS: Readonly<Record<'A' | 'B' | 'C', { centreHz: number; gainDb: number } | null>> = {
    A: null, B: { centreHz: 500, gainDb: -6 }, C: { centreHz: 2000, gainDb: 6 },
};
/** The level of the three takes of a design (dB): the same three for each, so the designs' means differ by the above alone. */
export const TAKE_LEVELS_DB = [-0.8, 0, 0.8] as const;
const DESIGN_SECONDS = 6;
/** The part of a design's file names before the first "_", which the table groups them by. */
const designName = (design: string): string => `design-${design}`;

/** Three takes of each design: every take a noise of its own. */
function designFiles(): SampleFile[] {
    return Object.entries(DESIGNS).flatMap(([design, made], at) => TAKE_LEVELS_DB.map((_, take) => {
        // (Which take is the highest is another one in each design.)
        const level = 10 ** (TAKE_LEVELS_DB[(take + at) % TAKE_LEVELS_DB.length] / 20);
        const sound = lowPass(whiteNoise(SAMPLE_RATE_HZ * DESIGN_SECONDS, 301 + 10 * at + take), 700).map(value => 0.6 * level * value);
        return { path: `${designName(design)}_${take + 1}.wav`, bytes: wavBytes(made ? peaking(sound, made.centreHz, 1.4, made.gainDb) : sound) };
    }));
}

/** A gearbox (23 teeth) speeding up from 6 to 40 turns a second; its mesh orders pass a resonance at 1.25 kHz. */
const RUN_UP_SECONDS = 8;
/** The gearbox's speed at `t` s into the run-up (turns per second): from 6 to 40, faster and faster. */
const runUpTurnHz = (t: number): number => 6 + 34 * (t / RUN_UP_SECONDS) ** 1.4;
/** Teeth on the gear: its mesh frequency, the first order, is this many times its speed. */
const RUN_UP_TEETH = 23;
/** Where the run-up set opens its cursor (s): the mesh orders are clear of each other and of the resonance there. */
const RUN_UP_LOOK_SECONDS = 4.6;

function runUp(): SampleFile {
    const seconds = RUN_UP_SECONDS;
    const length = SAMPLE_RATE_HZ * seconds;
    const out = new Float64Array(length);
    const ring = resonance(whiteNoise(length, 7), 1250, 12);
    // The resonance's gain at a frequency (1 at its centre), so a mesh order rings louder as it passes through.
    const lift = (hz: number): number => 1 + 4 / (1 + ((hz - 1250) / 60) ** 2);
    let phase = 0;
    for (let n = 0; n < length; n++) {
        const t = n / SAMPLE_RATE_HZ;
        const turnHz = runUpTurnHz(t);
        phase += 2 * Math.PI * RUN_UP_TEETH * turnHz / SAMPLE_RATE_HZ;
        let mesh = 0;
        for (let k = 1; k <= 5; k++) mesh += lift(RUN_UP_TEETH * turnHz * k) * Math.sin(k * phase) / k;
        const rising = 0.3 + 0.7 * t / seconds;
        out[n] = rising * (0.08 * mesh + 0.04 * Math.sin(phase / RUN_UP_TEETH)) + 0.25 * ring[n] * rising;
    }
    const air = lowPass(whiteNoise(length, 8), 2000);
    return { path: 'run-up.wav', bytes: wavBytes(add(out, air.map(value => 0.01 * value))) };
}

/** White noise into a structure with resonances at 800 Hz and 2.6 kHz; the sensor adds its own noise. */
function shaker(): SampleFile[] {
    const length = SAMPLE_RATE_HZ * 4;
    const input = whiteNoise(length, 21).map(value => 0.3 * value);
    const structure = add(resonance(input, 800, 10).map(value => 2 * value), resonance(input, 2600, 15).map(value => value));
    const sensor = whiteNoise(length, 22).map(value => 0.015 * value);
    const response = add(structure, add(input.map(value => 0.02 * value), sensor));
    return [
        { path: 'input.wav', bytes: wavBytes(input) },
        { path: 'response.wav', bytes: wavBytes(response) },
    ];
}

/** 16-bit mono PCM WAV of `samples` (full scale ±1, clipped beyond). */
export function wavBytes(samples: Float64Array, sampleRate = SAMPLE_RATE_HZ): Uint8Array {
    const bytes = new Uint8Array(44 + samples.length * 2);
    const view = new DataView(bytes.buffer);
    const ascii = (offset: number, text: string): void => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    ascii(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); ascii(8, 'WAVE');
    ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    ascii(36, 'data'); view.setUint32(40, samples.length * 2, true);
    samples.forEach((value, n) => view.setInt16(44 + n * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true));
    return bytes;
}

/** A sound calibrator's 1 kHz tone at 94 dB SPL (1 Pa), recorded at 0.1 of full scale: a factor of 10 Pa calibrates it. */
function calibrator(): SampleFile {
    const tone = Float64Array.from({ length: SAMPLE_RATE_HZ * 4 }, (_, n) => Math.SQRT2 * 0.1 * Math.sin(2 * Math.PI * 1000 * n / SAMPLE_RATE_HZ));
    return { path: 'calibrator-1kHz-94dB.wav', bytes: wavBytes(tone) };
}

const DAY_MS = 24 * 3600 * 1000;
/** The days the monitor records: weekdays from 3 Aug to 27 Nov 2026, but the summer shutdown (10–14 Aug) and a holiday (12 Oct). */
export const MONITOR_FIRST_DAY = Date.UTC(2026, 7, 3);
const MONITOR_LAST_DAY = Date.UTC(2026, 10, 27);
const MONITOR_OFF = [[Date.UTC(2026, 7, 10), Date.UTC(2026, 7, 14)], [Date.UTC(2026, 9, 12), Date.UTC(2026, 9, 12)]];
/** The bearing wears from 14 Sep and is replaced on 26 Oct. */
const WEAR_FROM = Date.UTC(2026, 8, 14), BEARING_REPLACED = Date.UTC(2026, 9, 26);

/** How worn the bearing is on a day: 0 new, growing faster and faster to 1 on the last day before it is replaced. */
export function monitorWear(day: number): number {
    if (day < WEAR_FROM || day >= BEARING_REPLACED) return 0;
    return ((day - WEAR_FROM) / (BEARING_REPLACED - DAY_MS * 3 - WEAR_FROM)) ** 2;
}

/**
 * The same fan recorded for two seconds every working morning at 09:00 (`monitor/fan-A_20260803_0900.wav`): its
 * level wanders by a few tenths of a dB from day to day; as its bearing wears a whine at 2.8 kHz and a hiss above
 * 2 kHz grow, until the bearing is replaced and the fan sounds as it did. The trend view draws its levels over the
 * dates, with the gaps of the weekends and the shutdown, and the band heatmap shows where the wear is.
 */
function monitor(): SampleFile[] {
    const files: SampleFile[] = [];
    const length = SAMPLE_RATE_HZ * 2;
    for (let day = MONITOR_FIRST_DAY, index = 0; day <= MONITOR_LAST_DAY; day += DAY_MS) {
        const weekday = new Date(day).getUTCDay();
        if (weekday === 0 || weekday === 6 || MONITOR_OFF.some(([from, to]) => day >= from && day <= to)) continue;
        index++;
        const wear = monitorWear(day);
        const fan = { turnHz: 24, gain: 10 ** (0.4 * Math.sin(index * 2.9) / 20), seed: 1000 + index };
        const hiss = resonance(whiteNoise(length, 5000 + index), 3200, 1.2);
        const sound = fanSound(fan).subarray(0, length).map((value, n) => {
            const t = n / SAMPLE_RATE_HZ;
            return value + wear * (0.03 * Math.sin(2 * Math.PI * 2800 * t + 0.6 * Math.sin(2 * Math.PI * fan.turnHz * t)) + 0.08 * hiss[n]);
        });
        const date = new Date(day).toISOString().slice(0, 10).replaceAll('-', '');
        files.push({ path: `fan-A_${date}_0900.wav`, bytes: wavBytes(sound) });
    }
    return files;
}

/** The sets, in the order they are offered. */
export const SAMPLE_SET_IDS = ['inspect', 'start', 'designs', 'run-up', 'shaker', 'monitor'] as const;
export type SampleSetId = typeof SAMPLE_SET_IDS[number];
/** The set marked as the one to start with, the first offered. */
export const START_SET: SampleSetId = 'inspect';

/**
 * What a set shows the moment the user opens it from the samples' choice, besides its first tracks: what its
 * recordings were made to show, set with the controls a user would press. It is applied once, then and only then:
 * never when a folder is opened again, reloaded or restored, so it never overwrites what the user changed.
 * (Its frequencies are where the recordings were made; the peaks themselves come from the backend.)
 */
export interface SampleOpening {
    /** Opens the cursor spectrum under the tracks. */
    spectrum?: true;
    /** Puts the cursor here (s from the recordings' start). */
    cursorSeconds?: number;
    /** Harmonic lines from the peak the backend marked nearest this frequency (Hz) on this recording's first channel. */
    harmonics?: { file: string; nearHz: number };
    /** Makes this recording's first channel the reference (◎) of the transfer function and coherence. */
    reference?: string;
    /** Sorts the table by the value it shows (the set's CSV's first column of numbers), highest first. */
    sortByValue?: 'descending';
    /** Opens the comparison on the chain's step of this operation, with `base` in slot 0 (base) and `compared` in slot 1. */
    compare?: { base: string; compared: string; operation: string };
    /** Groups the recordings by the beginning of their names and opens the comparison on that step, with the group `base` as the base and the groups `compared` compared. */
    groups?: { base: string; compared: readonly string[]; operation: string };
}

/**
 * A set that opens on its pictures in Tiles with nothing compared yet, and leads through finding what differs
 * (runtime/common/sampleTour.ts): the base, the recordings a sound was added to, and the finished comparison "Show the
 * answer" goes to.
 */
export interface SampleTour {
    base: string;
    added: readonly string[];
    /** The one of them whose sound is low: a linear frequency axis has hardly room for it (#1586). */
    low?: string;
    answer: { tracks: readonly string[]; opening: SampleOpening };
}

/** What a set holds and how it opens. */
export interface SampleSet {
    id: SampleSetId;
    /** Whether the browser version offers it: the monitor's set is VS Code's (four months of files, for the folder it writes them to). */
    browser: boolean;
    /** The recordings that start as tracks when the set opens. */
    firstTracks: readonly string[];
    /** What it shows as it opens; none: just its first tracks. */
    opening?: SampleOpening;
    /** It opens on its pictures instead, and leads from there. */
    tour?: SampleTour;
    /** Its files, built when asked (in the order a folder lists them). */
    files(): SampleFile[];
}

export const SAMPLE_SETS: readonly SampleSet[] = [
    // It opens on the twelve pictures, by name, with a fan nothing was added to as the base. The answer is sorted by
    // score: the fan with the highest (fan-09, ticks) heads the table, its averaged spectrum over fan-01's. There is
    // no group without an added sound (both lines have one), so the base is a fan itself, not a group's median.
    {
        id: 'inspect', browser: true, firstTracks: [fanName(0)],
        tour: {
            base: fanName(0), added: FANS.flatMap((fan, index) => (fan.fault ? [fanName(index)] : [])), low: fanName(6),
            answer: { tracks: [fanName(0), fanName(3), fanName(8)], opening: { sortByValue: 'descending', compare: { base: fanName(0), compared: fanName(8), operation: 'wandas.audio.welch' } } },
        },
        files: fanFiles,
    },
    // The cursor spectrum shows the whine's line on one fan only (it is there for the whole recording).
    { id: 'start', browser: true, firstTracks: ['fan-plain.wav', 'fan-whine.wav'], opening: { spectrum: true, cursorSeconds: FAN_SECONDS / 2 }, files: () => [{ path: 'fan-plain.wav', bytes: fanRecording(0) }, { path: 'fan-whine.wav', bytes: fanRecording(3) }] },
    // The three designs as groups, B and C against A: the mean of each one's takes and the 95 % interval of the difference.
    // (A take of the base is the only track: one of another design would be drawn as a line of its own.)
    {
        id: 'designs', browser: true, firstTracks: [`${designName('A')}_1.wav`],
        opening: { groups: { base: designName('A'), compared: [designName('B'), designName('C')], operation: 'wandas.audio.welch' } },
        files: designFiles,
    },
    // The harmonic lines from the first mesh order fall on the orders above it: one gear makes them all.
    {
        id: 'run-up', browser: true, firstTracks: ['run-up.wav'],
        opening: { spectrum: true, cursorSeconds: RUN_UP_LOOK_SECONDS, harmonics: { file: 'run-up.wav', nearHz: RUN_UP_TEETH * runUpTurnHz(RUN_UP_LOOK_SECONDS) } },
        files: () => [runUp()],
    },
    // With the input as reference, the transfer function and coherence show the structure's two resonances.
    { id: 'shaker', browser: true, firstTracks: ['input.wav', 'response.wav'], opening: { spectrum: true, reference: 'input.wav' }, files: shaker },
    { id: 'monitor', browser: false, firstTracks: [], files: () => [calibrator(), ...monitor()] },
];

/** Which sets a page offers: the browser version's, or VS Code's (every one). */
export type SamplesOffered = 'browser' | 'all';

export function sampleSetsFor(offered: SamplesOffered): readonly SampleSet[] {
    return offered === 'all' ? SAMPLE_SETS : SAMPLE_SETS.filter(set => set.browser);
}

/** The set named `id`. */
export function sampleSet(id: SampleSetId): SampleSet {
    const found = SAMPLE_SETS.find(set => set.id === id);
    if (!found) throw new Error(`No sample set ${id}`);
    return found;
}
