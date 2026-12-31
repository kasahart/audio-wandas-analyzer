/** What a ▶ outside the rows plays: a recording of the folder's table, or a line of the comparison. */
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import type { ListenBand } from '../playback/bandAudio';
import type { ListenBandState } from '../playback/listenBand';
import type { createRegionInView } from './regionInView';
import type { createTrackLookup } from './trackLookup';
import type { createTrackSounds } from './trackSounds';

export interface PressedPlayDeps {
    sounds: Pick<ReturnType<typeof createTrackSounds>, 'player' | 'playingFile' | 'globalNorm' | 'playInstead'>;
    tracks: Pick<ReturnType<typeof createTrackLookup>, 'ofFile' | 'indexOf' | 'offsets'>;
    region: Pick<ReturnType<typeof createRegionInView>, 'event' | 'show' | 'hear'>;
    band: Pick<ListenBandState, 'heard' | 'set'>;
    /** The table covers the window: no cursor is seen. */
    tableOpen(): boolean;
    /** The tiles, where there are any: whether they show, and a recording played by its tile or its small picture. */
    tiles(): { shown: boolean; playing(): string | null; play(filePath: string): void; stopSound(): void; playPicture(filePath: string): void } | undefined;
    redraw(): void;
}

export function createPressedPlay(deps: PressedPlayDeps) {
    const { sounds, tracks, region, band } = deps, player = sounds.player;
    /** A line plays its file (every channel of it); `at`: in place of what sounds, from that second of the time the tracks share. */
    function line(key: string, event: { start: number; end: number } | null, fromStart = false, at: number | null = null): void {
        const path = fileOfKey(key), record = tracks.ofFile(path);
        if (!record || record.runtime.hidden) return;
        // Playback keeps to the region (the whole file without one), as in Tracks: the app has the one. A trigger's event is
        // heard over its own stretch, which is no region: the region is as it was, and what plays next keeps to it.
        // Pressed again while it sounds (or its band is being made), a recording or an event stops; an event of the recording sounding is played instead.
        const heard = region.event(), sounding = sounds.playingFile() === path || player.waitingTrackId === record.id;
        const stops = sounding && !(fromStart && heard) && (!event || (heard?.path === path && heard.start === event.start && heard.end === event.end));
        if (!stops && (event || heard)) {
            if (sounding) player.stop(record.id, { keepCursor: true });
            region.show();
            if (event) {
                const moved = tracks.offsets().get(path) ?? 0, index = tracks.indexOf(record.id);
                const start = sounds.globalNorm(index, event.start - moved), end = sounds.globalNorm(index, event.end - moved);
                if (start !== null && end !== null && end > start) region.hear({ path, start: event.start, end: event.end }, { start, end });
            }
        }
        if (fromStart) player.listenFromStart(record.id);
        else if (at !== null && !stops) sounds.playInstead(record.id, at);
        else player.toggle(record.id);
        deps.redraw();
    }
    return {
        line,
        /**
         * A line through a band. Pressed again while the recording plays through that band: it stops (play toggles). Else
         * the band alone becomes what every ▶ plays (what plays stops: listenBand.ts) and the recording starts.
         */
        lineThrough(this: void, key: string, through: ListenBand, fromStart?: boolean): void {
            const heard = band.heard();
            if (!(sounds.playingFile() === fileOfKey(key) && heard?.low === through.low && heard.high === through.high && !heard.without)) band.set(through, false);
            line(key, null, fromStart);
        },
        listed(this: void, filePath: string): void {
            const tiles = deps.tiles();
            // In the tile view a row's ▶ (and Space) plays its tile, without making the recording a track.
            if (tiles?.shown) {
                // A track still playing from before the tiles opened shows ■ on its row: the press stops it.
                const id = player.playingTrackId();
                if (tiles.playing() === null && id !== null && sounds.playingFile() === filePath) player.stop(id, { keepCursor: true });
                else tiles.play(filePath);
                return;
            }
            // Played by its picture, and made a track since: its ■ stops that sound, and starts none.
            if (tiles?.playing() === filePath) { tiles.stopSound(); return; }
            const record = tracks.ofFile(filePath);
            // No track of its own (or hidden): it is only listened to. What is drawn and compared stays as it is (R1).
            if (!record || record.runtime.hidden) { tiles?.playPicture(filePath); return; }
            // Beside the tracks, as the track's own (from the cursor); where no cursor is seen, from the recording's start.
            if (deps.tableOpen()) player.toggleFromStart(record.id); else player.toggle(record.id);
        },
    };
}
