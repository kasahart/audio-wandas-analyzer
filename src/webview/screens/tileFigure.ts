/**
 * A tile of the folder table's tile view: one recording's kept picture (python-backend/services/tile_answers.py) as
 * an image lane, drawn by the figure service. The screen draws many of these side by side, so a tile has no axis
 * across and no colour bar of its own; its frequency axis is drawn only where the screen gives it room (the first
 * tile of a row). Tiles share one colour range by naming each other's extents (the spec's `scaleWith`).
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { createFigure, type Figure, type FigureInspection, type FigureSpec, type FigureView, type FigureWords } from '../figure/index';

/** What a tile draws: its kept picture, whether it is calibrated, the extents its colour range is shared with, and the frequency range it is shown over. */
export interface TilePicture {
    key: string;
    calibrated: boolean;
    /** The extents of the other tiles on screen (their keys, and whether each one's recording is calibrated); its own is the picture's. */
    scaleWith: ReadonlyArray<{ key: string; calibrated: boolean }>;
    /**
     * The frequency range (Hz) every tile on screen is shown over: recordings of other sample rates end elsewhere, and
     * only a row's first tile has an axis, so all are drawn over the one range (R4). null: the picture's own.
     */
    frequency: readonly [number, number] | null;
}

/** The spec of one tile: an image lane of the kept picture. */
export function tileSpec(picture: TilePicture): FigureSpec {
    const others = picture.scaleWith.filter(other => other.key !== picture.key);
    return {
        lanes: [{ id: 'tile', kind: 'image' as const, lines: [{ id: 'tile', of: { key: picture.key } }], ...(others.length ? { scaleWith: others.map(other => other.key) } : {}) }],
        keys: [{ key: picture.key, calibrated: picture.calibrated }, ...others].map(({ key, calibrated }) => ({ key, state: 'usable' as const, version: key, calibrated })),
    };
}

/** The view of one tile: the screen's frequency range, and its own whole length across. */
export function tileView(picture: TilePicture): FigureView | null {
    return picture.frequency ? { lanes: [{ lane: 'tile', y: [picture.frequency[0], picture.frequency[1]] }] } : null;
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
    /** A picture was drawn (`kept`: of the tile's kept picture), or the Figure waits for one. */
    drawn?(kept: boolean): void;
    /** The service keeps the tile's picture no more (it let it go for room): the screen asks the host for it again. */
    lost?(): void;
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
        margin: { left: size.axis, right: 0, top: 0, bottom: 0 }, acrossAxis: false, upAxis: size.axis > 0, colourBar: false, keys: false, imagePalette: 'viridis',
        ...(deps.readout ? { readout: deps.readout } : {}),
        // The tile's caption names the recording: nothing is written over the picture; the readout names it.
        laneLabel: () => '',
        lineLabel: () => deps.label,
        // The tiles share one readout: a tile the pointer left is read no more.
        leaveForgets: true,
    });
    let showing: string | null = null;
    figure.on('picture', members => {
        // A picture the service let go (its store's room went to newer ones) is counted out with that reason.
        const gone = members?.shown.excluded.some(item => item.key === showing && (item.reason === 'evicted' || item.reason === 'version'));
        if (gone) deps.lost?.(); else deps.drawn?.(members !== null);
    });
    return {
        // Across, the range is the whole picture's: a tile is not zoomed by itself (the screen's ranges are for all tiles).
        show: picture => { showing = picture.key; figure.show(tileSpec(picture), tileView(picture)); },
        inspect: () => figure.inspect(),
        dispose: () => figure.dispose(),
    };
}
