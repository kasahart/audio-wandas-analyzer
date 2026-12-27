/**
 * A tile of the folder table's tile view: one recording's kept picture (python-backend/services/tile_answers.py) as
 * an image lane, drawn by the figure service. The screen draws many of these side by side, so a tile has no axis
 * across and no colour bar of its own; its frequency axis is drawn only where the screen gives it room (the first
 * tile of a row). Every tile names the same extents (the spec's `scaleWith`), and its colour range is of those alone.
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { createPictureFrame, type PictureGestures } from './pictureFrame';
import { createFigure, type Figure, type FigureInspection, type FigureSpec, type FigureTypedAxis, type FigureView, type FigureWords } from '../figure/index';

/** What a tile draws: its kept picture, whether it is calibrated, the extents its colour range is of, and the frequency range it is shown over. */
export interface TilePicture {
    key: string;
    calibrated: boolean;
    /** The extents every tile's colour range is of (their keys, and whether each one's recording is calibrated); none: the picture's own. */
    scaleWith: ReadonlyArray<{ key: string; calibrated: boolean }>;
    /**
     * The frequency range (Hz) every tile on screen is shown over: recordings of other sample rates end elsewhere, and
     * only a row's first tile has an axis, so all are drawn over the one range (R4). null: the picture's own.
     */
    frequency: readonly [number | null, number | null] | null;
    /**
     * The time range (s) every tile is shown over: the screen's one (from each recording's start, the longest one's
     * length, or a range typed for all); null: the tile's own whole length.
     */
    across?: readonly [number | null, number | null] | null;
    /** A colour range typed for the tiles of this tile's level (its unit and reference); null: the shared automatic one. */
    colour?: readonly [number | null, number | null] | null;
}

/** The spec of one tile: an image lane of the kept picture. */
export function tileSpec(picture: TilePicture): FigureSpec {
    const others = picture.scaleWith.filter(other => other.key !== picture.key);
    return {
        lanes: [{ id: 'tile', kind: 'image' as const, lines: [{ id: 'tile', of: { key: picture.key } }], ...(others.length ? { scaleWith: others.map(other => other.key), scaleOwn: false } : {}) }],
        keys: [{ key: picture.key, calibrated: picture.calibrated }, ...others].map(({ key, calibrated }) => ({ key, state: 'usable' as const, version: key, calibrated })),
    };
}

/** The view of one tile: the screen's frequency range, time range and colour range (each where the screen has one). */
export function tileView(picture: TilePicture): FigureView | null {
    const y = picture.frequency ? [picture.frequency[0], picture.frequency[1]] : [null, null];
    const colour = picture.colour ? [picture.colour[0], picture.colour[1]] : null;
    const across = picture.across ? [picture.across[0], picture.across[1]] : null;
    if (!picture.frequency && !colour && !across) return null;
    return { ...(across ? { x: across } : {}), lanes: [{ lane: 'tile', y, ...(colour ? { colour } : {}) }] };
}

/** The room under a picture for its time axis, where it has one (CSS px). */
const ACROSS_ROOM = 30;
/** The room right of a picture with a time axis: its last tick's number is written centred on the picture's end. */
const RIGHT_ROOM = 14;

export interface TileFigureDeps {
    document: Document;
    /** The element the Figure is put in (the tile's own). */
    host: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    /** The recording's name: the canvas's for assistive technology, and what the readout calls the tile. */
    label: string;
    /** The screen's one readout for all tiles (a row of its own, R7). */
    readout?: HTMLElement;
    /** The picture's size (CSS px) and the room left of it for the frequency axis (0: none is drawn). */
    size: { width: number; height: number; axis: number };
    /** With its own time axis under the picture (the larger view); a tile in the grid has none. */
    across?: boolean;
    /** A picture was drawn (`kept`: of the tile's kept picture), or the Figure waits for one. */
    drawn?(kept: boolean): void;
    /** The figure service gave no picture (failed, too large, busy): no picture is on its way any more. */
    failed?(): void;
    /** The service keeps the tile's picture no more (it let it go for room): the screen asks the host for it again. */
    lost?(): void;
    /**
     * A range was set on this tile (its frequency axis's range field, a drag, a double click that resets): the
     * screen's ranges are for all tiles, so the screen takes it and draws every tile with it.
     */
    viewed?(view: FigureView, typed?: FigureTypedAxis): void;
    /** The frame placed, moved and drawn on the tile, as on every spectrogram (pictureFrame.ts); left out: a drag is the box zoom. */
    gestures?: PictureGestures;
    /** What the mouse does here is said, or no longer. */
    hint?(on: boolean): void;
}

export interface TileFigure {
    show(picture: TilePicture): void;
    /** Another size of the picture: the one shown is stretched to it until it is drawn at it. */
    resize(size: { width: number; height: number }): void;
    /** Draws the frame again (it was placed on another tile, moved or taken away). */
    marks(): void;
    inspect(): FigureInspection;
    /** Whether a click that began there (client coordinates) is on the picture drawn: the gestures tell it, with its place. */
    pictureUnder(point: { clientX: number; clientY: number }): boolean;
    dispose(): void;
}

export function createTileFigure(deps: TileFigureDeps): TileFigure {
    const { size } = deps;
    const frame = deps.gestures && createPictureFrame(deps.document, deps.host, deps.gestures, () => 'tile');
    const figure: Figure = createFigure({
        document: deps.document, host: deps.host, requests: deps.answers.figure(), words: deps.words, label: deps.label,
        size: { width: size.axis + size.width + (deps.across ? RIGHT_ROOM : 0), height: size.height + (deps.across ? ACROSS_ROOM : 0) },
        margin: { left: size.axis, right: deps.across ? RIGHT_ROOM : 0, top: 0, bottom: deps.across ? ACROSS_ROOM : 0 }, acrossAxis: deps.across === true, upAxis: size.axis > 0, colourBar: false, keys: false,
        ...(deps.readout ? { readout: deps.readout } : {}),
        // The tile's caption names the recording: nothing is written over the picture; the readout names it.
        laneLabel: () => '',
        lineLabel: () => deps.label,
        // The tiles share one readout: a tile the pointer left is read no more.
        leaveForgets: true,
        ...(deps.hint ? { hint: (where: unknown) => deps.hint?.(!!where) } : {}),
        ...frame?.options,
    });
    frame?.attach(figure);
    let showing: string | null = null;
    figure.on('view', (view, typed) => deps.viewed?.(view, typed));
    figure.on('picture', members => {
        // A picture the service let go (its store's room went to newer ones) is counted out with that reason.
        const gone = members?.shown.excluded.some(item => item.key === showing && (item.reason === 'evicted' || item.reason === 'version'));
        if (gone) deps.lost?.();
        else if (members === null && figure.inspect().failure) deps.failed?.();
        else deps.drawn?.(members !== null);
    });
    return {
        // A tile is not zoomed by itself: its ranges are the screen's, for all tiles.
        show: picture => { showing = picture.key; figure.show(tileSpec(picture), tileView(picture)); },
        resize: ({ width, height }) => figure.resize(size.axis + width + (deps.across ? RIGHT_ROOM : 0), height + (deps.across ? ACROSS_ROOM : 0)),
        marks: () => frame?.paint(),
        inspect: () => figure.inspect(),
        pictureUnder: point => { const under = figure.laneUnder(point); return under !== null && figure.inspect().lanes.some(lane => lane.id === under && !!lane.image); },
        dispose: () => { frame?.detach(); figure.dispose(); },
    };
}
