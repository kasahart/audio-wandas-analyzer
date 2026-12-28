/**
 * The comparison's steps as one line of words among its controls (「手順：ハイパス 20 Hz → 平均スペクトル」), which opens the
 * bar of steps and closes it again (#1118). Folded until opened; what was chosen is kept. The bar is there whatever was
 * chosen while something of it is needed: one of its forms or menus is open, or the step on screen cannot be shown.
 */
import { hintAttr } from '../common/hintFooter';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';

export const stepsFoldHtml = (strings: UiStrings): string =>
    `<button type="button" class="tb-btn stage-steps-fold" data-action="stage-steps" aria-expanded="false" ${hintAttr(strings.hintStageSteps)}>`
    + `<span data-stage-steps-said></span><span class="stage-steps-mark" aria-hidden="true"></span></button>`;

export interface StepsFold {
    /** The steps up to the one on screen in words, and whether the bar is needed now. */
    paint(chain: string, needed: boolean): void;
    /** A press of the line. */
    toggle(): void;
}

export function createStepsFold(root: HTMLElement, bar: HTMLElement, button: HTMLElement, strings: UiStrings, kept: { open(): boolean; set(open: boolean): void }): StepsFold {
    const said = button.querySelector('[data-stage-steps-said]');
    if (!said) throw new Error('the line of steps has no place for its words');
    let needed = false, chain = '';
    const lay = (): void => {
        const open = kept.open() || needed;
        // (Opened by it, the bar says the steps. There only while needed, the line has nothing to fold: a press keeps the bar.)
        const words = kept.open() ? strings.stageStepsOpened : fillTemplate(strings.stageSteps, { steps: chain });
        if (said.textContent !== words) said.textContent = words;
        // (The keyboard is not left on a control that goes away.)
        if (!open && bar.contains(root.ownerDocument.activeElement)) button.focus({ preventScroll: true });
        root.dataset.steps = open ? 'open' : 'folded';
        button.setAttribute('aria-expanded', String(open));
    };
    lay();
    return {
        paint(steps, next) {
            chain = steps;
            needed = next;
            lay();
        },
        toggle() { kept.set(!kept.open()); lay(); },
    };
}
