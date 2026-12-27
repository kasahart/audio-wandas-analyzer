/**
 * The file a microphone recording becomes in the Web version (recordingSession.ts, browserCapture.ts): the samples exactly as the browser
 * gives them (32-bit float), so nothing is rounded before wandas reads them. Pure functions, tested without a browser.
 */
import { FLOAT_BYTES, WAV_HEADER_BYTES } from '../../../shared/utils/recordingFile';

/** WAVE_FORMAT_IEEE_FLOAT. */
const FORMAT_FLOAT = 3;

/** The bytes one second of `channels` channels takes at `sampleRate`. */
export function bytesPerSecond(sampleRate: number, channels: number): number {
    return sampleRate * channels * FLOAT_BYTES;
}

/**
 * A 32-bit float WAV of `channels` (one array per channel, all the same length) at `sampleRate`, the channels
 * interleaved as WAV keeps them.
 */
export function floatWavBytes(channels: readonly Float32Array[], sampleRate: number): Uint8Array {
    const count = channels.length;
    if (count < 1) throw new Error('A recording needs at least one channel');
    const frames = channels[0].length;
    if (channels.some(channel => channel.length !== frames)) throw new Error('Every channel of a recording has the same length');
    const dataBytes = frames * count * FLOAT_BYTES;
    const bytes = new Uint8Array(WAV_HEADER_BYTES + dataBytes);
    const view = new DataView(bytes.buffer);
    const ascii = (offset: number, text: string): void => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    ascii(0, 'RIFF'); view.setUint32(4, 36 + dataBytes, true); ascii(8, 'WAVE');
    ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, FORMAT_FLOAT, true); view.setUint16(22, count, true);
    view.setUint32(24, sampleRate, true); view.setUint32(28, bytesPerSecond(sampleRate, count), true);
    view.setUint16(32, count * FLOAT_BYTES, true); view.setUint16(34, 32, true);
    ascii(36, 'data'); view.setUint32(40, dataBytes, true);
    for (let n = 0, at = WAV_HEADER_BYTES; n < frames; n++) {
        for (let c = 0; c < count; c++, at += FLOAT_BYTES) view.setFloat32(at, channels[c][n], true);
    }
    return bytes;
}

/**
 * The largest absolute sample of a block, in dB of full scale, for the bar's level meter only: it tells the person
 * whether the input is too quiet or clipping while they record. Analysis levels come from wandas, never from here.
 */
export function blockPeakDbfs(channels: readonly Float32Array[]): number {
    return Math.max(-Infinity, ...channelPeaksDbfs(channels));
}

/** The same of each channel, for the meter's bar per channel (a silent input shows as one). */
export function channelPeaksDbfs(channels: readonly Float32Array[]): number[] {
    return channels.map(channel => {
        let peak = 0;
        for (const value of channel) { const size = Math.abs(value); if (size > peak) peak = size; }
        return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
    });
}
