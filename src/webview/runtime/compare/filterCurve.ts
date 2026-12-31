/**
 * The curve of the filter whose settings are open, over the comparison's spectra (#1435): how much of each frequency
 * the filter lets through, with a handle at each cutoff. A layer over the plots as a finding's marks are
 * (screens/markedPlace.ts): the PNG and the CSV are of the data alone, and drawing the curve asks for no picture.
 *
 * 0 dB (let through unchanged) is near the top of the plot and the curve falls at the level axis's own dB per pixel.
 * Its values are the backend's; this module turns them into places and a handle's place into a frequency. A handle
 * moved changes the form's field and the curve; what the step gives is worked out once, when it is let go.
 */
import type { Figure, LevelPlot } from '../../figure/index';
import type { FilterCurveOf } from '../../../shared/utils/audioTarget';
import { keyRouterFor } from '../../shell/keyRouter';
import { paintGainCurve } from '../common/canvasOverlays';
import { setHint } from '../common/hintFooter';
import type { OpenFilter } from '../steps/filterStep';
import type { StepBar } from '../steps/stepBar';
import { formatNumber, paramWords, stepNamed } from '../steps/stepLabels';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';

/** The filter on show and what a handle does to it. */
export interface FilterCurveSource {
    /** The filter whose settings are open, as its form stands; null: none is, or it is not in what is on screen. */
    open(): OpenFilter | null;
    /** Its gain (dB) at each frequency; undefined while it is on its way, null where there is none. */
    gains(of: FilterCurveOf, frequencies: readonly number[]): readonly number[] | null | undefined;
    /** A handle was put at this frequency: the value the cutoff takes, written in the form. */
    move(name: string, hz: number): void;
    /** What was moved and not let go goes back to this value, exactly. */
    restore(name: string, hz: number): void;
    /** The handle was let go where it is: the step runs with what the form says. */
    settle(): void;
    /** Esc on a handle with nothing moved: closes the settings. */
    close(): void;
    /** The row the handles stand on (client px), for the settings to leave it clear; null: no curve is drawn. */
    placed(row: number | null): void;
    /** What a handle is called, and what it does. */
    label(name: string): string;
    hint: string;
    text(hz: number): string;
}

export interface FilterCurve { attach(figure: Figure, over: HTMLElement): void; paint(): void; detach(): void }

/** 0 dB this far under the top of the plot (px). */
const TOP = 12;
/** The curve is worked out at every so many px across. */
const EVERY = 2;
/** What one press of a key moves a cutoff by, in octaves. */
const KEY_OCTAVES: Readonly<Record<string, number>> = { ArrowLeft: -1 / 24, ArrowDown: -1 / 24, ArrowRight: 1 / 24, ArrowUp: 1 / 24, PageDown: -1 / 3, PageUp: 1 / 3 };

/** The frequencies a curve is worked out at: across the plot, up to half the sampling rate, then the cutoffs. */
export function curveFrequencies(plot: Pick<LevelPlot, 'frame' | 'at'>, sampleRate: number, cutoffs: readonly number[]): { across: number[]; all: number[] } {
    const { left, width } = plot.frame, across: number[] = [];
    for (let px = 0; px < width; px += EVERY) across.push(plot.at(left + px));
    across.push(plot.at(left + width));
    const within = across.filter(hz => hz >= 0 && hz <= sampleRate / 2);
    return { across: within, all: [...within, ...cutoffs] };
}

export function createFilterCurve(document: Document, source: FilterCurveSource): FilterCurve {
    const view = document.defaultView;
    let figure: Figure | null = null;
    /** The box the figure is drawn in, which the layer and the handles lie over. */
    let host: HTMLElement | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let removeKeys: (() => void) | null = null;
    const handles = new Map<string, HTMLElement>();
    /** The plots the curve is on: the last ones drawn while a picture is on its way (a handle being moved keeps its place). */
    let plots: LevelPlot[] = [];
    /** The last curve worked out, on show until the next one is in. */
    let shown: { across: readonly number[]; gains: readonly number[]; at: ReadonlyMap<string, number> } | null = null;
    let drag: { name: string; pointer: number; from: number; hz: number; moved: boolean } | null = null;
    /** A cutoff moved with the keys and not yet let go: where it was. */
    let keyed: { name: string; hz: number } | null = null;

    const cutoffOf = (name: string): number | undefined => source.open()?.cutoffs.find(cutoff => cutoff.name === name)?.hz;
    const drop = (): void => { drag = null; keyed = null; };
    const settle = (): void => { drop(); source.settle(); };

    function handleOf(name: string): HTMLElement {
        const had = handles.get(name);
        if (had) return had;
        const made = document.createElement('div');
        made.className = 'filter-handle';
        made.dataset.filterHandle = name;
        made.tabIndex = 0;
        made.setAttribute('role', 'slider');
        made.setAttribute('aria-label', source.label(name));
        made.setAttribute('aria-orientation', 'horizontal');
        setHint(made, source.hint);
        made.append(document.createElement('span'));
        made.addEventListener('pointerdown', event => {
            const hz = cutoffOf(name);
            if (event.button !== 0 || hz === undefined || !plots.length) return;
            event.preventDefault();
            if (keyed) settle();
            made.focus({ preventScroll: true });
            made.setPointerCapture(event.pointerId);
            // The handle keeps its place under the pointer, whichever part of it was taken hold of.
            drag = { name, pointer: event.pointerId, from: event.clientX - parseFloat(made.style.left), hz, moved: false };
        });
        made.addEventListener('pointermove', event => {
            if (drag?.name !== name || drag.pointer !== event.pointerId || !plots.length) return;
            const { left, width } = plots[0].frame, px = Math.max(left, Math.min(left + width, event.clientX - drag.from));
            if (!drag.moved && Math.abs(px - parseFloat(made.style.left)) < 1) return;
            drag.moved = true;
            source.move(name, plots[0].at(px));
        });
        made.addEventListener('pointerup', event => {
            if (drag?.name !== name || drag.pointer !== event.pointerId) return;
            if (drag.moved) settle(); else drag = null;
        });
        const back = (): void => { if (drag?.name === name) revert(); };
        made.addEventListener('pointercancel', back);
        made.addEventListener('lostpointercapture', back);
        made.addEventListener('blur', () => { if (keyed?.name === name) settle(); });
        handles.set(name, made);
        host?.append(made);
        return made;
    }

    /** What was moved and not let go is put back; false: nothing was. */
    function revert(): boolean {
        const was = drag?.moved ? drag : keyed;
        drop();
        if (was) source.restore(was.name, was.hz);
        return !!was;
    }

    function paint(): void {
        if (!figure || !canvas || !host) return;
        const open = source.open(), seen = figure.inspect();
        const now = open ? seen.lanes.flatMap(lane => { const plot = figure?.levelPlot(lane.id); return plot ? [plot] : []; }) : [];
        // (A picture on its way has no plot of its own yet: the curve stays on the last one's.)
        if (!open || now.length || !seen.waiting) plots = now;
        if (!open || !plots.length) {
            canvas.hidden = true;
            shown = null;
            drop();
            for (const handle of handles.values()) handle.remove();
            handles.clear();
            source.placed(null);
            return;
        }
        // The curve is worked out once, over the first plot: every lane has the same axis across.
        const { across, all } = curveFrequencies(plots[0], open.of.sampleRate, open.cutoffs.map(cutoff => cutoff.hz));
        const gains = source.gains(open.of, all);
        if (gains) shown = { across, gains, at: new Map(open.cutoffs.map((cutoff, index) => [cutoff.name, gains[across.length + index]])) };
        else if (gains === null) shown = null;
        canvas.hidden = false;
        paintGainCurve(canvas, figure.canvas, plots, shown, TOP);
        const [first] = plots, { frame, pixelsPerDb } = first, row = (name: string): number => Math.min(frame.top + frame.height - TOP, frame.top + TOP - (shown?.at.get(name) ?? 0) * pixelsPerDb);
        // (Every cutoff is at the same gain.)
        source.placed(host.getBoundingClientRect().top + row(open.cutoffs[0].name));
        for (const { name, hz } of open.cutoffs) {
            const handle = handleOf(name), at = first.px(hz), right = frame.left + frame.width;
            const x = Math.max(frame.left, Math.min(right, at));
            handle.style.left = `${x}px`;
            handle.style.top = `${row(name)}px`;
            handle.classList.toggle('is-outside', x !== at);
            handle.classList.toggle('is-left', x > right - 90);
            const text = source.text(hz);
            const words = handle.firstElementChild as HTMLElement;
            if (words.textContent !== text) words.textContent = text;
            handle.setAttribute('aria-valuenow', String(hz));
            handle.setAttribute('aria-valuemin', '0');
            handle.setAttribute('aria-valuemax', String(open.of.sampleRate / 2));
            handle.setAttribute('aria-valuetext', text);
        }
        for (const [name, handle] of handles) if (!open.cutoffs.some(cutoff => cutoff.name === name)) { handle.remove(); handles.delete(name); }
    }

    const handleAt = (event: KeyboardEvent): string | undefined => (event.target as Element | null)?.closest?.<HTMLElement>('[data-filter-handle]')?.dataset.filterHandle;
    return {
        attach(made, over) {
            figure = made;
            host = over;
            canvas = document.createElement('canvas');
            canvas.className = 'filter-curve-layer';
            canvas.setAttribute('aria-hidden', 'true');
            canvas.hidden = true;
            host.append(canvas);
            made.on('placed', paint);
            if (view) removeKeys = keyRouterFor(view).add({
                layer: 'widget',
                keydown(event) {
                    const name = handleAt(event);
                    if (name === undefined || !handles.has(name) || event.ctrlKey || event.metaKey || event.altKey) return false;
                    if (event.key === 'Escape') { event.preventDefault(); if (!revert()) source.close(); return true; }
                    const octaves = KEY_OCTAVES[event.key], hz = cutoffOf(name);
                    if (octaves === undefined || hz === undefined) return false;
                    event.preventDefault();
                    if (drag) return true;
                    if (keyed?.name !== name) keyed = { name, hz };
                    source.move(name, hz * 2 ** octaves);
                    return true;
                },
                keyup(event) {
                    if (!keyed || handleAt(event) !== keyed.name || KEY_OCTAVES[event.key] === undefined) return false;
                    settle();
                    return true;
                },
            });
            paint();
        },
        paint,
        detach() {
            removeKeys?.();
            removeKeys = null;
            for (const handle of handles.values()) handle.remove();
            handles.clear();
            canvas?.remove();
            canvas = null;
            figure = host = null;
            plots = [];
            shown = null;
            drop();
        },
    };
}

/** That curve, of the step bar's open form: the handles are the form's own. */
export function barFilterCurve(document: Document, bar: StepBar, strings: UiStrings, gains: FilterCurveSource['gains']): FilterCurve {
    return createFilterCurve(document, {
        open: () => bar.filter(),
        gains,
        move: (name, hz) => bar.moveCutoff(name, hz),
        restore: (name, hz) => bar.restoreCutoff(name, hz),
        settle: () => bar.settle(),
        close: () => { bar.close(); },
        placed: row => bar.keepClear(row),
        label: name => fillTemplate(strings.filterHandle, { step: stepNamed(bar.filter()?.of.operation.split('.').pop() ?? '', strings), cutoff: paramWords(name, strings) }),
        hint: strings.hintFilterHandle,
        text: hz => `${formatNumber(hz)} Hz`,
    });
}
