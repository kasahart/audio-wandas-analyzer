/**
 * The tracks' sound on the page: the player (playbackController.ts) joined to the tracks' <audio> elements, the time
 * they share and the band listened through, and what shows it: each row's ▶ and ■, the bottom bar and the row of the
 * folder's table that plays.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { audioById, buttonMatching } from '../common/domAdapter';
import type { ComparisonTrackState, TrackId } from '../common/types';
import type { TrackStore } from './trackStore';
import { createAudioFader } from '../playback/audioFade';
import { heardBandText, type BandAudio } from '../playback/bandAudio';
import type { ListenBandState } from '../playback/listenBand';
import { createTrackTimeMapping, endMargin, globalNormFromTrackTime, type TrackTimeMapping } from '../playback/playback';
import { PlaybackController, type PlaybackControllerDeps } from '../playback/playbackController';
import { createPlaybackDisplay } from '../playback/playbackDisplay';
import { replaceTrackAudio, retireAudio } from '../playback/trackAudioHost';

/** What the player asks of the page beside the tracks themselves. */
type PlayerPage = Pick<PlaybackControllerDeps, 'loopRegion' | 'cursorNorm' | 'loopPlace' | 'moveCursor' | 'centerOn' | 'invalidateSpectrumRequests' | 'scheduleRender' | 'refreshSpectrum' | 'requestAnimationFrame' | 'cancelAnimationFrame' | 'holdsLoop'>;

export interface TrackSoundsDeps extends PlayerPage {
    document: Document;
    strings: Pick<UiStrings, 'listenBandFailed' | 'bandWithout' | 'nothingInFrame' | 'nothingAtThisTime' | 'littleAtThisTime' | 'playbackTimePrefix'>;
    trackStore: Pick<TrackStore, 'activeIds' | 'get' | 'require' | 'idAtProtocolIndex' | 'protocolIndexForId' | 'globalSpan'>;
    /** A track's recording, also of one just taken off. */
    resultAt(index: number): ComparisonTrackState | undefined;
    /** Through the band picked on the cursor spectrum: the stretch made by wandas in the backend (bandAudio.ts). */
    bandAudio: Pick<BandAudio, 'clip'>;
    band(): Pick<ListenBandState, 'heard' | 'heardOn' | 'sounding'>;
    /** The page's region (s) every recording is heard in; none while it is switched off, or an event is heard. */
    region(): { start: number; end: number } | null;
    /** A tile's sound, which is no track's: one sounds at a time. */
    tile(): { playing(): string | null; soundingAt(): number | null; placeAt(): number | null; stopSound(): void } | undefined;
    /** How far a recording is moved on the tracks' shared time (s). */
    offsetOf(filePath: string): number;
    /** Said beside the control pressed; a failure is said by the host too. */
    say(text: string): void;
    failed(text: string): void;
    /** The bottom bar follows. */
    syncBar(): void;
    /** Another file plays, or none: the folder's table draws its ■. */
    fileChanged(): void;
}

export function createTrackSounds(deps: TrackSoundsDeps) {
    const { document, strings, trackStore } = deps;
    const fader = createAudioFader();
    const audio = (index: number): HTMLAudioElement | null => audioById(document, 'track-audio-' + index);
    const offsetAt = (index: number): number => {
        const id = trackStore.idAtProtocolIndex(index);
        if (id === null) throw new Error('Invalid track protocol index: ' + index);
        return trackStore.require(id).runtime.offsetSeconds;
    };
    function timeMapping(index: number): TrackTimeMapping | null {
        const result = deps.resultAt(index);
        if (!result) return null;
        const span = trackStore.globalSpan();
        return createTrackTimeMapping(result.durationSeconds || 0, offsetAt(index), { startSeconds: span.startSec, spanSeconds: span.spanSec });
    }
    /** A time of a track's file (s) as a place on the time all tracks share. */
    function globalNorm(index: number, seconds: number): number | null {
        const mapping = timeMapping(index);
        return mapping ? globalNormFromTrackTime(mapping, seconds) : null;
    }
    const writeTime = createPlaybackDisplay(document, strings.playbackTimePrefix || '▶');
    /** Where the track is; a paused one keeps it, for when a tile that sounds meanwhile is quiet again. */
    let trackTime: number | null = null;
    /** The bar's position is of the recording its ■ stops: a tile's while one plays, else the track's. */
    function showTime(this: void): void {
        const tile = deps.tile();
        writeTime(tile && tile.playing() !== null ? tile.soundingAt() : trackTime);
    }
    const player: PlaybackController = new PlaybackController({
        loopRegion: () => deps.loopRegion(),
        cursorNorm: () => deps.cursorNorm(),
        loopPlace: () => deps.loopPlace?.() ?? null,
        moveCursor: (norm, playing) => deps.moveCursor(norm, playing),
        centerOn: norm => deps.centerOn(norm),
        invalidateSpectrumRequests: () => deps.invalidateSpectrumRequests(),
        scheduleRender: () => deps.scheduleRender(),
        refreshSpectrum: mode => deps.refreshSpectrum(mode),
        requestAnimationFrame: callback => deps.requestAnimationFrame(callback),
        cancelAnimationFrame: id => deps.cancelAnimationFrame(id),
        holdsLoop: () => deps.holdsLoop?.() ?? false,
        fader,
        audioFor: audio,
        indexOf: trackId => trackStore.protocolIndexForId(trackId),
        requireIndex(trackId) {
            const index = trackStore.protocolIndexForId(trackId);
            if (index === null) throw new Error('Inactive TrackId: ' + trackId);
            return index;
        },
        timeMapping,
        globalNormAt: globalNorm,
        durationSeconds: index => deps.resultAt(index)?.durationSeconds || 0,
        showTime(seconds) { trackTime = seconds; showTime(); },
        syncLoopBadge: () => deps.syncBar(),
        bandClip(index, startNorm, endNorm) {
            const result = deps.resultAt(index), band = result && deps.band().heardOn(result.filePath);
            return band ? deps.bandAudio.clip({ filePath: result.filePath, sourceVersion: result.sourceVersion, startNorm, endNorm, band }) : null;
        },
        outsideRegion(index) {
            const result = deps.resultAt(index), region = deps.region();
            if (!result || !region) return false;
            // (The pressed track's own offset: one file may be two tracks. A length not known refuses nothing.)
            const start = offsetAt(index), seconds = result.durationSeconds;
            if (!seconds) return false;
            if (region.end > start && region.start < start + seconds - endMargin(seconds)) return false;
            deps.say(strings.nothingInFrame.replace('{name}', () => result.fileName));
            return true;
        },
        notThere(index, short) { deps.say((short ? strings.littleAtThisTime : strings.nothingAtThisTime).replace('{name}', () => deps.resultAt(index)?.fileName ?? '')); },
        bandState(now, _trackId, why) {
            deps.band().sounding(now === null ? null : { state: now, ...(why !== undefined ? { why } : {}) });
            deps.syncBar();
            syncButtons();
            deps.scheduleRender();
            const band = deps.band().heard();
            if (now === 'failed' && band) deps.failed(strings.listenBandFailed.replace('{band}', () => heardBandText(band, strings.bandWithout)).replace('{why}', () => why ?? ''));
        },
    });
    player.onChange(change => {
        if (change !== 'playback') { deps.syncBar(); return; }
        // A track plays: a tile's sound stops.
        if (player.isRunning()) deps.tile()?.stopSound();
        syncButtons();
    });
    /** The file of the track that plays. */
    function playingFile(): string | null {
        const id = player.playingTrackId();
        return id === null ? null : trackStore.require(id).result.filePath ?? null;
    }
    const soundingFile = (): string | null => deps.tile()?.playing() ?? playingFile();
    /** The file the folder's table last drew as playing (its row's ■). */
    let shownFile: string | null = null;
    function syncFile(): void {
        const now = soundingFile();
        showTime();
        if (now !== shownFile) {
            shownFile = now;
            deps.fileChanged();
        }
        deps.syncBar();
    }
    function syncButtons(): void {
        for (const trackId of trackStore.activeIds()) {
            const button = (action: string): HTMLButtonElement | null => buttonMatching(document, `[data-action="${action}"][data-track-id="${trackId}"]`);
            const play = button('toggle-playback'), stop = button('stop-playback');
            const active = player.isActive(trackId), playing = active && player.isRunning(), waits = player.waitingTrackId === trackId;
            if (play) {
                // A press waiting for the frame's sound (made by the backend) says so.
                play.textContent = playing ? '⏸' : waits ? '…' : '▶';
                play.classList.toggle('is-playing', playing);
            }
            // A sound being made is stopped by it too.
            if (stop) stop.disabled = !active && !waits;
        }
        syncFile();
    }
    /** Where what sounds is on the time all tracks share (s), a tile's sound too; null: nothing sounds, or it has no place yet. */
    function sharedTime(): number | null {
        const tile = deps.tile(), file = tile?.playing() ?? null;
        if (tile && file !== null) { const at = tile.placeAt(); return at === null ? null : at + deps.offsetOf(file); }
        const norm = player.soundingAt(), span = trackStore.globalSpan();
        return norm === null ? null : span.startSec + norm * span.spanSec;
    }
    /** Whether what sounds is heard yet, and not only being read or made (a track not analysed yet sounds without a place). */
    function begun(): boolean {
        const tile = deps.tile();
        return tile && tile.playing() !== null ? tile.placeAt() !== null : player.isRunning();
    }
    /** The track is heard in place of what sounds, from the second `at` of the shared time. */
    function playInstead(trackId: TrackId, at: number): void {
        const index = trackStore.protocolIndexForId(trackId), norm = index === null ? null : globalNorm(index, at - offsetAt(index));
        deps.tile()?.stopSound();
        if (norm === null) player.toggle(trackId); else player.playInstead(trackId, norm);
    }
    /** The page's <audio> elements report to the player. */
    function attach(): void {
        for (const trackId of trackStore.activeIds()) {
            const element = audio(trackStore.require(trackId).protocolIndex);
            if (element) player.attachAudio(element, trackId);
        }
    }
    return {
        player, globalNorm, playingFile, soundingFile, sharedTime, begun, playInstead, syncButtons, attach,
        /** The track that sounds, or whose sound is being made. */
        sounding: (): TrackId | null => player.playingTrackId() ?? player.waitingTrackId,
        /** The file playing changed, a tile's or a track's. */
        syncFile,
        /** A tile's sound went on. */
        showTime,
        /** A track taken off: what it plays stops, and its element goes once it has faded out. */
        release(trackId: TrackId, index: number): void {
            if (trackId === player.trackId || trackId === player.waitingTrackId) player.stop(trackId);
            const element = audio(index);
            if (element) retireAudio(element, fader);
        },
        /** New results came: a track gone plays no more. */
        letGoneStop(): void { if (player.trackId && !trackStore.get(player.trackId)?.active) player.clear(); },
        /** The tracks stand in another order: every element is made again (`html`). */
        replaceAll(html: () => string): void {
            player.clear();
            const host = document.getElementById('audio-host');
            if (!host) return;
            replaceTrackAudio(document, host, html(), fader);
            attach();
        },
        contextState: () => fader.contextState(),
    };
}
