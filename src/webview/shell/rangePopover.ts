// Axis range popover shared by the comparison runtime and the recipe ChartSpec renderer.

import { exactFieldText } from '../../shared/utils/numberText';
import { keyRouterFor } from './keyRouter';

export interface RangePopoverStrings {
    title: string;
    min: string;
    max: string;
    apply: string;
    auto: string;
    close: string;
    invalid: string;
    /** A typed range wholly past one end of an axis that ends where its data does. */
    outside: string;
    /** A frequency axis's scale choice (#882): its caption and its three buttons. */
    scaleTitle?: string;
    scaleShared?: string;
    scaleLog?: string;
    scaleLinear?: string;
}

/** A frequency axis's scale, as its figure's place chose it: the page's shared setting, or one of its own. */
export type ScaleChoice = 'shared' | 'log' | 'linear';

export interface RangePopoverConfig {
    rootId: string;
    badgeId: string;
    /** Prefix for the inner element ids: `<prefix>-min`, `-max`, `-apply`, `-auto`, `-close`, `-error`, `-inputs`. */
    idPrefix: string;
    strings: RangePopoverStrings;
    position(clientX: number, clientY: number, width: number, height: number, viewportWidth: number, viewportHeight: number): { left: number; top: number };
}

export interface RangePopoverRequest {
    axisLabel: string;
    badgeColor?: string;
    /** Horizontal axes show Min (left) → Max (right); vertical axes stack Max above Min. */
    horizontal: boolean;
    min: string;
    max: string;
    clientX: number;
    clientY: number;
    /** Receives validated bounds (null = auto); return a message to keep the popover open with that error. */
    apply(min: number | null, max: number | null): string | void;
    auto(): void;
    /** The axis open now, filled again by a new picture and not by the user: the focus stays where the user has it. */
    refill?: boolean;
    /** On a frequency axis: its place's scale choice, and what a new one does (the popover closes after it). */
    scale?: { choice: ScaleChoice; choose(next: ScaleChoice): void };
    /**
     * Another way the axis is drawn, chosen by a row of buttons (a time axis's fit of many recordings): the popover
     * stays open, the chosen button shows pressed, and `note` (what is drawn now) is written under it. Every button
     * can be pressed, the chosen one too (`choose` then says so in its note).
     */
    choices?: { title: string; options: ReadonlyArray<{ id: string; label: string }>; chosen: string; note: string; choose(id: string): { chosen: string; note: string; min?: string; max?: string } };
    /** Told when the popover closes (Apply, Auto, ×, Esc or a press outside): the opener can take the focus back. */
    closed?(): void;
}

export interface RangePopover {
    open(request: RangePopoverRequest): void;
    close(): void;
    /** Takes off its key context (keyRouter's clean-up promise), its press-outside listener and its element. */
    dispose(): void;
}

/** A plot axis between its parts (0–1 of the plot) and its values, as typed and shown. */
export interface AxisMapping {
    at(fraction: number): number;
    of(value: number): number;
    label: string;
}

export const linearAxis = (low: number, high: number, label: string): AxisMapping => ({ at: f => low + f * (high - low), of: v => (v - low) / (high - low || 1), label });


/**
 * Opens `popover` on the part `current` of an axis: typed values become the part `set` receives (blank: that end).
 * `shown`: the axis's ends as the plot painted them (the picture's confirmed range), written exactly
 * (exactFieldText), so the numbers in the fields are the ends the axis is drawn with (R9). An end applied as shown
 * keeps its place (`value === shown`): a range applied unchanged is the range it was.
 */
export function openAxisPart(popover: RangePopover, axis: {
    mapping: AxisMapping; horizontal: boolean; current: { start: number; end: number }; clientX: number; clientY: number;
    shown: { min: number; max: number };
    /** Shown when the typed minimum is not below the maximum. */
    invalid: string;
    /** Shown when the typed range lies wholly past one end of an axis that holds typed ends to itself: nothing of it can be drawn. */
    outside: string;
    /**
     * A typed end may lie past the axis's own ends (a part under 0 or over 1): an axis with no end of its own to stop
     * at, such as the amplitudes up a waveform, which are widened as well as narrowed. Otherwise a typed end is held
     * to the axis (there is nothing of the data past it).
     */
    past?: boolean;
    set: (part: { start: number; end: number }) => void;
    scale?: RangePopoverRequest['scale'];
    refill?: boolean;
}): void {
    const { mapping, current, set, shown } = axis;
    popover.open({
        axisLabel: mapping.label, horizontal: axis.horizontal,
        min: exactFieldText(shown.min),
        max: exactFieldText(shown.max),
        clientX: axis.clientX, clientY: axis.clientY,
        apply(min, max) {
            const start = min === null ? 0 : min === shown.min ? current.start : mapping.of(min);
            const end = max === null ? 1 : max === shown.max ? current.end : mapping.of(max);
            if (!(end > start)) return axis.invalid;
            if (axis.past) { set({ start, end }); return; }
            const held = { start: Math.max(0, Math.min(1, start)), end: Math.max(0, Math.min(1, end)) };
            if (!(held.end > held.start)) return axis.outside;
            set(held);
        },
        auto() { set({ start: 0, end: 1 }); },
        ...(axis.scale ? { scale: axis.scale } : {}),
        ...(axis.refill ? { refill: true } : {}),
    });
}

export function installRangePopover(doc: Document, config: RangePopoverConfig): RangePopover {
    const id = (suffix: string): string => config.idPrefix + '-' + suffix;
    const strings = config.strings;
    let active: RangePopoverRequest | null = null;

    const pop = doc.createElement('div');
    pop.id = config.rootId;
    pop.style.cssText = 'display:none;position:fixed;z-index:9999;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:10px 12px;font-size:12px;color:var(--text);box-shadow:0 4px 12px rgba(0,0,0,.4);min-width:180px;';
    const header = doc.createElement('div');
    header.style.cssText = 'margin-bottom:8px;font-weight:600;font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px;';
    header.append(strings.title);
    const badge = doc.createElement('span');
    badge.id = config.badgeId;
    badge.style.cssText = 'padding:1px 6px;border-radius:8px;font-size:12px;font-weight:700;color:#fff;background:#0e639c;';
    header.appendChild(badge);
    const inputs = doc.createElement('div');
    inputs.id = id('inputs');
    inputs.style.cssText = 'display:flex;flex-direction:column;gap:4px;align-items:center;';
    function field(name: 'min' | 'max', text: string): [HTMLLabelElement, HTMLInputElement] {
        const label = doc.createElement('label');
        label.id = id(name + '-label');
        label.style.cssText = 'display:flex;align-items:center;gap:6px;';
        const caption = doc.createElement('span');
        caption.style.cssText = 'width:42px;font-size:12px;color:var(--muted);';
        caption.textContent = text;
        const input = doc.createElement('input');
        input.id = id(name);
        input.type = 'number';
        input.step = 'any';
        input.placeholder = 'auto';
        input.setAttribute('aria-label', text);
        input.style.cssText = 'width:90px;background:var(--vscode-input-background,var(--surface));color:var(--vscode-input-foreground,var(--text));border:1px solid var(--vscode-input-border,var(--edge));border-radius:2px;padding:2px 4px;font-size:12px;';
        label.append(caption, input);
        return [label, input];
    }
    const [minLabel, minInput] = field('min', strings.min);
    const [maxLabel, maxInput] = field('max', strings.max);
    inputs.append(minLabel, maxLabel);
    const buttons = doc.createElement('div');
    buttons.style.cssText = 'display:flex;gap:6px;margin-top:8px;';
    function button(name: string, text: string, flex: boolean): HTMLButtonElement {
        const element = doc.createElement('button');
        element.id = id(name);
        element.className = 'tb-btn';
        element.textContent = text;
        if (flex) { element.style.flex = '1'; }
        buttons.appendChild(element);
        return element;
    }
    const applyButton = button('apply', strings.apply, true);
    const autoButton = button('auto', strings.auto, true);
    const closeButton = button('close', '×', false);
    closeButton.setAttribute('aria-label', strings.close);
    const error = doc.createElement('div');
    error.id = id('error');
    error.style.cssText = 'color:#f48771;font-size:12px;margin-top:4px;min-height:14px;';
    // A frequency axis's scale (#882): Shared / Log / Linear, shown only where the request has one.
    const scaleRow = doc.createElement('div');
    scaleRow.id = id('scale');
    scaleRow.setAttribute('role', 'group');
    scaleRow.style.cssText = 'display:none;align-items:center;gap:4px;margin-top:8px;';
    const scaleCaption = doc.createElement('span');
    scaleCaption.style.cssText = 'font-size:12px;color:var(--muted);margin-right:2px;';
    scaleCaption.textContent = strings.scaleTitle ?? '';
    scaleRow.setAttribute('aria-label', strings.scaleTitle ?? '');
    scaleRow.appendChild(scaleCaption);
    const scaleButtons = (['shared', 'log', 'linear'] as const).map(choice => {
        const element = doc.createElement('button');
        element.id = id('scale-' + choice);
        element.className = 'tb-btn';
        element.dataset['scale'] = choice;
        element.textContent = (choice === 'shared' ? strings.scaleShared : choice === 'log' ? strings.scaleLog : strings.scaleLinear) ?? choice;
        element.addEventListener('click', () => {
            const scale = active?.scale;
            close();
            scale?.choose(choice);
        });
        scaleRow.appendChild(element);
        return element;
    });
    // Another way the axis is drawn (a time axis's fit), shown only where the request has one; it keeps the popover open.
    const choiceBox = doc.createElement('div');
    choiceBox.id = id('choices');
    choiceBox.style.cssText = 'display:none;flex-direction:column;gap:4px;margin-top:8px;';
    const choiceRow = doc.createElement('div');
    choiceRow.setAttribute('role', 'group');
    choiceRow.style.cssText = 'display:flex;align-items:center;gap:4px;flex-wrap:wrap;';
    const choiceNote = doc.createElement('div');
    choiceNote.id = id('choices-note');
    choiceNote.setAttribute('aria-live', 'polite');
    choiceNote.style.cssText = 'font-size:12px;color:var(--muted);max-width:240px;';
    choiceBox.append(choiceRow, choiceNote);
    const showChoices = (chosen: string, note: string): void => {
        for (const element of choiceRow.querySelectorAll<HTMLButtonElement>('button')) {
            const on = element.dataset['choice'] === chosen;
            element.classList.toggle('is-active', on);
            element.setAttribute('aria-pressed', String(on));
        }
        choiceNote.textContent = note;
    };
    pop.append(header, inputs, scaleRow, choiceBox, buttons, error);
    doc.body.appendChild(pop);

    function close(): void {
        const was = active;
        pop.style.display = 'none';
        error.textContent = '';
        active = null;
        was?.closed?.();
    }
    function parse(input: HTMLInputElement): number | null | undefined {
        const text = input.value.trim();
        if (text === '') { return null; }
        const value = Number(text);
        return Number.isFinite(value) ? value : undefined;
    }
    applyButton.addEventListener('click', () => {
        if (!active) { return; }
        const min = parse(minInput), max = parse(maxInput);
        if (min === undefined || max === undefined || (min !== null && max !== null && min >= max)) {
            error.textContent = strings.invalid;
            return;
        }
        const message = active.apply(min, max);
        if (message) { error.textContent = message; return; }
        close();
    });
    autoButton.addEventListener('click', () => {
        if (active) { active.auto(); }
        close();
    });
    closeButton.addEventListener('click', close);
    const keyWindow = doc.defaultView;
    const removeKeys = keyWindow ? keyRouterFor(keyWindow).add({
        layer: 'popover',
        keydown(event) {
            if (pop.style.display === 'none') return false;
            if (event.key === 'Escape') { close(); return true; }
            // A key on one of the popover's buttons (Space, Enter) is the button's own: it goes to no table, plot
            // or playback behind. Its fields keep theirs, but Enter applies. (Here, not in a listener of the field: a
            // screen behind that leaves a field its keys stops them on their way to it. The Enter that confirms a
            // Japanese conversion is the conversion's: keyCode 229 where isComposing is already off.)
            const target = event.target as Element | null;
            if (event.key === 'Enter' && (target === minInput || target === maxInput) && !event.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                applyButton.click();
                return true;
            }
            return !!target && pop.contains(target) && !target.closest('input, textarea, select');
        },
    }) : () => undefined;
    const pressOutside = (event: MouseEvent): void => {
        if (pop.style.display !== 'none' && !pop.contains(event.target as Node | null)) { close(); }
    };
    doc.addEventListener('mousedown', pressOutside);

    return {
        dispose(): void { removeKeys(); doc.removeEventListener('mousedown', pressOutside); pop.remove(); },
        open(request: RangePopoverRequest): void {
            active = request;
            badge.textContent = request.axisLabel;
            badge.style.background = request.badgeColor || '#0e639c';
            for (const [input, text] of [[minInput, request.min], [maxInput, request.max]] as const) {
                if (input.value === text) continue;
                input.value = text;
                // Writing a value drops the user's selection: selected again, the next key replaces the new number.
                if (request.refill && doc.activeElement === input) input.select();
            }
            inputs.style.flexDirection = request.horizontal ? 'row' : 'column';
            minLabel.style.order = request.horizontal ? '0' : '1';
            maxLabel.style.order = request.horizontal ? '1' : '0';
            scaleRow.style.display = request.scale ? 'flex' : 'none';
            choiceBox.style.display = request.choices ? 'flex' : 'none';
            choiceRow.replaceChildren();
            choiceRow.removeAttribute('aria-label');
            choiceNote.textContent = '';
            if (request.choices) {
                const choices = request.choices;
                const caption = doc.createElement('span');
                caption.style.cssText = 'font-size:12px;color:var(--muted);margin-right:2px;';
                caption.textContent = choices.title;
                choiceRow.setAttribute('aria-label', choices.title);
                choiceRow.appendChild(caption);
                for (const option of choices.options) {
                    const element = doc.createElement('button');
                    element.id = id('choice-' + option.id);
                    element.className = 'tb-btn';
                    element.dataset['choice'] = option.id;
                    element.textContent = option.label;
                    element.addEventListener('click', () => {
                        const now = choices.choose(option.id);
                        // The fields say the range the choice draws, so an Apply after it applies what is shown (R9).
                        if (now.min !== undefined) minInput.value = now.min;
                        if (now.max !== undefined) maxInput.value = now.max;
                        error.textContent = '';
                        showChoices(now.chosen, now.note);
                    });
                    choiceRow.appendChild(element);
                }
                showChoices(choices.chosen, choices.note);
            }
            for (const element of scaleButtons) {
                const on = request.scale?.choice === element.dataset['scale'];
                element.classList.toggle('is-active', on);
                element.setAttribute('aria-pressed', String(on));
            }
            error.textContent = '';
            pop.style.display = 'block';
            const view = doc.defaultView;
            const rect = pop.getBoundingClientRect();
            const position = config.position(request.clientX, request.clientY, rect.width, rect.height,
                view ? view.innerWidth : 0, view ? view.innerHeight : 0);
            pop.style.left = position.left + 'px';
            pop.style.top = position.top + 'px';
            if (!request.refill) (request.horizontal ? minInput : maxInput).focus();
        },
        close,
    };
}
