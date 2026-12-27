/**
 * The sound of a stretch of a recording through one frequency band (the band picked on the cursor spectrum, which
 * every ▶ then plays through). wandas filters it in the backend ('request-band-audio', AnalysisService.band_audio);
 * this module only asks for it, keeps the last clip of each recording and turns it into a URL an <audio> element plays.
 */
import type { BandAudioRequest } from '../../../shared/utils/audioTarget';
import { pageRequestId } from '../../answers/requestIds';

/** The band listened to through: its edges in Hz, low then high. */
export interface ListenBand {
    readonly low: number;
    readonly high: number;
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
    band: ListenBand;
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

export function createBandAudio(
    post: (message: BandAudioRequest) => void,
    toUrl: (wavBase64: string) => string,
    revoke: (url: string) => void,
): BandAudio {
    /** The last clip of each recording, by what it was asked of. */
    const kept = new Map<string, { key: string; clip: Promise<BandClip> }>();
    const waiting = new Map<string, { resolve: (clip: BandClip) => void; reject: (error: Error) => void }>();
    const forget = (entry: { clip: Promise<BandClip> } | undefined): void => {
        entry?.clip.then(clip => revoke(clip.url), () => undefined);
    };
    return {
        clip(ask) {
            const key = JSON.stringify([ask.sourceVersion ?? '', ask.startNorm, ask.endNorm, ask.band.low, ask.band.high]);
            const before = kept.get(ask.filePath);
            if (before?.key === key) return before.clip;
            forget(before);
            const requestId = pageRequestId(PREFIX);
            const clip = new Promise<BandClip>((resolve, reject) => waiting.set(requestId, { resolve, reject }));
            // A failed clip is not kept: the next press asks again.
            clip.catch(() => { if (kept.get(ask.filePath)?.clip === clip) kept.delete(ask.filePath); });
            kept.set(ask.filePath, { key, clip });
            post({
                type: 'request-band-audio', requestId, filePath: ask.filePath, ...(ask.sourceVersion ? { sourceVersion: ask.sourceVersion } : {}),
                startNorm: ask.startNorm, endNorm: ask.endNorm, lowHz: ask.band.low, highHz: ask.band.high,
            });
            return clip;
        },
        handle(message) {
            const { requestId } = message;
            if (typeof requestId !== 'string' || !requestId.startsWith(`${PREFIX}-`)) return false;
            const done = waiting.get(requestId);
            waiting.delete(requestId);
            if (!done) return true;
            const made = message as { type: string; wavBase64?: unknown; startSeconds?: unknown; durationSeconds?: unknown; error?: unknown };
            if (message.type === 'band-audio-result' && typeof made.wavBase64 === 'string' && typeof made.startSeconds === 'number' && typeof made.durationSeconds === 'number') {
                done.resolve({ url: toUrl(made.wavBase64), startSeconds: made.startSeconds, durationSeconds: made.durationSeconds });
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

/** A WAV sent as base64, as a blob: URL an <audio> element plays (the Webview's CSP lets media come from blob:). */
export function wavUrl(wavBase64: string): string {
    const bytes = Uint8Array.from(atob(wavBase64), char => char.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}
