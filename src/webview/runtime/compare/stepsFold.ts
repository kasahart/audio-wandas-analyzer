/**
 * The comparison's steps as one line of words among its controls (「手順：ハイパス 20 Hz → 平均スペクトル」), which opens the
 * bar of steps and closes it again (#1118). Folded until opened; what was chosen is kept. The bar is there whatever was
 * chosen while something of it is needed: one of its forms or menus is open, the step on screen cannot be shown, or a step cannot run (its ⚠ is on the bar).
 */
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hintAttr } from '../common/hintFooter';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';

export const stepsFoldHtml = (strings: UiStrings): string =>
    `<button type="button" class="tb-btn stage-steps-fold" data-action="stage-steps" aria-expanded="false" ${hintAttr(strings.hintStageSteps)}>`
    + `<span data-stage-steps-said data-short="${escapeHtml(strings.stageStepsShort)}"></span><span class="stage-steps-mark" aria-hidden="true"></span></button>`;

export interface StepsFold {
    /** The steps up to the one on screen in words, whether the bar is needed now, and whether the keyboard was in it before it was drawn anew. */
    paint(chain: string, needed: boolean, held?: boolean): void;
    /** A press of the line. */
    toggle(): void;
}

export function createStepsFold(root: HTMLElement, bar: HTMLElement, button: HTMLElement, strings: UiStrings, kept: { open(): boolean; set(open: boolean): void }): StepsFold {
    const said = button.querySelector('[data-stage-steps-said]');
    if (!said) throw new Error('the line of steps has no place for its words');
    let needed = false, chain = '';
    const lay = (held = false): void => {
        const open = kept.open() || needed;
        // (Opened by it, the bar says the steps. There only while needed, the line has nothing to fold: a press keeps the bar.)
        const words = kept.open() ? strings.stageStepsOpened : fillTemplate(strings.stageSteps, { steps: chain });
        if (said.textContent !== words) said.textContent = words;
        // (Whole where the page cuts it: the steps' words only, the others are short.)
        const whole = kept.open() ? '' : chain && words;
        if (button.title !== whole) { if (whole) button.title = whole; else button.removeAttribute('title'); }
        // (The keyboard is not left on a control that goes away.)
        if (!open && (held || bar.contains(root.ownerDocument.activeElement))) button.focus({ preventScroll: true });
        root.dataset.steps = open ? 'open' : 'folded';
        button.setAttribute('aria-expanded', String(open));
    };
    lay();
    return {
        paint(steps, next, held) {
            chain = steps;
            needed = next;
            lay(held);
        },
        toggle() { kept.set(!kept.open()); lay(); },
    };
}
