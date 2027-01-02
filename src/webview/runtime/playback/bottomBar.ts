/**
 * What the bar of controls at the bottom (common/bottomControls.ts) shows and does. It shows what the screens hold and
 * hands its presses to them: nothing plays, loops or has a role by the bar alone.
 */
import { createAtHand } from './atHand';
import { frequencyText, secondsText } from '../../../shared/utils/numberText';
import type { UiStrings } from '../../../shared/i18n/strings';
import { isCondition } from '../../../shared/dataset/conditions';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import type { ComparisonState } from '../../state/comparison';
import type { BottomControlsAction, BottomControlsState, Stretch, StretchKind } from '../common/bottomControls';
import type { LayoutSettings } from '../common/layoutSettings';
import type { Nearest } from '../common/nearest';
import type { LoopRegion, TrackId } from '../common/types';
import { bandText } from './bandAudio';
import type { ListenBandState } from './listenBand';
import type { PlaybackController } from './playbackController';

/** A track as the bar needs it. */
interface BarTrack { id: TrackId; result: { filePath: string; error?: unknown }; runtime: { hidden: boolean } }

export interface BottomBarDeps {
    document: Document;
    strings: UiStrings;
    /** Says a line where a press could not do what it names: to screen readers and in the hint footer. */
    say(text: string): void;
    /** The arrangement on screen (arrangeSwitch.ts names them). */
    arrangement(): string;
    playback: Pick<PlaybackController, 'trackId' | 'waitingTrackId' | 'follow' | 'isActive' | 'toggle' | 'stop' | 'heardChanged'>;
    band: Pick<ListenBandState, 'now' | 'set' | 'making' | 'off' | 'listenThrough' | 'without' | 'listenWithout'>;
    /** The region's switch (regionInView.ts). */
    region: { off(): boolean; listenThrough(on: boolean): void };
    comparison: Pick<ComparisonState, 'slots' | 'region' | 'setRegion' | 'regionTakenAway'>;
    layout: Pick<LayoutSettings, 'touchPlays' | 'setTouchPlays'>;
    tracks: { readonly displayOrder: readonly TrackId[]; require(id: TrackId): BarTrack; activeIds(): readonly TrackId[]; globalSpan(): { startSec: number; spanSec: number } };
    recordOf(filePath: string): BarTrack | undefined;
    entry: {
        isListed(): boolean; under: { shown(): boolean }; roleNames(): readonly (string | null | undefined)[]; baseCondition(): string | null; /** The median that is the base, and whether the user chose it. */ baseMedian(): { name: string; chosen: boolean } | null; fileTitle(filePath: string): string; playTarget(hand: string | null): string | null; playPicked(hand: string | null): boolean;
        pickedLine(): string | null; pickHidden(): boolean; setTrackRole(filePath: string, slot: number): void;
    };
    /** A recording of the list, or a track, is heard as its own ▶ does it (tracks/pressedPlay.ts listed); whether the list has it. */
    play(filePath: string): void;
    inList(filePath: string): boolean;
    /** The comparison, once it is made; the tiles, where the page has them. */
    compare(): { hasRegion(): boolean; playTarget(): string | null; play(line?: string, at?: number | null): boolean } | null;
    /** What is heard for the median that is the base, compared with this line, and a press for it (compare/nearestRecording.ts). */
    nearest: { now(place: 'bar', compared: string | null): Nearest; none(place: 'bar'): void; press(place: 'bar', compared: string | null, byGroup: undefined, allowed: undefined, at: number | null): void };
    tiles: { playing(): string | null; stopSound(): void; chains(): boolean; setChain(on: boolean): void; playSlot(slot: number, at: number | null): void; heardChanged(): void } | undefined;
    /** The recording that sounds as a track, the track that does or waits to, and the event heard alone. */
    playingPath(): string | null;
    sounding(): TrackId | null;
    /** Where what sounds is on the time all tracks share (s; null: nothing sounds), and a track heard in its place from there. */
    sharedTime(): number | null;
    playInstead(trackId: TrackId, at: number): void;
    eventHeard(): { path: string; start: number; end: number } | null;
    /** The recording chosen, on every screen; another is. */
    chosen(): string | null;
    choose(filePath: string, line: string): void;
    showTrack(filePath: string): void;
    /** The loop playback goes round: none while the region is switched off. */
    loop(): LoopRegion | null;
    /** The region or the band was switched on or off: the pictures show it. */
    heardChanged(): void;
    toggleFollow(): void;
    /** The highest frequency any track has (Hz). */
    topFrequency(): number;
    redraw(): void;
}

export function createBottomBar(deps: BottomBarDeps) {
    const { strings, playback, band, region, comparison, layout, tracks: trackStore, entry, tiles } = deps;
    /** The line the base is measured against: the one Compare compares now, else the first compared. */
    const comparedNow = (): string | null => deps.compare()?.playTarget() ?? comparison.slots().slice(1).find(key => key && !isCondition(key)) ?? null;
    /** The median the user chose as the base, in the bar: its name, and the recording heard for it. */
    function medianRole(name: string, playing: string | null): BottomControlsState['roles'][number] {
        const near = deps.nearest.now('bar', comparedNow());
        return { name, playing: near.state === 'ready' && near.file === playing, median: 'chosen', near };
    }
    function state(): BottomControlsState {
        const heard = band.now();
        const stop = deps.arrangement();
        const tilePlaying = tiles?.playing() ?? null;
        const playing = tilePlaying ?? deps.playingPath();
        const lines = [comparison.slots()[0] ?? entry.baseCondition(), ...comparison.slots().slice(1)];
        const names = entry.roleNames(), median = entry.baseMedian();
        if (lines[0] || !median?.chosen) deps.nearest.none('bar');
        const placed = comparison.region();
        const event = deps.eventHeard();
        return {
            shown: entry.isListed() || trackStore.activeIds().length > 0,
            playing: playing !== null,
            waiting: playback.waitingTrackId !== null,
            loop: stop === 'compare' ? !!deps.compare()?.hasRegion() && !region.off() : !!deps.loop(),
            follow: playback.follow,
            loopRefused: stop === 'tiles' ? strings.playModeTiles : stop === 'compare' ? strings.playModeCompare : null,
            touchPlays: layout.touchPlays,
            roles: lines.map((line, slot) => (line ? { name: names[slot] ?? '', playing: playing !== null && playing === fileOfKey(line) } : slot !== 0 || median === null ? null : median.chosen ? medianRole(median.name, playing) : { name: median.name, playing: false, median: 'taken' as const })),
            chain: (stop === 'tiles' || (stop === 'distribution' && entry.under.shown())) && tiles ? tiles.chains() : null,
            region: placed && { from: placed.start, to: placed.end },
            band: heard && { from: heard.low, to: heard.high },
            through: { region: !region.off(), band: !band.off() },
            without: band.without(),
            event: event && playing === event.path ? { from: event.start, to: event.end } : null,
            bandSaid: heard && { text: bandText(heard), making: band.making() },
            at: atHandPath(playing),
            earliest: trackStore.activeIds().length ? trackStore.globalSpan().startSec : 0,
            held: playback.waitingTrackId !== null || (playback.trackId !== null && playback.isActive(playback.trackId)),
        };
    }
    const shown = (id: TrackId): boolean => { const record = trackStore.require(id); return !record.runtime.hidden && !record.result.error; };
    const shownTrack = (filePath: string): boolean => { const record = deps.recordOf(filePath); return !!record && shown(record.id); };
    const hand = createAtHand({
        sounding: () => { const waits = playback.waitingTrackId; return tiles?.playing() ?? deps.playingPath() ?? (waits === null || !trackStore.activeIds().includes(waits) ? null : trackStore.require(waits).result.filePath ?? null); },
        isTrack: shownTrack, playable: filePath => shownTrack(filePath) || deps.inList(filePath),
    });
    /** With nothing heard or chosen yet, the track ▶ plays among the tracks: the one played last, else the first; never one that is hidden or could not be read. */
    function trackAtHand(): TrackId | undefined {
        return playback.trackId !== null && shown(playback.trackId) ? playback.trackId : trackStore.displayOrder.find(shown);
    }
    /** Stops the tile or the track that sounds or waits to; false: none does. */
    function stopWhatSounds(): boolean {
        if (tiles && tiles.playing() !== null) { tiles.stopSound(); return true; }
        const running = deps.sounding();
        if (running !== null) playback.toggle(running);
        return running !== null;
    }
    /** The name of the recording the bar's ▶ is of: the one that sounds, else the one playAtHand would play. */
    function atHandPath(playing: string | null): string | null {
        const stop = deps.arrangement(), file = hand.file();
        const trackId = stop === 'tracks' && playing === null ? trackAtHand() : undefined;
        const filePath = playing ?? (stop !== 'compare' && stop !== 'tracks' ? entry.playTarget(file) : file ?? (stop === 'compare' ? deps.compare()?.playTarget() ?? null : trackId ? trackStore.require(trackId).result.filePath ?? null : null));
        return filePath === null ? null : entry.fileTitle(fileOfKey(filePath));
    }
    /**
     * ▶ / ■ of the bar, and Space: what sounds stops; else the recording heard last, or chosen since, plays. Before any
     * was: what the arrangement has at hand (the picked row or tile, the first track, the recording compared).
     */
    function playAtHand() {
        const file = hand.file();
        if (stopWhatSounds()) return;
        const stop = deps.arrangement();
        if (stop !== 'compare' && stop !== 'tracks') { if (!entry.playPicked(file)) deps.say(strings.playBarNothing); return; }
        if (file !== null) { deps.play(file); return; }
        if (stop === 'compare') { if (!deps.compare()?.play()) deps.say(strings.playBarNothing); return; }
        const trackId = trackAtHand();
        if (trackId) playback.toggle(trackId); else deps.say(strings.playBarNothing);
    }
    /** The region or the band as typed under Details: what a drag on a track or a spectrum sets, kept within the recordings read. */
    function stretchTyped(of: StretchKind, ends: Stretch | null) {
        if (of === 'region') {
            const { startSec, spanSec } = trackStore.globalSpan(), last = trackStore.activeIds().length ? startSec + spanSec : Infinity;
            if (ends && ends.from >= last) { deps.say(strings.typedOutside.replace('{end}', () => secondsText(last))); return; }
            comparison.setRegion(ends && { start: ends.from, end: Math.min(ends.to, last) });
            // (The region there was, set again, is listened through.)
            if (region.off()) switchTo(true, ['region']);
        } else {
            const top = deps.topFrequency() || Infinity;
            if (ends && ends.from >= top) { deps.say(strings.typedOutside.replace('{end}', () => frequencyText(top))); return; }
            band.set(ends && { low: ends.from, high: Math.min(ends.to, top) });
        }
        deps.redraw();
    }
    /** The region and the band placed are listened through or not (each as asked), and stay placed. */
    function switchTo(on: boolean, parts: readonly StretchKind[]) {
        if (parts.includes('region')) region.listenThrough(on);
        if (parts.includes('band')) band.listenThrough(on);
        goesOn();
    }
    /** What is listened to has changed: what plays goes on with it from the same place, and the pictures show it. */
    function goesOn() {
        playback.heardChanged();
        tiles?.heardChanged();
        deps.heardChanged();
    }
    /** The key A: with any of the two listened through, neither is; else both are again. */
    function flip() {
        const placed = { region: !!comparison.region(), band: !!band.now() };
        if (!placed.region && !placed.band) { deps.say(strings.listenSwitchNothing); return; }
        switchTo(!((placed.region && !region.off()) || (placed.band && !band.off())), ['region', 'band']);
    }
    function act(action: BottomControlsAction) {
        if (action.kind === 'play') playAtHand();
        else if (action.kind === 'touch') layout.setTouchPlays(!layout.touchPlays);
        else if (action.kind === 'chain') tiles?.setChain(action.on);
        else if (action.kind === 'stretch') stretchTyped(action.of, action.ends);
        else if (action.kind === 'through') switchTo(action.on, [action.of]);
        else if (action.kind === 'without') { band.listenWithout(action.on); goesOn(); }
        else if (action.kind === 'flip') flip();
        else if (action.kind === 'stop-back') { const held = playback.waitingTrackId ?? playback.trackId; if (held !== null) playback.stop(held); }
        else if (action.kind === 'mode') {
            const refused = state().loopRefused;
            if (action.mode === 'follow') deps.toggleFollow();
            else if (refused) deps.say(refused);
            else if (action.mode === 'through') { if (deps.loop()) switchTo(false, ['region']); }
            else if (region.off()) switchTo(true, ['region']);
            else if (!deps.loop()) {
                const before = comparison.regionTakenAway();
                if (before) { comparison.setRegion(before); deps.redraw(); }
                if (!deps.loop()) deps.say(strings.playModeNoLoop);
            }
        } else roleAtHand(action.slot);
    }
    /**
     * A role's chip. A filled one goes to its recording, and where a press on a recording plays ("touch plays" on) it
     * plays it: in Tracks and Compare after going to it, among the tiles in place of going. While another recording
     * sounds, it goes on in its place from the same time, for one moment of both to be compared by ear; the one that
     * sounds stops. An empty one gives the role to the recording chosen. A median the user chose as the base is no empty
     * role: it stays the base, and what is compared with it stays (#1555); the recording nearest to it plays (#1561).
     */
    function roleAtHand(slot: number) {
        const line = comparison.slots()[slot] ?? (slot === 0 ? entry.baseCondition() : null);
        // (A condition is gone to in the list, where its recordings are heard one at a time.)
        if (line && isCondition(line)) { deps.choose(line, line); return; }
        const median = line || slot !== 0 ? null : entry.baseMedian();
        if (median?.chosen) { deps.nearest.press('bar', comparedNow(), undefined, undefined, deps.sharedTime()); return; }
        if (!line) {
            // (Picked in the folder and hidden by a filter since, no row says it is chosen: it is given no role.)
            const chosen = entry.pickedLine() ?? (entry.pickHidden() ? null : deps.chosen() ?? (playback.trackId !== null ? trackStore.require(playback.trackId).result.filePath : null));
            if (!chosen) { deps.say(strings.roleBarNoChosen); return; }
            entry.setTrackRole(chosen, slot);
            // As a role given in the table: Compare draws the recordings that are tracks.
            deps.showTrack(fileOfKey(chosen));
            deps.redraw();
            return;
        }
        const filePath = fileOfKey(line);
        const stop = deps.arrangement();
        const at = deps.sharedTime(), sounds = (tiles?.playing() ?? deps.playingPath()) === filePath;
        // Among the tiles a role is listened to where the person is: the picked tile and the scroll stay.
        if (stop === 'tiles' && layout.touchPlays) { if (!sounds || !stopWhatSounds()) tiles?.playSlot(slot, at); return; }
        deps.choose(filePath, line);
        const record = deps.recordOf(filePath);
        if (stop === 'tracks' && record) deps.document.querySelector('.track-row[data-track-id="' + record.id + '"]')?.scrollIntoView({ block: 'nearest' });
        if (!layout.touchPlays || (stop !== 'compare' && stop !== 'tracks')) return;
        if (sounds && stopWhatSounds()) return;
        if (stop === 'compare') deps.compare()?.play(line, at);
        else if (record && !record.runtime.hidden) {
            if (at === null || playback.waitingTrackId === record.id) playback.toggle(record.id); else deps.playInstead(record.id, at);
        }
    }

    return { state, act, playAtHand, chose: hand.chose, stopWhatSounds };
}

export type BottomBar = ReturnType<typeof createBottomBar>;
