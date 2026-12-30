import type { ChannelSummary } from '../../../shared/analysis/analysisTypes';
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { cutBadgeHtml } from '../common/cutBadge';
import { hintAttr } from '../common/hintFooter';
import { frequencyText } from '../../../shared/utils/numberText';
import { calibrationBadgeHtml, calibrationButtonHtml, channelMetricSummaryHtml, clipBadgeHtml } from './calibrationDecorations';
import type { ClipBadgeStrings } from './calibrationDecorations';
import { trackRowFigureId } from './trackCanvasIds';
import { FOLDER_JOIN } from '../../../shared/dataset/recordingTitles';
import { graphemes } from '../../../shared/utils/graphemes';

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

/** How many of a name's last characters (before its extension) stay in sight in a track's header: the run number. */
const TRACK_NAME_TAIL = 6;

/** A track header's whole file name, however it is drawn (the PNG export labels its rows with it). */
export function trackNameText(name: Element | null | undefined): string {
    return (name?.querySelector('.track-name-full') ?? name)?.textContent?.trim() ?? '';
}

/** A character a name's parts are joined with: a part of a name kept in sight is cut at them where it can be. */
const NAME_SEPARATOR = /^[_\-\s.]$/u;
/** A word longer than this keeps only the characters around where names differ, not its end. */
const PART_REACH = 8;
/** A part kept for a difference that is not near a separator: characters kept before it, and from it on. */
const PART_BEFORE = 2;
const PART_AFTER = 4;
/** A word inside a name (not its last) keeps at least this many of its last characters: room is short. */
const PART_INNER = 4;
/** A gap between kept parts this short is drawn: its ellipsis would take as much room. */
const GAP_DRAWN = 2;

/**
 * The names of the tracks shown, which each header's name is told apart from: made once for all of them, so each name
 * is split into its characters once however many tracks there are (#1218).
 */
export interface ShownNames {
    names: ReadonlySet<string>;
    /** Each name without its extension: its characters, and the names that have it. */
    stems: ReadonlyMap<string, { characters: readonly string[]; names: ReadonlySet<string> }>;
}

export function shownNames(names: readonly string[]): ShownNames {
    const stems = new Map<string, { characters: readonly string[]; names: Set<string> }>();
    for (const name of new Set(names)) {
        const stem = stemOf(name), same = stems.get(stem);
        if (same) same.names.add(name);
        else stems.set(stem, { characters: graphemes(stem), names: new Set([name]) });
    }
    return { names: new Set(names), stems };
}

/** One run of a header's name: kept (always drawn whole) or not (it gives way to an ellipsis first). */
interface NamePart { from: number; to: number; kept: boolean }

/**
 * Which parts of `characters` (a name without its extension) its header keeps in sight, given `others` (the names
 * of the other tracks shown). Alone, or beside only names the same as its own, a name keeps its last TRACK_NAME_TAIL
 * characters: the run number (#841). Beside other names, it keeps, for each other name, the part where the two
 * first differ: so L1_20260901_080000 beside L1_20260902_080000 keeps …0901…, not …080000, which both have (#943),
 * and a set of two microphones by two runs (Mic1_…_run001, Mic2_…_run002) keeps both Mic1 and run001. A kept part is
 * the end of the word (between separators) the difference is in, from the difference on and at least PART_INNER
 * characters of it: 20260901 against 20260902 keeps 0901, Mic1 against Mic2 keeps Mic1. Each part is short, so the
 * parts of a name that differs two ways (a date and a run number) fit the header together.
 */
function nameParts(characters: readonly string[], others: Iterable<readonly string[]>): NamePart[] {
    const length = characters.length;
    const separator = characters.map(character => NAME_SEPARATOR.test(character));
    /** The ways a name was found to differ: another name that differs the same way keeps the same parts. */
    const seen = new Set<number>();
    const keep = new Array<boolean>(length).fill(false);
    const mark = (from: number, to: number): void => { for (let index = Math.max(0, from); index < Math.min(length, to); index++) keep[index] = true; };
    let compared = false;
    for (const other of others) {
        let at = 0;
        while (at < length && at < other.length && characters[at] === other[at]) at++;
        if (at === length && other.length === length) continue;
        compared = true;
        let back = 0;
        while (back < length && back < other.length && characters[length - 1 - back] === other[other.length - 1 - back]) back++;
        // A name the other one starts with differs where it ends: its last word is what tells it.
        if (at >= length) at = length - 1;
        // Where this name has a separator, the difference is in a word next to it: the word after it when the other
        // name ends there (…_080000_filtered against …_080000), the word before it when the other one goes on with that
        // word (Mic1_ against Mic10_), and the word before it with the separator when the other one has another
        // separator there (L1_… against L1-…).
        const ended = at >= other.length, otherSeparator = separator[at] && !ended && NAME_SEPARATOR.test(other[at]);
        const way = (at * (length + 1) + back) * 3 + (ended ? 2 : otherSeparator ? 1 : 0);
        if (seen.has(way)) continue;
        seen.add(way);
        let withSeparator = false;
        if (separator[at]) {
            if (ended) { while (at < length - 1 && separator[at]) at++; }
            else if (at > 0) { withSeparator = otherSeparator; at--; }
        }
        // The word the difference is in, between separators (or the name's ends).
        let to = at + 1;
        while (to < length && !separator[to]) to++;
        let from = at;
        while (from > 0 && !separator[from - 1]) from--;
        // A long word (MicFrontLeft20260901080000) keeps only the characters around the difference, inside the word.
        // Another keeps its end from the difference on, at least PART_INNER characters of it (TRACK_NAME_TAIL for the
        // name's last word, the run number): the day of a date (0901), the month and day (0801) where the month differs.
        if (to - from > PART_REACH) mark(Math.max(from, at - PART_BEFORE), Math.min(to, at + PART_AFTER));
        else mark(Math.max(from, Math.min(at, to - (to === length ? TRACK_NAME_TAIL : PART_INNER))), to);
        if (withSeparator) mark(at + 1, at + 2);
        // Where the two differ last, after the first difference's word (a speed and a date: fan_1500rpm_20260901
        // against fan_3000rpm_20260914): that word's part too, or the date would give way and the two read alike.
        let last = length - 1 - back;
        while (last > to && separator[last]) last--;
        if (last > to) {
            let lastTo = last + 1;
            while (lastTo < length && !separator[lastTo]) lastTo++;
            let lastFrom = last;
            while (lastFrom > 0 && !separator[lastFrom - 1]) lastFrom--;
            if (lastTo - lastFrom > PART_REACH) mark(Math.max(lastFrom, last - PART_BEFORE), Math.min(lastTo, last + PART_AFTER));
            else mark(Math.max(lastFrom, Math.min(last, lastTo - (lastTo === length ? TRACK_NAME_TAIL : PART_INNER))), lastTo);
        }
    }
    // A name with its folder (line-A / fan-01) is told by the folder; its own end, the run number, stays too.
    if (!compared || characters.join('').includes(FOLDER_JOIN)) mark(length - TRACK_NAME_TAIL, length);
    const parts: NamePart[] = [];
    for (let index = 0; index < length; index++) {
        const last = parts.at(-1);
        if (last && last.kept === keep[index]) last.to = index + 1;
        else parts.push({ from: index, to: index + 1, kept: keep[index] });
    }
    // A short gap between two kept parts is drawn: its ellipsis would take as much room. At a name's start or end,
    // where an ellipsis says that more of it is there, only a single character is.
    const joined: NamePart[] = [];
    parts.forEach((part, index) => {
        const last = joined.at(-1);
        const inside = index > 0 && index < parts.length - 1;
        if (!part.kept && part.to - part.from <= (inside ? GAP_DRAWN : 1)) part.kept = true;
        if (last && last.kept && part.kept) last.to = part.to;
        else joined.push(part);
    });
    return joined;
}

/** A name drawn whole beside other names is at most this wide, in drawnWidth's units: what the header surely holds. */
const WHOLE_BESIDE_OTHERS = 12;
/** A character that is drawn about twice as wide as a Latin one (a CJK ideograph, kana, hangul, a full-width form). */
const WIDE_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\uFF01-\uFF60\uFFE0-\uFFE6]/u;
/** How wide `characters` are drawn, about: a Latin character is 1, a wide one 2. */
function drawnWidth(characters: readonly string[]): number {
    return characters.reduce((width, character) => width + (WIDE_CHARACTER.test(character) ? 2 : 1), 0);
}

function stemOf(fileName: string): string {
    const dot = fileName.lastIndexOf('.');
    return dot > 0 ? fileName.slice(0, dot) : fileName;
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
    const stem = stemOf(fileName);
    const extension = fileName.slice(stem.length);
    // Counted in characters as seen (graphemes), so a cut never splits a surrogate pair or a base from its
    // combining mark (a macOS name in NFD: カ + ゙): the runs are separate boxes that would not join again.
    const own = shown.stems.get(stem);
    const characters = own?.characters ?? graphemes(stem);
    // Files that differ only in their extension (a recording and its .wdf) are told by it: it is drawn, kept, after
    // the name (with the name's end when no other name shown has another stem). Names are compared without it.
    const besides = (names: ReadonlySet<string>): boolean => names.size > (names.has(fileName) ? 1 : 0);
    const byExtension = !!own && besides(own.names);
    const parts = nameParts(characters, [...shown.stems.values()].map(other => other.characters));
    const runs = parts.map(part => ({ text: characters.slice(part.from, part.to).join(''), kept: part.kept }));
    if (byExtension) {
        const last = runs.at(-1);
        if (last?.kept) last.text += extension;
        else runs.push({ text: extension, kept: true });
    }
    // A name a little longer than the run number is one box, which gives way at its end. Beside other names, only
    // one short enough to be drawn whole, extension and all: a longer or wider one (前方マイク_001 beside
    // 後方マイク_002) is drawn in parts, so the part that tells it from them is not what gives way.
    const whole = besides(shown.names)
        ? runs.every(run => run.kept) && drawnWidth(graphemes(fileName)) <= WHOLE_BESIDE_OTHERS
        : characters.length <= TRACK_NAME_TAIL + 4;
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
