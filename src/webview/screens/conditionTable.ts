/**
 * What the table under the comparison's spectrum is written from: a row for the base and for each line compared, a value
 * for each band. Every number is the figure service's, read off a Figure drawn on no page (as deltaHeadline.ts does):
 * nothing here computes one. It knows a condition only as a line with recordings, however the condition was made. The
 * table itself is written by its view (runtime/compare/stageTable.ts), and is asked for only while that is open.
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { createFigure, type Figure, type FigureSpec, type FigureTable, type FigureWords } from '../figure/index';

const SIZE = { width: 200, height: 100 };

/** The rows' names, the base's first. */
export interface TableNames { readonly base: string; readonly compare: readonly string[] }

/** The service's columns: a line's values by band. */
export type TableColumns = Extract<FigureTable, { status: 'rows' }>['columns'];

/** Where the table is written. */
export interface ConditionTableView {
    /** A table of so many rows can be had (null: none): whether it is open. */
    offer(rows: number | null): boolean;
    /** New numbers are on their way: the ones before are not of what is shown. */
    busy(): void;
    /** Null: there is none (closed, or the service had none). */
    write(columns: TableColumns | null, names: TableNames): void;
    /** Told when it is opened or closed by hand. */
    onToggle(listener: () => void): void;
}

export interface ConditionTableDeps {
    document: Document;
    place?: string;
    answers: FigureAnswers;
    words: FigureWords;
    view: ConditionTableView;
}

export interface ConditionTable {
    show(spec: FigureSpec, names: TableNames): void;
    hide(): void;
}

export function createConditionTable({ document, place, answers, words, view }: ConditionTableDeps): ConditionTable {
    let figure: Figure | null = null;
    let asked: { spec: FigureSpec; names: TableNames } | null = null;
    /** The spec asked for, and the names last written or on their way. */
    let shown = '', named = '';
    /** Reads the picture's numbers and writes them under the names of now (superseded or let go: a newer one does). */
    const read = (made: Figure): void => {
        const key = shown;
        void made.exportTable().then(table => { if (key === shown && asked) view.write(table.status === 'rows' ? table.columns : null, asked.names); }, () => undefined);
    };
    const make = (): Figure => {
        const made = createFigure({ document, host: document.createElement('div'), requests: answers.figure(place), words, label: '', size: SIZE, keepWhileWaiting: false });
        made.on('picture', () => read(made));
        return made;
    };
    const paint = (): void => {
        const open = view.offer(asked ? asked.names.compare.length + 1 : null);
        if (!asked || !open) {
            figure?.dispose();
            figure = null;
            shown = named = '';
            view.write(null, { base: '', compare: [] });
            return;
        }
        const key = JSON.stringify(asked.spec), names = JSON.stringify(asked.names), renamed = names !== named;
        named = names;
        if (key === shown) {
            // (The same numbers under other names: no new picture comes of them, so they are read again; one on its way is written under these.)
            if (renamed && figure && !figure.inspect().waiting) read(figure);
            return;
        }
        shown = key;
        view.busy();
        figure ??= make();
        figure.show(asked.spec, null);
    };
    view.onToggle(paint);
    return {
        show(spec, names) { asked = { spec, names }; paint(); },
        hide() { if (!asked) return; asked = null; paint(); },
    };
}
