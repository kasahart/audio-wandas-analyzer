import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { createStaticFooter } from '../webview/runtime/web/staticFooter';

const strings = getStrings('en');

function page() {
    const dom = new JSDOM('<!doctype html><body><div id="app-footer"><div id="hint-footer"></div><span id="app-version">v1</span></div>'
        + '<button data-action="configure-calibration" id="calibrate">Calibrate</button><main id="outside"></main></body>');
    const window = dom.window as unknown as Window;
    const footer = createStaticFooter(dom.window.document, window, strings);
    return { dom, document: dom.window.document, footer };
}

test('the footer row holds the word of the boot, the hint, then the hidden inputs, status and About, and the Python dot', () => {
    const { document, footer } = page();
    const row = Array.from(document.getElementById('app-footer')!.children);
    assert.equal(row.length, 5);
    assert.equal(row[0].hasAttribute('data-python-loading'), true);
    assert.equal(row[1].id, 'hint-footer');
    assert.equal(row[2], footer.bar);
    assert.equal(row[3].hasAttribute('data-python-indicator'), true);
    assert.equal(row[4].id, 'app-version');
    assert.equal(footer.pick.getAttribute('data-action'), 'browser-open-wav');
    assert.equal(footer.pick.multiple, true);
    assert.match(footer.pick.accept, /\.wav/);
    assert.equal(footer.folderPick.hasAttribute('webkitdirectory'), true);
    footer.announce('3 tracks');
    const status = document.querySelector('[role="status"]')!;
    assert.deepEqual([status.textContent, status.getAttribute('data-tone')], ['3 tracks', 'said'], 'Rule: only a failure is said in the colour of a failure (bottomStyles.ts data-tone).');
    footer.announce('no', 'failed');
    assert.equal(status.getAttribute('data-tone'), 'failed');
});

test('the Python state shows on the dot and, while it boots, in words in the footer, over nothing of the page', () => {
    const { document, footer } = page();
    const state = document.querySelector('[data-python-state]')!;
    const card = document.querySelector<HTMLElement>('[data-python-loading]')!;
    footer.showPythonState('starting');
    assert.equal(state.textContent, strings.browserPythonStarting);
    assert.equal(card.style.display, 'flex');
    assert.equal(card.parentElement?.id, 'app-footer', 'Rule: a passing word lies over no control (docs/design-spec.md D01). Fix: staticFooter.ts pythonLoading');
    assert.equal(card.style.position, '');
    footer.showPythonState('starting', true);
    assert.equal(card.style.display, 'none', 'a quiet restart keeps to the dot');
    footer.showPythonState('ready');
    assert.equal(state.textContent, strings.browserPythonReady);
    assert.equal(card.style.display, 'none');
    footer.showPythonState('failed');
    assert.equal(state.textContent, strings.browserPythonFailed);
    footer.showPythonState('stopped');
    assert.equal(state.textContent, strings.browserPythonStopped);
    assert.equal(document.querySelector('[data-python-indicator]')?.getAttribute('data-hint'), strings.browserPythonStopped);
});

test('About closes on Escape, giving focus back to its toggle, and on a press outside it', () => {
    const { dom, document } = page();
    const about = document.querySelector<HTMLDetailsElement>('[data-browser-about]')!;
    const toggle = about.querySelector<HTMLElement>('summary')!;
    assert.equal(toggle.textContent, strings.browserAbout);
    assert.equal(about.querySelectorAll('li').length, 7);
    // The last item links to the guide on what to record for one's own data, in a new tab.
    const guide = about.querySelector<HTMLAnchorElement>('li:last-child a')!;
    assert.equal(guide.textContent, strings.ownDataGuide);
    assert.equal(guide.href, strings.ownDataGuideUrl);
    assert.equal(guide.target, '_blank');
    about.open = true;
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    assert.equal(about.open, false);
    assert.equal(document.activeElement, toggle);
    about.open = true;
    about.querySelector('li')!.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    assert.equal(about.open, true, 'a press inside keeps it open');
    document.getElementById('outside')!.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    assert.equal(about.open, false);
});

test('an action the browser cannot run is stopped and explained in the footer and to screen readers', () => {
    const { dom, document, footer } = page();
    const calibrate = document.getElementById('calibrate')!;
    let reached = false;
    calibrate.addEventListener('click', () => { reached = true; });
    calibrate.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(reached, false);
    assert.equal(document.getElementById('hint-footer')?.textContent, strings.browserUnavailable);
    assert.ok(Array.from(footer.bar.querySelectorAll('[aria-live="polite"]')).some(region => region.textContent === strings.browserUnavailable));
    // Said beside the button pressed too, not only in the footer far away (#990); a press elsewhere takes it away.
    const tip = document.querySelector('.web-unavailable-tip');
    assert.equal(tip?.textContent, strings.browserUnavailable, 'Rule: an unavailable action says why beside the button. Fix: showTipUnder (runtime/web/staticFooter.ts).');
    document.body.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    assert.equal(document.querySelector('.web-unavailable-tip'), null);
    calibrate.dispatchEvent(new dom.window.FocusEvent('focusin', { bubbles: true }));
    assert.equal(calibrate.getAttribute('aria-disabled'), 'true');
    assert.equal(calibrate.getAttribute('aria-description'), strings.browserUnavailable);
    document.getElementById('hint-footer')!.textContent = '';
    footer.reportUnavailable();
    assert.equal(document.getElementById('hint-footer')?.textContent, strings.browserUnavailable);
});
