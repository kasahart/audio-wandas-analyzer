/**
 * A recording's channel count from the first bytes of its file, without decoding any audio: WAV (RIFF, RF64
 * and their extensible form), FLAC, Ogg (Vorbis, Opus) and MP3. The entry table splits its rows by channel
 * from this as soon as a folder opens, so "ch 2 only" can be chosen before anything is computed. A CSV has no header: its
 * first rows say whether it is a recording at all (csvSignal.ts).
 */
import { probeCsv } from './csvSignal';

/** How many bytes are read: enough for the header chunks of every format here, a little cover art before an MP3 frame included. */
export const AUDIO_HEAD_BYTES = 64 * 1024;

/**
 * A header's channel count, and what else the header says of the file: its length (WAV, FLAC) and its sample rate
 * (WAV, FLAC, Ogg), which the entry table shows as the file's own information (nothing is decoded or computed).
 * `declaredS`: the length a WAV's header says where the file ends before it (`durationS` is then what is there).
 * `table`: a CSV of values, no recording.
 */
export type ChannelProbe = { channels: number; durationS?: number; declaredS?: number; sampleRate?: number } | { table: true } | { unknown: true } | { error: string };

/** `probe` with the header's sample rate, where it is a rate at all. */
const rated = (probe: ChannelProbe, rate: number): ChannelProbe => ('channels' in probe && rate > 0 ? { ...probe, sampleRate: rate } : probe);

const text = (bytes: Uint8Array, at: number, length: number): string => String.fromCharCode(...bytes.subarray(at, at + length));
const u16 = (bytes: Uint8Array, at: number): number => bytes[at] | (bytes[at + 1] << 8);
const u32 = (bytes: Uint8Array, at: number): number => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
const valid = (channels: number): ChannelProbe => (channels >= 1 && channels <= 1024 ? { channels } : { error: `${channels} channels in the header` });

/**
 * Whether a data chunk's size stands for "not known": a program that writes to a pipe puts 0xFFFFFFFF there, or
 * 0x7FFFFFFF or 0x7FFFF000 (sox), rounded down to whole frames. The sizes around them are real ones (2 GiB is 3 hours
 * at 48 kHz in stereo). (services/wav_length.py says the same for a track.)
 */
const untold = (size: number, frame: number): boolean => [0x7ffff000, 0x7fffffff, 0xffffffff].some(most => size === most || size === most - most % Math.max(1, frame));

/**
 * A WAV's length from its data chunk: `size` bytes as the header says, of a file that has `left` bytes from there on.
 * A size of 0 before something that is no other chunk is a recording whose writer ended before it wrote the size:
 * nothing of it is read, so it is told as a file that cannot be used, not as an empty one.
 */
function wavLength(format: Exclude<ChannelProbe, { unknown: true } | { error: string }>, { size, known, left, byteRate, frame, next }: { size: number; known: boolean; left: number; byteRate: number; frame: number; next: Uint8Array }): ChannelProbe {
    const there = (left - left % Math.max(1, frame)) / byteRate;
    if (!known) return { ...format, durationS: there };
    if (size === 0 && left >= Math.max(8, frame) && !(/^[\x20-\x7e]{4}$/.test(text(next, 0, 4)) && u32(next, 4) <= left - 8)) {
        return { error: `not finished: the header says 0 s, and about ${there.toFixed(2)} s of samples follow` };
    }
    return size > left ? { ...format, durationS: there, declaredS: size / byteRate } : { ...format, durationS: size / byteRate };
}

function wav(bytes: Uint8Array, fileSize: number): ChannelProbe {
    let format: ChannelProbe | null = null;
    let byteRate = 0, frame = 0, longSize: number | null = null;
    for (let at = 12; at + 8 <= bytes.length;) {
        const id = text(bytes, at, 4), size = u32(bytes, at + 4);
        if (id === 'fmt ') {
            if (at + 20 > bytes.length) return { error: 'a cut fmt chunk' };
            format = rated(valid(u16(bytes, at + 10)), u32(bytes, at + 12));
            byteRate = u32(bytes, at + 16);
            frame = u16(bytes, at + 20);
        }
        // (An RF64 file's data size, over 4 GiB, is in its ds64 chunk: 64 bits.)
        if (id === 'ds64' && at + 24 <= bytes.length) longSize = u32(bytes, at + 16) + u32(bytes, at + 20) * 2 ** 32;
        if (id === 'data') {
            if (!format || !('channels' in format) || byteRate <= 0) break;
            const told = size === 0xffffffff && longSize !== null ? longSize : null;
            return wavLength(format, { size: told ?? size, known: told !== null || !untold(size, frame), left: Math.max(0, fileSize - at - 8), byteRate, frame, next: bytes.subarray(at + 8) });
        }
        // Chunks are word-aligned.
        at += 8 + size + (size % 2);
        // A chunk before fmt (cover art, a long LIST or iXML) can reach past the bytes read; the decoder still reads the file.
        if (at + 8 > bytes.length && bytes.length >= AUDIO_HEAD_BYTES) return { unknown: true };
    }
    return format ?? { error: 'no fmt chunk' };
}

function flac(bytes: Uint8Array): ChannelProbe {
    // fLaC, then STREAMINFO (block type 0): its channel count (minus one) is bits 3–1 of its 13th byte.
    if (bytes.length < 22 || (bytes[4] & 0x7f) !== 0) return { error: 'no STREAMINFO block' };
    const probe = valid(((bytes[20] >> 1) & 0x07) + 1);
    if (!('channels' in probe) || bytes.length < 26) return probe;
    // STREAMINFO: the sample rate (20 bits from byte 18) and the total samples (36 bits from byte 21's low nibble).
    const rate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
    const samples = (bytes[21] & 0x0f) * 2 ** 32 + ((bytes[22] << 24) >>> 0) + (bytes[23] << 16) + (bytes[24] << 8) + bytes[25];
    return rate > 0 && samples > 0 ? { ...rated(probe, rate), durationS: samples / rate } : rated(probe, rate);
}

function ogg(bytes: Uint8Array): ChannelProbe {
    const segments = bytes[26];
    const body = 27 + segments;
    // (Vorbis: its sample rate follows the channel count. Opus always decodes at 48 kHz, whatever went in.)
    if (text(bytes, body, 7) === '\x01vorbis') return rated(valid(bytes[body + 11]), bytes.length >= body + 16 ? u32(bytes, body + 12) : 0);
    if (text(bytes, body, 8) === 'OpusHead') return rated(valid(bytes[body + 9]), 48000);
    return { unknown: true };
}

/** Where the ID3v2 tags at the start of the file end (0: there is none; two programs can each have put one). A tag's size is "syncsafe": 7 bits a byte. */
function tagEnd(bytes: Uint8Array): number {
    let at = 0;
    while (at + 10 <= bytes.length && text(bytes, at, 3) === 'ID3') {
        at += 10 + ((bytes[at + 6] & 0x7f) << 21 | (bytes[at + 7] & 0x7f) << 14 | (bytes[at + 8] & 0x7f) << 7 | (bytes[at + 9] & 0x7f));
    }
    return at;
}

function mp3(bytes: Uint8Array): ChannelProbe {
    for (let at = tagEnd(bytes); at + 4 <= bytes.length; at++) {
        if (bytes[at] === 0xff && (bytes[at + 1] & 0xe0) === 0xe0 && (bytes[at + 1] & 0x06) !== 0) {
            // Channel mode 3 is mono; stereo, joint stereo and dual channel are two.
            return { channels: (bytes[at + 3] >> 6) === 3 ? 1 : 2 };
        }
    }
    return { unknown: true };
}

/** The channel count in a file's first bytes (of `fileSize` in all); `unknown` for a format read here only by its decoder (M4A), `error` when the header is broken. */
export function channelsFromHeader(bytes: Uint8Array, fileName: string, fileSize: number = bytes.length): ChannelProbe {
    if (bytes.length >= 12 && (text(bytes, 0, 4) === 'RIFF' || text(bytes, 0, 4) === 'RF64') && text(bytes, 8, 4) === 'WAVE') return wav(bytes, fileSize);
    // (Some programs write an ID3 tag before a FLAC file's own marker, and the decoder steps over it.)
    const tag = tagEnd(bytes);
    const extension = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
    // A tag (its cover art) can reach past the bytes read; the decoder still reads the file.
    if (extension === '.flac' && tag > 0 && tag + 26 > bytes.length && bytes.length >= AUDIO_HEAD_BYTES) return { unknown: true };
    if (text(bytes, tag, 4) === 'fLaC') return flac(bytes.subarray(tag));
    if (bytes.length >= 28 && text(bytes, 0, 4) === 'OggS') return ogg(bytes);
    if (extension === '.mp3') return mp3(bytes);
    if (extension === '.csv') return probeCsv(bytes, bytes.length < AUDIO_HEAD_BYTES);
    if (extension === '.wav' || extension === '.flac' || extension === '.ogg') return { error: bytes.length ? `not a ${extension.slice(1).toUpperCase()} header` : 'an empty file' };
    return { unknown: true };
}
