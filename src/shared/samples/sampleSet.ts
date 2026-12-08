/**
 * Synthetic recordings to try the app with when no audio is at hand. They tell one story, a fan factory, so each part
 * of the app has something worth seeing:
 *
 * - `fans/`: twelve fans off the line, three seconds each. Eight are sound; four have a fault of their own kind (a
 *   bearing whine, a loose part that ticks, a blade that rubs, an imbalance). `fans/scores.csv` gives each fan an
 *   anomaly score, as an inspection system would: sort the table by it, put a sound fan in the base slot and a
 *   suspect beside it, and the comparison shows what differs.
 * - `run-up.wav`: a gearbox speeding up. Its gear-mesh orders climb across the spectrogram and ring up a fixed
 *   resonance on the way; the cursor spectrum's peaks and harmonics show the orders.
 * - `shaker/`: white noise into a structure (`input.wav`) and what a sensor on it picked up (`response.wav`): make
 *   the input the reference track to read the structure's two resonances off the transfer function and coherence.
 *
 * Every visitor gets the same files: the noise is seeded. They are built where they are used (no audio is shipped)
 * as 16-bit mono WAV, and depend on nothing but this module.
 */
export const SAMPLE_RATE_HZ = 16000;

/** A file of the sample set: its path below the set's folder ("fans/fan-01.wav") and its bytes. */
export interface SampleFile {
    path: string;
    bytes: Uint8Array;
}

/** The fans whose recordings start as tracks, so the first view already compares a sound fan with two faulty ones. */
export const SAMPLE_FIRST_TRACKS = ['fans/fan-01.wav', 'fans/fan-04.wav', 'fans/fan-09.wav'] as const;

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

/** The fans and `fans/scores.csv`; `others` are the set's other recordings, which get a row with no score. */
function fanFiles(others: readonly SampleFile[]): SampleFile[] {
    const name = (index: number): string => `fan-${String(index + 1).padStart(2, '0')}.wav`;
    const files = FANS.map(({ fault }, index) => {
        // Spread like a real batch: speeds within ±1.5 %, levels within ±1 dB.
        const fan = { turnHz: 24 * (1 + 0.015 * Math.sin(index * 2.3)), gain: 10 ** (Math.sin(index * 1.7) / 20), seed: 101 + 10 * index };
        return { path: `fans/${name(index)}`, bytes: wavBytes((fault ?? fanSound)(fan)) };
    });
    // The other recordings of the set have a row too, with no score: every recording in the table has its CSV row.
    const rest = others.filter(file => file.path.endsWith('.wav')).map(file => `${file.path.split('/').pop()},,,`);
    const csv = ['filename,score,line,built', ...FANS.map(({ score, line, built }, index) => `${name(index)},${score},${line},${built}`), ...rest].join('\n') + '\n';
    return [...files, { path: 'fans/scores.csv', bytes: new TextEncoder().encode(csv) }];
}

/** A gearbox (23 teeth) speeding up from 6 to 40 turns a second; its mesh orders pass a resonance at 1.25 kHz. */
function runUp(): SampleFile {
    const seconds = 8;
    const length = SAMPLE_RATE_HZ * seconds;
    const out = new Float64Array(length);
    const ring = resonance(whiteNoise(length, 7), 1250, 12);
    // The resonance's gain at a frequency (1 at its centre), so a mesh order rings louder as it passes through.
    const lift = (hz: number): number => 1 + 4 / (1 + ((hz - 1250) / 60) ** 2);
    let phase = 0;
    for (let n = 0; n < length; n++) {
        const t = n / SAMPLE_RATE_HZ;
        const turnHz = 6 + 34 * (t / seconds) ** 1.4;
        phase += 2 * Math.PI * 23 * turnHz / SAMPLE_RATE_HZ;
        let mesh = 0;
        for (let k = 1; k <= 5; k++) mesh += lift(23 * turnHz * k) * Math.sin(k * phase) / k;
        const rising = 0.3 + 0.7 * t / seconds;
        out[n] = rising * (0.08 * mesh + 0.04 * Math.sin(phase / 23)) + 0.25 * ring[n] * rising;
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
        { path: 'shaker/input.wav', bytes: wavBytes(input) },
        { path: 'shaker/response.wav', bytes: wavBytes(response) },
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
        files.push({ path: `monitor/fan-A_${date}_0900.wav`, bytes: wavBytes(sound) });
    }
    return files;
}

/**
 * The set, in the order a folder lists it. `browser`: the part the browser version can use; the VS Code version
 * also gets the calibrator and the monitor's recordings, for calibration, Calibrate all and the trend view.
 */
export function sampleSet(kind: 'browser' | 'vscode' = 'browser'): SampleFile[] {
    const others = [runUp(), ...shaker(), ...(kind === 'browser' ? [] : [calibrator(), ...monitor()])];
    return [...fanFiles(others), ...others];
}
