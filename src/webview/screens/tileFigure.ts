/**
 * A tile of the folder table's tile view: one recording's kept picture (python-backend/services/tile_answers.py) as
 * an image lane, drawn by the figure service. The screen draws many of these side by side, so a tile has no axis
 * across and no colour bar of its own; its frequency axis is drawn only where the screen gives it room (the first
 * tile of a row). Tiles share one colour range by naming each other's extents (the spec's `scaleWith`).
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { createFigure, type Figure, type FigureInspection, type FigureSpec, type FigureWords } from '../figure/index';

/** What a tile draws: its kept picture, whether it is calibrated, and the extents its colour range is shared with. */
export interface TilePicture {
    key: string;
    calibrated: boolean;
    /** The extents of the other tiles on screen (their keys); its own is the picture's. */
    scaleWith: readonly string[];
}

/** The spec of one tile: an image lane of the kept picture. */
export function tileSpec(picture: TilePicture): FigureSpec {
    const others = picture.scaleWith.filter(key => key !== picture.key);
    return {
        lanes: [{ id: 'tile', kind: 'image' as const, lines: [{ id: 'tile', of: { key: picture.key } }], ...(others.length ? { scaleWith: [...others] } : {}) }],
        keys: [picture.key, ...others].map(key => ({ key, state: 'usable' as const, version: key, calibrated: picture.calibrated })),
    };
}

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
    /** A picture was drawn (or none could be). */
    drawn?(): void;
}

export interface TileFigure {
    show(picture: TilePicture): void;
    inspect(): FigureInspection;
    dispose(): void;
}

export function createTileFigure(deps: TileFigureDeps): TileFigure {
    const { size } = deps;
    const figure: Figure = createFigure({
        document: deps.document, host: deps.host, requests: deps.answers.figure(), words: deps.words, label: deps.label,
        size: { width: size.axis + size.width, height: size.height },
        margin: { left: size.axis, right: 0, top: 0, bottom: 0 }, acrossAxis: false, upAxis: size.axis > 0, colourBar: false, imagePalette: 'viridis',
        ...(deps.readout ? { readout: deps.readout } : {}),
        // The tile's caption names the recording: nothing is written over the picture; the readout names it.
        laneLabel: () => '',
        lineLabel: () => deps.label,
        // The tiles share one readout: a tile the pointer left is read no more.
        leaveForgets: true,
    });
    figure.on('picture', () => deps.drawn?.());
    return {
        // The range is the whole picture's: a tile is not zoomed by itself (the screen's ranges are for all tiles).
        show: picture => figure.show(tileSpec(picture), null),
        inspect: () => figure.inspect(),
        dispose: () => figure.dispose(),
    };
}
