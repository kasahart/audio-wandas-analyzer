/**
 * What a recording's file is, in every host: its name, the header its WAV bytes start with, the longest take that fits
 * a size, and the take's clock. The bytes themselves are written by src/webview/runtime/recording/recordingWav.ts (browser) and
 * python-backend/services/recording_wav.py (VS Code).
 */

/** The WAV header written here: RIFF, a 16-byte fmt chunk and the data chunk's header. */
export const WAV_HEADER_BYTES = 44;
/** The bytes of one 32-bit float sample. */
export const FLOAT_BYTES = 4;

/** The longest recording, in whole frames, whose WAV file stays within `maxBytes` (the browser version's file limit). */
export function maxFrames(maxBytes: number, channels: number): number {
    return Math.max(0, Math.floor((maxBytes - WAV_HEADER_BYTES) / (channels * FLOAT_BYTES)));
}

/** `rec-2026-12-05-122401.wav` from the local time the recording started: sorts by time and never needs escaping. */
export function recordingFileName(started: Date): string {
    const two = (value: number): string => String(value).padStart(2, '0');
    return `rec-${started.getFullYear()}-${two(started.getMonth() + 1)}-${two(started.getDate())}-`
        + `${two(started.getHours())}${two(started.getMinutes())}${two(started.getSeconds())}.wav`;
}

/** `m:ss` for the recording bar and the status line. */
export function clockText(seconds: number): string {
    const whole = Math.max(0, Math.floor(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
