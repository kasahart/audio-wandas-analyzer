import type { KeyRouter } from '../../shell/keyRouter';
import { keydownContextFor, keydownIntent, type FocusedElementLike, type GlobalShortcutAction } from './shortcuts';

export interface GlobalKeyboardHandlers<A extends FocusedElementLike> {
    helpOverlay(): { hidden: boolean } | null;
    runShortcut(action: GlobalShortcutAction): void;
    togglePlayback(target: 'focused-track' | 'current', active: A | null): void;
    stepCursor(direction: -1 | 1, shiftKey: boolean, active: A | null): void;
    arrowReleased(): void;
}

interface KeyboardDocument<A> {
    readonly activeElement: A | null;
}

/** The lanes' keys: the context at the back of the router, reached by what the views in front leave. Returns the context's disposer (keyRouter's clean-up promise). */
export function attachGlobalKeyboardListeners<A extends FocusedElementLike>(router: Pick<KeyRouter, 'add'>, doc: KeyboardDocument<A>, handlers: GlobalKeyboardHandlers<A>): () => void {
    const removeKeys = router.add({ layer: 'lanes', keydown, keyup });
    function keydown(e: KeyboardEvent): boolean {
        const active = doc.activeElement;
        const intent = keydownIntent(e, keydownContextFor(active, handlers.helpOverlay()));
        if (!intent) {
            return false;
        }
        e.preventDefault();
        if (intent.kind === 'shortcut') {
            handlers.runShortcut(intent.action);
        }
        else if (intent.kind === 'toggle-playback') {
            handlers.togglePlayback(intent.target, active);
        }
        else {
            handlers.stepCursor(intent.direction, e.shiftKey, active);
        }
        return true;
    }
    function keyup(e: KeyboardEvent): boolean {
        if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
            handlers.arrowReleased();
        }
        return false;
    }
    return removeKeys;
}

/**
 * VS Code gives its menu bar the focus when Alt goes down and up with nothing between, and a page's mouse is not
 * forwarded to it: after an Alt+drag the next key (R, Space) went to the menus (#1206). A press or a release of the
 * pointer with Alt held therefore sends a key that does nothing, which VS Code takes for Alt being used. It is sent
 * from the body, not the window: the listeners of keys ask which element a key's target is in.
 */
export function keepAltDragFromMenuBar(view: Window & Pick<typeof globalThis, 'KeyboardEvent'>): () => void {
    const used = (event: MouseEvent): void => {
        if (event.altKey) view.document.body.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Unidentified', altKey: true, bubbles: true }));
    };
    view.addEventListener('pointerdown', used, true);
    view.addEventListener('pointerup', used, true);
    return () => {
        view.removeEventListener('pointerdown', used, true);
        view.removeEventListener('pointerup', used, true);
    };
}
