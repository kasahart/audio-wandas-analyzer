/**
 * The sound of a stretch of a recording through one frequency band (the band picked on the cursor spectrum, which
 * every ▶ then plays through). wandas filters it in the backend ('request-band-audio', AnalysisService.band_audio);
 * this module only asks for it, keeps the last clip of each recording and has a URL an
 * <audio> element plays: of the host's file (VS Code), or of the bytes in the answer (the browser version).
 */
import type { BandAudioRelease, BandAudioRequest } from '../../../shared/utils/audioTarget';
import { pageRequestId } from '../../answers/requestIds';

/** The band listened to through: its edges in Hz, low then high. */
export interface ListenBand {
    readonly low: number;
    readonly high: number;
}

/** What is heard through it: the band alone, or everything but it. */
export interface HeardBand extends ListenBand {
    readonly without?: boolean;
}

/** A stretch made through the band: the URL to play and where it is in the file (seconds of the file's own time). */
export interface BandClip {
    readonly url: string;
    readonly startSeconds: number;
    readonly durationSeconds: number;
}

export interface BandClipAsk {
    filePath: string;
    sourceVersion: string | undefined;
    /** The stretch in the file's 0..1. */
    startNorm: number;
    endNorm: number;
    band: HeardBand;
}

export interface BandAudio {
    /** The clip of this stretch through this band: the one kept when it is the same ask, else made by the backend. */
    clip(ask: BandClipAsk): Promise<BandClip>;
    /** Takes the host's answers to these asks; false for anything else. */
    handle(message: { type: string; requestId?: string }): boolean;
    /** Forgets a recording's clip: its file holds other samples now. */
    drop(filePath: string): void;
    /** Forgets every clip (the band changed or went, a new analysis). */
    clear(): void;
}

const PREFIX = 'band-audio';

export const bandText = (band: ListenBand): string => {
    const kHz = band.high >= 1000;
    const of = (hz: number, more: number): string => (kHz ? (hz / 1000).toFixed((hz < 10000 ? 2 : 1) + more).replace(/\.?0+$/, '') : more ? hz.toFixed(more).replace(/\.?0+$/, '') : String(Math.round(hz)));
    // A band a few hertz wide (the band of a narrow Δ peak): as many more decimals as tell its two ends apart.
    let more = 0;
    while (more < 3 && of(band.low, more) === of(band.high, more)) more += 1;
    return `${of(band.low, more)}–${of(band.high, more)} ${kHz ? 'kHz' : 'Hz'}`;
};

/** What is heard, in words: the band, or `without` (the page's words for everything but it) of the band. */
export const heardBandText = (band: HeardBand, without: string): string => (band.without ? without.replace('{band}', () => bandText(band)) : bandText(band));

export function createBandAudio(
    post: (message: BandAudioRequest | BandAudioRelease) => void,
    toUrl: (wavBase64: string) => string,
    revoke: (url: string) => void,
    /** Whether an element still plays that address: a clip let go sounds on until the next one is here. */
    sounding: (url: string) => boolean,
    /** Runs that a little later. */
    later: (run: () => void) => void = run => { setTimeout(run, 1000); },
): BandAudio {
    /** The last clip of each recording, by what it was asked of. */
    const kept = new Map<string, { key: string; clip: Promise<BandClip> }>();
    /** Each clip whose sound is the host's file, by its URL: the request to name when it is let go, and whether it is. */
    const ofHost = new Map<string, { requestId: string; leaving: boolean }>();
    let looksAgain = false;
    /**
     * (An element reads the host's file as it plays, where a blob: address revoked plays on: the file goes once none does.
     * While one still does this looks again, for the sound may end or stop with nothing asked for after it.)
     */
    const sweep = (): void => {
        let held = false;
        for (const [url, { requestId, leaving }] of ofHost) {
            if (!leaving) continue;
            if (sounding(url)) { held = true; continue; }
            ofHost.delete(url);
            post({ type: 'release-band-audio', requestId });
        }
        if (!held || looksAgain) return;
        looksAgain = true;
        later(() => { looksAgain = false; sweep(); });
    };
    const letGo = (url: string): void => {
        const file = ofHost.get(url);
        if (!file) { revoke(url); return; }
        file.leaving = true;
        sweep();
    };
    const waiting = new Map<string, { resolve: (clip: BandClip) => void; reject: (error: Error) => void }>();
    const forget = (entry: { clip: Promise<BandClip> } | undefined): void => {
        entry?.clip.then(clip => letGo(clip.url), () => undefined);
    };
    return {
        clip(ask) {
            const key = JSON.stringify([ask.sourceVersion ?? '', ask.startNorm, ask.endNorm, ask.band.low, ask.band.high, ask.band.without === true]);
            const before = kept.get(ask.filePath);
            if (before?.key === key) return before.clip;
            forget(before);
            sweep();
            const requestId = pageRequestId(PREFIX);
            const clip = new Promise<BandClip>((resolve, reject) => waiting.set(requestId, { resolve, reject }));
            // A failed clip is not kept: the next press asks again.
            clip.catch(() => { if (kept.get(ask.filePath)?.clip === clip) kept.delete(ask.filePath); });
            kept.set(ask.filePath, { key, clip });
            post({
                type: 'request-band-audio', requestId, filePath: ask.filePath, ...(ask.sourceVersion ? { sourceVersion: ask.sourceVersion } : {}),
                startNorm: ask.startNorm, endNorm: ask.endNorm, lowHz: ask.band.low, highHz: ask.band.high, ...(ask.band.without ? { without: true } : {}),
            });
            return clip;
        },
        handle(message) {
            const { requestId } = message;
            if (typeof requestId !== 'string' || !requestId.startsWith(`${PREFIX}-`)) return false;
            const done = waiting.get(requestId);
            waiting.delete(requestId);
            const made = message as { type: string; wavBase64?: unknown; url?: unknown; startSeconds?: unknown; durationSeconds?: unknown; error?: unknown };
            const { url: file, wavBase64: text } = made;
            if (!done) {
                // Nobody waits for it any more (cleared meanwhile).
                if (typeof file === 'string') post({ type: 'release-band-audio', requestId });
                return true;
            }
            if (message.type === 'band-audio-result' && typeof made.startSeconds === 'number' && typeof made.durationSeconds === 'number' && (typeof file === 'string' || typeof text === 'string')) {
                if (typeof file === 'string') ofHost.set(file, { requestId, leaving: false });
                done.resolve({ url: typeof file === 'string' ? file : toUrl(text as string), startSeconds: made.startSeconds, durationSeconds: made.durationSeconds });
            } else {
                done.reject(new Error(typeof made.error === 'string' ? made.error : 'band-audio failed'));
            }
            return true;
        },
        drop(filePath) {
            forget(kept.get(filePath));
            kept.delete(filePath);
        },
        clear() {
            kept.forEach(forget);
            kept.clear();
            waiting.forEach(entry => entry.reject(new Error('cleared')));
            waiting.clear();
        },
    };
}

/**
 * Whether an audio element of the page plays that address (the tracks' own and the tiles', which add `#t=` to start inside
 * it). One that stopped keeps the address of a clip, and is given another before it plays again.
 */
export const soundsIn = (document: Document) => (url: string): boolean =>
    [...document.querySelectorAll('audio')].some(audio => !audio.paused && audio.getAttribute('src')?.split('#')[0] === url);

/** A WAV sent as base64 (the browser version), as a blob: URL an <audio> element plays (the Webview's CSP lets media come from blob:). */
export function wavUrl(wavBase64: string): string {
    const bytes = Uint8Array.from(atob(wavBase64), char => char.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}
