/**
 * What is compared, changed on any screen, as one edit of the step bar's ↶ ↷ (#1487): the recordings, the base, the
 * band, the time offsets, the rows left out and the region. What changes one of them says so before it does
 * (state/comparison.ts `changing`); once the gesture is over, what is another by then is the edit, whatever was changed
 * on the way. A drag is one edit, and a click that a double click takes back is none (R13).
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import type { ComparisonState } from '../../state/comparison';
import type { WholeSnapshot } from '../steps/stepBar';
import type { Beside } from './keptComparisons';
import type { TrackStageMode } from './trackStageMode';

export interface ComparedEditsDeps {
    window: Pick<Window, 'setTimeout' | 'clearTimeout' | 'addEventListener' | 'removeEventListener'> & { performance: Pick<Performance, 'now'> };
    strings: Pick<UiStrings, 'editRegion'>;
    comparison: Pick<ComparisonState, 'onChanging' | 'region'>;
    /** What of the page as it was is another now (keptComparisons.ts). */
    changed(this: void, before: Beside): { beside: Beside; what: string[] } | null;
    stage(): Pick<TrackStageMode, 'whole'> | null;
    /** The frame is being dragged, or moved by a run of keys. */
    moving(): boolean;
}

/** A gesture's last change is this long ago before it is an edit, unless another gesture begins. */
const REST_MS = 250;
/** Put back this soon after, as the second press of a slow double click does, it was no edit. */
const TAKEN_BACK_MS = 700;

export type ComparedEdits = ReturnType<typeof createComparedEdits>;

export function createComparedEdits(deps: ComparedEditsDeps) {
    const { window, comparison } = deps;
    /** The page before the first change of the gesture; `goingOn`: its drag is not let go yet. */
    let pending: { before: WholeSnapshot; at: number; goingOn: boolean } | null = null;
    /** The region was set while no steps were known: the bar takes it as an edit once they are (stepBar.ts `follow`). */
    let missed = false;
    let timer: number | undefined;
    let last: { before: WholeSnapshot; at: number; takeOut: () => boolean } | null = null;
    const now = (): number => window.performance.now();
    const busy = (): boolean => !!pending?.goingOn || deps.moving();
    function since(before: WholeSnapshot): { beside: Beside; what: string[] } | null {
        const other = deps.changed(before.beside as Beside), was = before.region, is = comparison.region();
        if (was?.start === is?.start && was?.end === is?.end) return other;
        const { opened } = before.beside as Beside;
        return { beside: other?.beside ?? { opened, tracks: [], made: [], shown: [] }, what: [deps.strings.editRegion, ...(other?.what ?? [])] };
    }
    function wait(): void {
        timer ??= window.setTimeout(() => {
            timer = undefined;
            if (!pending) return;
            if (busy() || now() - pending.at < REST_MS) wait(); else settle();
        }, REST_MS);
    }
    /** The changes on their way are an edit now, but for a drag still going on. */
    function settle(): void {
        if (!pending || busy()) return;
        const { before } = pending, stage = deps.stage();
        pending = null;
        const edit = since(before);
        if (!stage || !edit) return;
        if (last && now() - last.at < TAKEN_BACK_MS && !since(last.before)) {
            const { takeOut } = last;
            last = null;
            if (takeOut()) return;
        }
        last = { before, at: now(), takeOut: stage.whole.noticed({ ...before, beside: edit.beside }, edit.what.join(', ')) };
    }
    comparison.onChanging(goingOn => {
        if (!pending) {
            const before = deps.stage()?.whole.snapshot();
            if (!before) { missed = true; return; }
            pending = { before, at: now(), goingOn };
        }
        Object.assign(pending, { at: now(), goingOn });
        wait();
    });
    // Another gesture begins: the one before it is over. (The second press of a double click belongs to the first.)
    const pressed = (event: MouseEvent): void => { if (event.detail < 2) settle(); };
    const keyed = (event: KeyboardEvent): void => { if (!event.repeat) settle(); };
    window.addEventListener('mousedown', pressed, true);
    window.addEventListener('keydown', keyed, true);
    return {
        settle,
        pending: (): boolean => pending !== null,
        missed: (): boolean => { const was = missed; missed = false; return was; },
        /** Another folder: nothing of the one before is to be undone. */
        forget(): void { pending = last = null; missed = false; deps.stage()?.whole.forget(); },
        dispose(): void {
            window.clearTimeout(timer);
            window.removeEventListener('mousedown', pressed, true);
            window.removeEventListener('keydown', keyed, true);
        },
    };
}
