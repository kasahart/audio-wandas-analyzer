import type { ChannelSummary } from '../../../shared/analysis/analysisTypes';
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { cutBadgeHtml } from '../common/cutBadge';
import { hintAttr } from '../common/hintFooter';
import { frequencyText } from '../../../shared/utils/numberText';
import { calibrationBadgeHtml, calibrationButtonHtml, channelMetricSummaryHtml, clipBadgeHtml } from './calibrationDecorations';
import type { ClipBadgeStrings } from './calibrationDecorations';
import { trackRowFigureId } from './trackCanvasIds';
import { graphemes } from '../../../shared/utils/graphemes';
import { NAME_END, nameRuns, shownNames, type ShownNames } from '../common/nameParts';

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
    /** The recording's length, and what its header says where the file ends before it. */
    durationSeconds?: number;
    declaredSeconds?: number;
    playable: boolean;
    lanesHtml: string;
    /** The role chip (roleChip.ts) in place of a plain colour swatch. */
    roleChipHtml: string;
    /** Set on mono tracks, whose one lane has no header of its own. */
    referenceButtonHtml?: string;
    /** The names of the tracks shown: the header keeps every part of its name that tells it from the others. */
    namesShown?: ShownNames;
}

export type TrackRowStrings = Pick<UiStrings,
    | 'ariaDragHandle' | keyof ClipBadgeStrings | 'cutBadge' | 'cutBadgeTitle' | 'trackMoreHint' | 'offsetStepUp' | 'offsetStepDown' | 'offsetEdit' | 'offsetReset' | 'trackUp' | 'trackDown'
    | 'trackPlayTitle' | 'trackNoAudio' | 'ariaTrackPlay' | 'trackStopTitle' | 'ariaTrackStop' | 'ariaRemoveTrack'
    | 'calibrationButtonLabel' | 'calibrationButtonTitle' | 'calibrationButtonAria' | 'reanalyzeChanged' | 'reanalyzeChangedHint'
    | 'trackOffsetResetHint' | 'ariaOffsetValue' | 'ariaOffsetUp' | 'ariaOffsetDown' | 'ariaResizeTrackHeight'
    | 'hintRemoveTrack' | 'hintOffsetUp' | 'hintOffsetDown' | 'hintTrackHeightResizer'
    | 'peakLabel' | 'entryCalibrated' | 'entryUncalibrated' | 'calibrationBadgePartial' | 'calibrationBadgeUncalibratedHint' | 'calibrationBadgeRawHint' | 'calibrationBadgePartialHint' | 'calibrationFactorLabel' | 'calibrationBadgeSourceChangedHint'>;

/** A track header's whole file name, however it is drawn (the PNG export labels its rows with it). */
export function trackNameText(name: Element | null | undefined): string {
    return (name?.querySelector('.track-name-full') ?? name)?.textContent?.trim() ?? '';
}

/** A name drawn whole beside other names is at most this wide, in drawnWidth's units: what the header surely holds. */
const WHOLE_BESIDE_OTHERS = 12;
/** A character that is drawn about twice as wide as a Latin one (a CJK ideograph, kana, hangul, a full-width form). */
const WIDE_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\uFF01-\uFF60\uFFE0-\uFFE6]/u;
/** How wide `characters` are drawn, about: a Latin character is 1, a wide one 2. */
function drawnWidth(characters: readonly string[]): number {
    return characters.reduce((width, character) => width + (WIDE_CHARACTER.test(character) ? 2 : 1), 0);
}

/**
 * A track's name in its narrow header (the title row less the handle and the chip, about 80 px). A long one is drawn
 * as runs: the parts nameParts keeps (the run number, or the parts that tell it from the others of `shown`, the names of
 * the tracks shown, its own among them or not) are drawn whole, the runs between give way to an ellipsis, and the
 * extension is not drawn (every track is a recording; the full path is the hint). So tracks of files named alike
 * (…run001.wav, …run002.wav, …20260901_080000.wav) stay told apart. The whole name is in `.track-name-full` (read by screen readers, and by the
 * PNG export: `trackNameText`).
 */
export function trackNameHtml(fileName: string, filePath: string, shown: ShownNames = shownNames([])): string {
    const { characters, runs, extension, byExtension, besides } = nameRuns(fileName, shown);
    // A name a little longer than the run number is one box, which gives way at its end. Beside other names, only
    // one short enough to be drawn whole, extension and all: a longer or wider one (前方マイク_001 beside
    // 後方マイク_002) is drawn in parts, so the part that tells it from them is not what gives way.
    const whole = besides
        ? runs.every(run => run.kept) && drawnWidth(graphemes(fileName)) <= WHOLE_BESIDE_OTHERS
        : characters.length <= NAME_END + 4;
    if (whole) return '<div class="track-name"' + hintAttr(filePath) + '>' + escapeHtml(fileName) + '</div>';
    // The runs are separate boxes, which a screen reader would read with a space between (and the hidden extension
    // not at all): it reads the whole name from a visually hidden copy instead, as the folder table's name does.
    return '<div class="track-name is-split"' + hintAttr(filePath) + '>'
        + runs.map(run => '<span class="' + (run.kept ? 'track-name-keep' : 'track-name-gap') + '" aria-hidden="true">' + escapeHtml(run.text) + '</span>').join('')
        + (byExtension ? '' : '<span class="track-name-ext" aria-hidden="true">' + escapeHtml(extension) + '</span>')
        + '<span class="track-name-full">' + escapeHtml(fileName) + '</span></div>';
}

export function trackRowHtml(spec: TrackRowSpec, strings: TrackRowStrings): string {
    const { trackId, trackIndex: i, channels } = spec;
    const monoSummary = channels.length === 1
        ? ' &nbsp; ' + channelMetricSummaryHtml(channels[0], strings.peakLabel)
        : '';
    const disabled = spec.playable ? '' : ' disabled';
    // Each row has the same buttons: read out, a button says whose it is.
    const label = (words: string): string => ' aria-label="' + escapeHtml(words + ': ' + spec.fileName) + '"';
    // Without decoded audio the buttons say why they do nothing (a disabled button still shows its hint).
    const playHint = (hint: string): string => spec.playable ? hint : strings.trackNoAudio;
    return '<div class="track-row" id="track-row-' + i + '" data-track-id="' + trackId + '" data-file-path="' + escapeHtml(spec.filePath) + '">'
        + '<div class="track-header">'
        + '  <div class="track-title-row">'
        + '    <div class="track-drag-handle" draggable="true" data-track-id="' + trackId + '" aria-label="' + escapeHtml(strings.ariaDragHandle) + '" data-hint="' + escapeHtml(strings.ariaDragHandle) + '">≡</div>'
        + '    ' + trackNameHtml(spec.fileName, spec.filePath, spec.namesShown)
        + '  </div>'
        // The badges are on the line under the name, which leaves the name the header's width less the handle and the
        // chip: about twice the room, enough for the date of a name that holds one (#943).
        + '  <div class="track-meta">' + spec.channelCount + ' ch &nbsp;' + frequencyText(spec.sampleRateHz)
        + cutBadgeHtml(spec.durationSeconds, spec.declaredSeconds, strings) + clipBadgeHtml(channels, strings)
        + calibrationBadgeHtml(channels, strings) + monoSummary + '</div>'
        + '  <div class="track-btns">'
        // As everywhere a recording is named: × (off: its row goes), its role (its colour without one: the entry table's 0–3), ▶.
        + '    <button class="track-btn track-mark" data-action="remove-track" role="checkbox" aria-checked="true" data-track-id="' + trackId + '"' + hintAttr(strings.hintRemoveTrack) + label(strings.ariaRemoveTrack) + '>×</button>'
        + '    ' + spec.roleChipHtml
        + '    <button class="track-btn" data-action="toggle-playback" data-track-id="' + trackId + '"' + hintAttr(playHint(strings.trackPlayTitle)) + label(strings.ariaTrackPlay) + disabled + '>▶</button>'
        + '    <button class="track-btn" data-action="stop-playback" data-track-id="' + trackId + '"' + hintAttr(playHint(strings.trackStopTitle)) + label(strings.ariaTrackStop) + disabled + '>■</button>'
        + '    ' + calibrationButtonHtml(trackId, strings)
        // Shown only once the file changed on disk after it was analysed (the runtime unhides it): its one way on.
        + '    <button class="track-btn" data-action="reanalyze-changed" data-track-id="' + trackId + '"' + hintAttr(strings.reanalyzeChangedHint) + ' hidden>' + escapeHtml(strings.reanalyzeChanged) + '</button>'
        + (spec.referenceButtonHtml ? '    ' + spec.referenceButtonHtml : '')
        // The time offset: its steps live in the track's menu, named in words (a bare … said nothing of time); the
        // value shows only while the track is shifted.
        + '    <details class="track-more"><summary class="track-btn"' + hintAttr(strings.trackMoreHint) + ' aria-label="' + escapeHtml(strings.trackMoreHint) + '">' + escapeHtml(strings.trackMoreHint) + ' ▾</summary><div class="track-more-menu">'
        + '      <button class="track-btn" data-action="offset-up" data-track-id="' + trackId + '"' + hintAttr(strings.hintOffsetUp) + ' aria-label="' + escapeHtml(strings.ariaOffsetUp) + '">▲ ' + escapeHtml(strings.offsetStepUp) + '</button>'
        + '      <button class="track-btn" data-action="offset-down" data-track-id="' + trackId + '"' + hintAttr(strings.hintOffsetDown) + ' aria-label="' + escapeHtml(strings.ariaOffsetDown) + '">▼ ' + escapeHtml(strings.offsetStepDown) + '</button>'
        + '      <button class="track-btn" data-action="offset-edit" data-track-id="' + trackId + '"' + hintAttr(strings.offsetEdit) + '>' + escapeHtml(strings.offsetEdit) + '</button>'
        + '      <button class="track-btn" data-action="offset-reset" data-track-id="' + trackId + '"' + hintAttr(strings.offsetReset) + '>' + escapeHtml(strings.offsetReset) + '</button>'
        // The row's place, as a drag of its ≡ sets it.
        + '      <button class="track-btn" data-action="track-up" data-track-id="' + trackId + '"' + hintAttr(strings.trackUp) + '>' + escapeHtml(strings.trackUp) + '</button>'
        + '      <button class="track-btn" data-action="track-down" data-track-id="' + trackId + '"' + hintAttr(strings.trackDown) + '>' + escapeHtml(strings.trackDown) + '</button>'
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
