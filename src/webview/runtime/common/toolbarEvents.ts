import { eventTarget } from './domAdapter';
import type { HeightResize } from './heightResize';
import { keyRouterFor } from '../../shell/keyRouter';

export interface ToolbarActionHandlers {
    onAction(action: string): void;
}

const HEIGHT_DRAG_HANDLE_SELECTOR = '[data-action="track-height-drag"], [data-action="spectrum-height-drag"]';

function actionOf(element: Element | null): string | null {
    return element && element.getAttribute ? element.getAttribute('data-action') : null;
}

export function attachToolbarActions(container: HTMLElement | null, handlers: ToolbarActionHandlers): void {
    if (!container) {
        return;
    }
    container.addEventListener('click', function (e) {
        const target = eventTarget(e) && eventTarget(e).closest ? eventTarget(e).closest('[data-action]') : eventTarget(e);
        const action = actionOf(target);
        if (!action) {
            return;
        }
        handlers.onAction(action);
    });
}

/** The least room (CSS px) between an open menu and its button, the window's edges and the bar at the bottom. */
const MENU_GAP_PX = 4, MENU_EDGE_PX = 8;

/**
 * Opens a menu where its items are whole: leftwards from the window's right edge, and, where a pane or the bar at the
 * bottom would cut it under its button, over the page on the side of the button with more room (with a scrollbar of
 * its own where even that is short). At the window's right edge it is held by its right end: placed anew it may be
 * wider than it was measured (more room, a scrollbar), and grows leftwards.
 */
function keepInWindow(menu: HTMLElement): void {
    const popover = menu.querySelector<HTMLElement>('.tb-menu-popover'), doc = menu.ownerDocument, view = doc.defaultView;
    if (!popover || !view) return;
    for (const name of ['position', 'left', 'right', 'top', 'bottom', 'max-height']) popover.style.removeProperty(name);
    const box = popover.getBoundingClientRect(), width = doc.documentElement.clientWidth;
    const over = box.right - (width - MENU_EDGE_PX);
    if (over > 0) { popover.style.left = 'auto'; popover.style.right = `${menu.getBoundingClientRect().right - (width - MENU_EDGE_PX)}px`; }
    const bars = doc.querySelector('.bottom-controls:not([hidden])')?.getBoundingClientRect();
    const windowEnd = bars?.height ? bars.top : doc.documentElement.clientHeight;
    let shownTo = windowEnd;
    for (let pane = menu.parentElement; pane && pane !== doc.body; pane = pane.parentElement) {
        if (view.getComputedStyle(pane).overflowY !== 'visible') shownTo = Math.min(shownTo, pane.getBoundingClientRect().bottom);
    }
    if (box.bottom <= shownTo) return;
    const button = menu.getBoundingClientRect();
    const under = windowEnd - button.bottom - MENU_GAP_PX - MENU_EDGE_PX, above = button.top - MENU_GAP_PX - MENU_EDGE_PX;
    popover.style.position = 'fixed';
    if (over > 0) popover.style.right = `${MENU_EDGE_PX}px`; else popover.style.left = `${Math.max(MENU_EDGE_PX, box.left)}px`;
    if (under >= box.height || under >= above) popover.style.top = `${button.bottom + MENU_GAP_PX}px`;
    else { popover.style.top = 'auto'; popover.style.bottom = `${doc.documentElement.clientHeight - button.top + MENU_GAP_PX}px`; }
    popover.style.maxHeight = `${Math.max(under >= box.height ? under : Math.max(under, above), 0)}px`;
}

/** Returns the disposer of its key context (keyRouter's clean-up promise), for an owner that tears the toolbar down. */
export function attachExclusiveMenus(toolbar: HTMLElement | null): () => void {
    if (!toolbar) {
        return () => undefined;
    }
    toolbar.querySelectorAll<HTMLDetailsElement>('details.tb-menu').forEach(function (menu) {
        menu.addEventListener('toggle', function () {
            if (!menu.open) {
                return;
            }
            toolbar.querySelectorAll<HTMLDetailsElement>('details.tb-menu[open]').forEach(function (otherMenu) {
                if (otherMenu !== menu) {
                    otherMenu.open = false;
                }
            });
            keepInWindow(menu);
        });
    });
    // One laid over the page follows its button when what is under it is scrolled, or the window changes.
    const follow = (event: Event): void => {
        const menu = toolbar.querySelector<HTMLElement>('details.tb-menu[open]');
        if (menu && !(event.target !== toolbar.ownerDocument && menu.contains(event.target as Node | null))) keepInWindow(menu);
    };
    toolbar.ownerDocument.addEventListener('scroll', follow, true);
    toolbar.ownerDocument.defaultView?.addEventListener('resize', follow);
    // A menu closes once one of its items is used, on a press outside it, and on Esc.
    const closeAll = function (except?: Element | null): void {
        toolbar.querySelectorAll<HTMLDetailsElement>('details.tb-menu[open]').forEach(function (menu) {
            if (!except || !menu.contains(except)) {
                // The keyboard's place in a menu goes back to its button as it closes, never to nothing.
                const active = menu.ownerDocument.activeElement;
                const summary = active && menu.contains(active) && active.matches(':focus-visible') ? menu.querySelector('summary') : null;
                menu.open = false;
                summary?.focus();
            }
        });
    };
    toolbar.addEventListener('click', function (e) {
        const target = eventTarget(e);
        const item = target && target.closest ? target.closest('.tb-menu-popover [data-action]') : null;
        // A condition that waits in the menu for want of room is used there as in the row: the menu stays open for it,
        // as one does whose owner closes it.
        if (item && !item.closest('[data-cond-over], [data-menu-stays]')) {
            closeAll();
        }
    });
    const pressed = (e: Event): void => closeAll(eventTarget(e));
    toolbar.ownerDocument.addEventListener('pointerdown', pressed, true);
    const keyWindow = toolbar.ownerDocument.defaultView;
    const removeKeys = keyWindow ? keyRouterFor(keyWindow).add({
        layer: 'popover',
        keydown(e) {
            if (e.key !== 'Escape' || !toolbar.querySelector('details.tb-menu[open]')) {
                return false;
            }
            closeAll();
            return true;
        },
    }) : () => undefined;
    return () => {
        removeKeys();
        toolbar.ownerDocument.removeEventListener('scroll', follow, true);
        toolbar.ownerDocument.defaultView?.removeEventListener('resize', follow);
        toolbar.ownerDocument.removeEventListener('pointerdown', pressed, true);
    };
}

export function attachHeightResizeListeners(
    heightResize: HeightResize,
    surfaces: ReadonlyArray<HTMLElement | null>,
    doc: Document,
    win: Window,
): void {
    function handleStart(e: PointerEvent): void {
        const target = eventTarget(e) && eventTarget(e).closest ? eventTarget(e).closest(HEIGHT_DRAG_HANDLE_SELECTOR) : null;
        if (!target) {
            return;
        }
        heightResize.begin(target.getAttribute('data-action') === 'track-height-drag' ? 'track' : 'spectrum', e.clientY || 0);
        e.preventDefault();
    }
    function handleMove(e: PointerEvent): void {
        heightResize.update(e.clientY || 0);
        if (heightResize.isActive()) {
            e.preventDefault();
        }
    }
    function handleEnd(): void {
        heightResize.end();
    }
    for (const surface of surfaces) {
        if (surface) {
            surface.addEventListener('pointerdown', handleStart);
        }
    }
    doc.addEventListener('pointerdown', handleStart);
    win.addEventListener('pointerdown', handleStart, true);
    doc.addEventListener('pointermove', handleMove);
    win.addEventListener('pointermove', handleMove, true);
    doc.addEventListener('pointerup', handleEnd);
    win.addEventListener('pointerup', handleEnd, true);
    win.addEventListener('pointercancel', handleEnd, true);
}
