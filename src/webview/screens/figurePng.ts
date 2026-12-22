/**
 * A figure's PNG (第 6 節 書き出し): the spec and range on screen drawn by a Figure of its own off the page, at a fixed
 * size, with a strip above it that names its lines (figure/pngLegend.ts: on the page the legend is beside the canvas).
 * Written only when its picture is of the same data id as the one on screen.
 */
import type { ExportDropReason, FigureAnswers } from '../answers/figureRequests';
import { createFigure, FigureExportDropped, withLegend, type FigureOptions, type FigureSpec, type FigureView, type LegendEntry } from '../figure/index';

export type FigurePng = { status: 'png'; dataId: string; dataUrl: string } | { status: 'changed' | 'none' | 'too-large' | 'failed' };

export interface FigurePngAsk {
    /** The data id of the picture on screen. */
    dataId: string;
    spec: FigureSpec;
    view: FigureView | null;
    /** How the Figure is made, its words, names and colours taken when the export was asked. */
    options: Omit<FigureOptions, 'document' | 'host' | 'requests' | 'size'>;
    size: { width: number; height: number };
    /** The strip's entries for the lines the picture drew (their ids, each once). */
    legend: (lines: readonly string[]) => LegendEntry[];
}

export interface FigurePngs {
    /** `purpose`: a newer export of the same purpose takes an older one's place, which rejects (FigureExportDropped). */
    draw(purpose: string, ask: FigurePngAsk): Promise<FigurePng>;
    /** The screen went away: every export still on its way rejects. */
    drop(): void;
}

export function createFigurePngs(deps: { document: Document; answers: FigureAnswers; place: Parameters<FigureAnswers['figure']>[0] }): FigurePngs {
    const onWay = new Map<string, { drop: (reason: ExportDropReason) => void }>();
    return {
        draw(purpose, { dataId, spec, view, options, size, legend }) {
            // A long computation while it is drawn (spec 4: 書き出し).
            const done = deps.answers.computations.begin();
            const png = createFigure({ ...options, document: deps.document, host: deps.document.createElement('div'), requests: deps.answers.figure(deps.place), size });
            onWay.get(purpose)?.drop('superseded');
            return new Promise((resolve, reject) => {
                const over = (): void => { if (onWay.get(purpose) === own) onWay.delete(purpose); png.dispose(); done(); };
                const own = { drop: (reason: ExportDropReason): void => { over(); reject(new FigureExportDropped(reason)); } };
                onWay.set(purpose, own);
                const finish = (result: FigurePng): void => { over(); resolve(result); };
                png.on('picture', () => {
                    const drawn = png.inspect();
                    if (drawn.failure) { finish({ status: drawn.failure === 'too-large' ? 'too-large' : 'failed' }); return; }
                    // Another data's picture than the one on screen: the answers changed meanwhile, nothing is written.
                    if (drawn.dataId !== dataId) { finish({ status: 'changed' }); return; }
                    const lines = [...new Set(drawn.lanes.flatMap(lane => lane.lines.map(line => line.id)))];
                    finish({ status: 'png', dataId, dataUrl: withLegend(deps.document, png.canvas, legend(lines), size.width).toDataURL('image/png') });
                });
                png.show(spec, view);
            });
        },
        drop() { [...onWay.values()].forEach(own => own.drop('disposed')); },
    };
}
