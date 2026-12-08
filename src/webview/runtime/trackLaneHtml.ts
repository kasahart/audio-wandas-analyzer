import type { ChannelSummary } from '../../shared/analysis/analysisTypes';
import type { UiStrings } from '../../shared/i18n/strings';
import { escapeHtml } from '../../shared/utils/webviewEscaping';
import { hintAttr } from './hintFooter';
import { frequencyText } from '../shell/numberText';
import { calibrationBadgeHtml, calibrationButtonHtml, channelMetricSummaryHtml, isClipped } from './calibrationDecorations';
import { trackRowFigureId } from './trackCanvasIds';
import { graphemes } from '../../shared/utils/graphemes';

export interface ChannelLaneSpec {
    trackId: string;
    trackIndex: number;
    channelIndex: number;
    channelCount: number;
    channelLabel: string;
    metricSummaryHtml: string;
    splitHint: string;
    splitLabel: string;
    /** Set on multi-channel tracks, whose lanes each get a reference button. */
    referenceButtonHtml?: string;
}

export function channelLaneHtml(spec: ChannelLaneSpec): string {
    const { trackId, trackIndex, channelIndex, channelLabel: label } = spec;
    const dataAttrs = ' data-track-id="' + trackId + '" data-channel-index="' + channelIndex + '"';
    const header = spec.channelCount > 1
        ? '  <div class="track-channel-lane-header"><span class="track-channel-lane-label">' + escapeHtml(label) + '</span>' + spec.metricSummaryHtml + (spec.referenceButtonHtml ?? '') + '</div>'
        : '';
    return '<div class="track-channel-lane"' + dataAttrs + '>'
        + header
        + '  <div class="track-channel-lane-body">'
        // The channel's one Figure (screens/trackRows.ts: the waveform above the spectrogram on one time axis), the
        // layer of the cursor's and the loop's lines over it, and what the row says while it draws nothing. The split
        // between the Figure's two lanes is draggable, and lies over the room between them.
        + '    <div class="track-canvas-stack">'
        + '    <div class="track-split" data-action="track-split-drag"' + dataAttrs + hintAttr(spec.splitHint) + ' role="separator" tabindex="0" aria-orientation="horizontal" aria-label="' + escapeHtml(spec.splitLabel) + '"></div>'
        + '    <div class="track-row-figure" id="' + trackRowFigureId(trackIndex, channelIndex) + '"><canvas class="track-row-layer" aria-hidden="true"></canvas><div class="track-row-says" hidden></div></div>'
        + '    </div>'
        + '  </div>'
        + '</div>';
}

export interface TrackRowSpec {
    trackId: string;
    trackIndex: number;
    fileName: string;
    filePath: string;
    channelCount: number;
    sampleRateHz: number;
    channels: ChannelSummary[];
    playable: boolean;
    lanesHtml: string;
    /** The role chip (roleChip.ts) in place of a plain colour swatch. */
    roleChipHtml: string;
    /** Set on mono tracks, whose one lane has no header of its own. */
    referenceButtonHtml?: string;
    /** The file names of the other tracks shown: the header keeps as much of the name's end as tells it from them. */
    otherNames?: readonly string[];
}

export type TrackRowStrings = Pick<UiStrings,
    | 'ariaDragHandle' | 'clipBadgeTitle' | 'trackMoreHint' | 'offsetStepUp' | 'offsetStepDown' | 'offsetEdit' | 'offsetReset'
    | 'trackPlayTitle' | 'trackNoAudio' | 'ariaTrackPlay' | 'trackStopTitle' | 'ariaTrackStop' | 'ariaRemoveTrack'
    | 'calibrationButtonLabel' | 'calibrationButtonTitle' | 'calibrationButtonAria' | 'reanalyzeChanged' | 'reanalyzeChangedHint'
    | 'trackOffsetResetHint' | 'ariaOffsetValue' | 'ariaOffsetUp' | 'ariaOffsetDown' | 'ariaResizeTrackHeight'
    | 'hintRemoveTrack' | 'hintOffsetUp' | 'hintOffsetDown' | 'hintTrackHeightResizer'
    | 'peakLabel' | 'calibrationBadgeUncalibratedHint' | 'calibrationBadgeRawHint' | 'calibrationBadgePartialHint' | 'calibrationFactorLabel' | 'calibrationBadgeSourceChangedHint'>;

/** How many of a name's last characters (before its extension) stay in sight in a track's header: the run number. */
const TRACK_NAME_TAIL = 6;

/** A track header's whole file name, however it is drawn (the PNG export labels its rows with it). */
export function trackNameText(name: Element | null | undefined): string {
    return (name?.querySelector('.track-name-full') ?? name)?.textContent?.trim() ?? '';
}

/** A character a name's parts are joined with: a tail that grows starts after one where it can. */
const NAME_SEPARATOR = /^[_\-\s.]$/u;
/** The head keeps at least this many characters: a name that differs from another only there is told by its head. */
const HEAD_KEEP = 2;
/** How far back from where names differ a grown tail looks for the start of that part of the name. */
const PART_BACK = 8;
/** Where no separator is that near, the characters kept before the difference, so it is read in its place. */
const PART_CONTEXT = 4;

/**
 * Where `stem`'s header cuts it: the head is drawn before the cut (giving way to an ellipsis), the tail after it.
 * The tail is the last TRACK_NAME_TAIL characters (the run number), unless the name of another track shown has the
 * same last characters: then it starts at the part of the name where they differ, so `L1_20260901_080000` beside
 * `L1_20260902_080000` keeps `20260901_080000`, not `080000`, which both have (#943). A name that differs from
 * another only in its first HEAD_KEEP characters (L1_…, L2_…) asks nothing of the tail: its head shows that start.
 * The difference is near the start of the tail, which gives way at its end when it does not fit, where the
 * names agree.
 */
function nameCut(characters: readonly string[], others: readonly (readonly string[])[]): number {
    const usual = characters.length - TRACK_NAME_TAIL;
    let differs = usual;
    for (const other of others) {
        if (other.length === characters.length && other.every((character, index) => character === characters[index])) continue;
        let same = 0;
        while (same < characters.length && same < other.length && characters[characters.length - 1 - same] === other[other.length - 1 - same]) same++;
        const at = characters.length - 1 - same;
        if (at >= HEAD_KEEP) differs = Math.min(differs, at);
    }
    if (differs >= usual) return usual;
    for (let cut = differs; cut >= Math.max(HEAD_KEEP, differs - PART_BACK); cut--) {
        if (NAME_SEPARATOR.test(characters[cut - 1])) return cut;
    }
    return Math.max(HEAD_KEEP, differs - PART_CONTEXT);
}

function stemOf(fileName: string): string {
    const dot = fileName.lastIndexOf('.');
    return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/**
 * A track's name in its narrow header (the title row less the handle and the chip, about 80 px). A long one gives
 * way in its middle: the head takes the ellipsis, the tail (nameCut: the run number, or the part that tells it from
 * `others`, the names of the other tracks shown) stays, and the extension is not drawn (every track is a recording;
 * the full path is the hint). So tracks of files named alike (…run001.wav, …run002.wav, …20260901_080000.wav) stay
 * told apart. The whole name is in `.track-name-full` (read by screen readers, and by the PNG export: `trackNameText`).
 */
export function trackNameHtml(fileName: string, filePath: string, others: readonly string[] = []): string {
    const stem = stemOf(fileName);
    const extension = fileName.slice(stem.length);
    // Counted in characters as seen (graphemes), so the cut never splits a surrogate pair or a base from its
    // combining mark (a macOS name in NFD: カ + ゙): the two halves are separate boxes that would not join again.
    const characters = graphemes(stem);
    const cut = nameCut(characters, others.map(other => graphemes(stemOf(other))));
    // A name a little longer than the run number is drawn whole (its box gives way at its end, after the run number).
    if (cut < HEAD_KEEP || (cut === characters.length - TRACK_NAME_TAIL && cut <= 4)) return '<div class="track-name"' + hintAttr(filePath) + '>' + escapeHtml(fileName) + '</div>';
    // The halves are separate boxes, which a screen reader would read with a space between (and the hidden extension
    // not at all): it reads the whole name from a visually hidden copy instead, as the folder table's name does.
    return '<div class="track-name is-split"' + hintAttr(filePath) + '><span class="track-name-head" aria-hidden="true">' + escapeHtml(characters.slice(0, cut).join(''))
        + '</span><span class="track-name-tail" aria-hidden="true">' + escapeHtml(characters.slice(cut).join('')) + '</span><span class="track-name-ext" aria-hidden="true">' + escapeHtml(extension)
        + '</span><span class="track-name-full">' + escapeHtml(fileName) + '</span></div>';
}

export function trackRowHtml(spec: TrackRowSpec, strings: TrackRowStrings): string {
    const { trackId, trackIndex: i, channels } = spec;
    const monoSummary = channels.length === 1
        ? ' &nbsp; ' + channelMetricSummaryHtml(channels[0], strings.peakLabel)
        : '';
    const disabled = spec.playable ? '' : ' disabled';
    // Without decoded audio the buttons say why they do nothing (a disabled button still shows its hint).
    const playHint = (hint: string): string => spec.playable ? hint : strings.trackNoAudio;
    return '<div class="track-row" id="track-row-' + i + '" data-track-id="' + trackId + '" data-file-path="' + escapeHtml(spec.filePath) + '">'
        + '<div class="track-header">'
        + '  <div class="track-title-row">'
        + '    <div class="track-drag-handle" draggable="true" data-track-id="' + trackId + '" aria-label="' + escapeHtml(strings.ariaDragHandle) + '" data-hint="' + escapeHtml(strings.ariaDragHandle) + '">≡</div>'
        // The track's role chip (its colour without a role): the same slots as the entry table's 0–3.
        + '    ' + spec.roleChipHtml
        + '    ' + trackNameHtml(spec.fileName, spec.filePath, spec.otherNames ?? [])
        + '  </div>'
        // The badges are on the line under the name, which leaves the name the header's width less the handle and the
        // chip: about twice the room, enough for the date of a name that holds one (#943).
        + '  <div class="track-meta">' + spec.channelCount + ' ch &nbsp;' + frequencyText(spec.sampleRateHz)
        + (isClipped(channels) ? '<span class="clip-badge"' + hintAttr(strings.clipBadgeTitle) + '>CLIP</span>' : '')
        + calibrationBadgeHtml(channels, strings) + monoSummary + '</div>'
        + '  <div class="track-btns">'
        + '    <button class="track-btn" data-action="toggle-playback" data-track-id="' + trackId + '"' + hintAttr(playHint(strings.trackPlayTitle)) + ' aria-label="' + escapeHtml(strings.ariaTrackPlay) + '"' + disabled + '>▶</button>'
        + '    <button class="track-btn" data-action="stop-playback" data-track-id="' + trackId + '"' + hintAttr(playHint(strings.trackStopTitle)) + ' aria-label="' + escapeHtml(strings.ariaTrackStop) + '"' + disabled + '>■</button>'
        + '    <button class="track-btn" data-action="remove-track" data-track-id="' + trackId + '"' + hintAttr(strings.hintRemoveTrack) + ' aria-label="' + escapeHtml(strings.ariaRemoveTrack) + '">✕</button>'
        + '    ' + calibrationButtonHtml(trackId, strings)
        // Shown only once the file changed on disk after it was analysed (the runtime unhides it): its one way on.
        + '    <button class="track-btn" data-action="reanalyze-changed" data-track-id="' + trackId + '"' + hintAttr(strings.reanalyzeChangedHint) + ' hidden>' + escapeHtml(strings.reanalyzeChanged) + '</button>'
        + (spec.referenceButtonHtml ? '    ' + spec.referenceButtonHtml : '')
        // The time offset: its steps live in the track's … menu; the value shows only while the track is shifted.
        + '    <details class="track-more"><summary class="track-btn"' + hintAttr(strings.trackMoreHint) + ' aria-label="' + escapeHtml(strings.trackMoreHint) + '">…</summary><div class="track-more-menu">'
        + '      <button class="track-btn" data-action="offset-up" data-track-id="' + trackId + '"' + hintAttr(strings.hintOffsetUp) + ' aria-label="' + escapeHtml(strings.ariaOffsetUp) + '">▲ ' + escapeHtml(strings.offsetStepUp) + '</button>'
        + '      <button class="track-btn" data-action="offset-down" data-track-id="' + trackId + '"' + hintAttr(strings.hintOffsetDown) + ' aria-label="' + escapeHtml(strings.ariaOffsetDown) + '">▼ ' + escapeHtml(strings.offsetStepDown) + '</button>'
        + '      <button class="track-btn" data-action="offset-edit" data-track-id="' + trackId + '"' + hintAttr(strings.offsetEdit) + '>' + escapeHtml(strings.offsetEdit) + '</button>'
        + '      <button class="track-btn" data-action="offset-reset" data-track-id="' + trackId + '"' + hintAttr(strings.offsetReset) + '>' + escapeHtml(strings.offsetReset) + '</button>'
        + '    </div></details>'
        + '  </div>'
        + '  <div class="track-offset">'
        + '    <span class="track-offset-val" id="offset-val-' + i + '" data-track-id="' + trackId + '"' + hintAttr(strings.trackOffsetResetHint) + ' aria-label="' + escapeHtml(strings.ariaOffsetValue) + '">+0.000s</span>'
        + '  </div>'
        + '</div>'
        + '<div class="track-channel-lanes">' + spec.lanesHtml + '</div>'
        + '<div class="height-resizer track-height-resizer" data-action="track-height-drag"' + hintAttr(strings.hintTrackHeightResizer) + ' role="separator" tabindex="0" aria-orientation="horizontal" aria-label="' + escapeHtml(strings.ariaResizeTrackHeight) + '"></div>'
        + '</div>';
}
