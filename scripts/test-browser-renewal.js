const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { showView } = require(path.join(__dirname, '..', 'dist/test/uiSmoke/viewSwitch.js'));

/**
 * The Worker replaced for the memory it holds without use (#1473: staticWorker.ts renew), in the real page with the
 * real Python: what is on screen stands, and what is asked of it afterwards is answered. The memory it takes is not
 * made here (a minute of filtering): the two limits are set to nothing in the scripts served.
 */
const RULE = 'Rule: a Worker is replaced with nothing lost on screen (docs/architecture.md). Fix: staticWorker.ts renew';

module.exports = async function auditRenewal({ browser, origin, root }) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [], workers = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('worker', worker => { workers.push(worker); });
    // What the Workers send: a report of the memory waits for a pause, so a run of answers brings one, not one each.
    await page.addInitScript(() => {
        const sent = window.__workerSent = { replies: 0, memory: 0 };
        window.Worker = class extends Worker {
            constructor(...args) { super(...args); this.addEventListener('message', ({ data }) => { if (data.memory) sent.memory++; else if (data.requestId) sent.replies++; }); }
        };
    });
    const served = async (name, from, to) => page.route(`**/${name}`, async route => {
        const response = await route.fetch(), text = await response.text();
        assert.ok(text.includes(from), `${name} has no "${from}" (scripts/test-browser-renewal.js sets it to 0)`);
        await route.fulfill({ response, body: text.replace(from, to) });
    });
    await served('staticHost.js', 'RENEW_UNUSED_BYTES = 1024 * 1024 * 1024', 'RENEW_UNUSED_BYTES = 0');
    await served('audio.worker.js', 'TOLD_HEAP_BYTES = 1024 * 1024 * 1024', 'TOLD_HEAP_BYTES = 0');
    /** Every channel's figure of both rows is drawn, and none failed. */
    const drawn = () => page.waitForFunction(() => {
        const rows = [...document.querySelectorAll('.track-row canvas[data-figure]')].map(canvas => canvas.__figureInspect?.());
        return rows.length === 4 && rows.every(seen => seen && !seen.waiting && !seen.failure && seen.pictureId !== null && seen.lanes.some(lane => lane.image));
    }, undefined, { timeout: 120000 });
    /** The Worker in use is ended, and the one that has taken over is the page's only one. */
    const replaced = async before => {
        const until = Date.now() + 120000;
        while (page.workers().length !== 1 || workers.length === before) {
            assert.ok(Date.now() < until, `no other Worker took over. ${RULE}`);
            await page.waitForTimeout(200);
        }
    };
    const messages = type => page.evaluate(of => window.__renewalSeen.filter(message => message.type === of), type);
    try {
        await page.goto(origin + '/analyzer/');
        await page.evaluate(() => { window.__renewalSeen = []; window.__AWA_HOST__.onMessage(message => window.__renewalSeen.push(message)); });
        await page.locator('input[data-action="browser-open-wav"]').setInputFiles(['short-stereo.wav', 'changing-stereo.wav'].map(name => path.join(root, 'src/test/fixtures', name)));
        await page.waitForFunction(() => document.querySelectorAll('.track-row').length === 2, undefined, { timeout: 120000 });
        await drawn();
        const status = await page.locator('span[role="status"]').first().innerText();
        await replaced(workers.length);
        assert.equal(await page.locator('span[role="status"]').first().innerText(), status, `nothing is said of it. ${RULE}`);
        await drawn();

        // The first thing asked of the new Worker: the spectrum at a click, then the picture of a part, then a value under the pointer.
        await page.evaluate(() => { window.__renewalSeen = []; });
        const spectrum = page.locator('#spectrum-section-header [data-action="toggle-spectrum-panel"]');
        if (await spectrum.getAttribute('aria-expanded') === 'false') await spectrum.click();
        const row = page.locator('.track-row canvas[data-figure]').first();
        const box = await row.boundingBox();
        await page.mouse.click(box.x + box.width * .4, box.y + box.height * .25);
        await page.waitForFunction(() => window.__renewalSeen.some(message => message.type === 'cursor-answers-result'), undefined, { timeout: 60000 });
        await page.keyboard.down('Control');
        await page.mouse.wheel(0, -400);
        await page.keyboard.up('Control');
        await drawn();
        await page.mouse.move(box.x + box.width * .5, box.y + box.height * .25);
        await page.mouse.move(box.x + box.width * .52, box.y + box.height * .25);
        await page.waitForFunction(() => { const seen = document.querySelector('.track-row canvas[data-figure]').__figureInspect(); return !seen.waiting && !seen.failure; }, undefined, { timeout: 60000 });

        // The comparison's pictures are of other answers (the scans'), which the next Worker makes again when they are drawn anew.
        const compared = () => page.waitForFunction(() => {
            const shown = [...document.querySelectorAll('canvas[data-figure]')].filter(canvas => canvas.offsetParent && !canvas.closest('.track-row')).map(canvas => canvas.__figureInspect?.());
            return shown.length > 0 && shown.every(seen => seen && !seen.waiting && !seen.failure && seen.pictureId !== null);
        }, undefined, { timeout: 60000 });
        const before = workers.length;
        await showView(page, 'compare');
        await compared();
        await replaced(before);
        const stage = await page.evaluateHandle(() => [...document.querySelectorAll('canvas[data-figure]')].filter(canvas => canvas.offsetParent && !canvas.closest('.track-row'))[0]);
        const lane = await stage.asElement().boundingBox();
        const picture = () => stage.evaluate(canvas => canvas.__figureInspect().pictureId);
        const drawnBefore = await picture();
        await page.mouse.move(lane.x + lane.width * .5, lane.y + lane.height * .4);
        await page.keyboard.down('Control');
        await page.mouse.wheel(0, -400);
        await page.keyboard.up('Control');
        await page.waitForFunction(([canvas, old]) => { const seen = canvas.__figureInspect(); return !seen.waiting && !seen.failure && seen.pictureId !== null && seen.pictureId !== old; }, [stage, drawnBefore], { timeout: 60000 });
        const failed = (await page.evaluate(() => window.__renewalSeen)).filter(message => /error/.test(message.type) || message.error || message.staleSource);
        assert.deepEqual(failed, [], RULE);
        assert.ok((await messages('cursor-answers-result')).length > 0);
        assert.deepEqual(errors, []);
        const sent = await page.evaluate(() => window.__workerSent);
        assert.ok(sent.memory > 0 && sent.memory * 2 <= sent.replies, `${sent.memory} reports of the memory for ${sent.replies} answers. Rule: Python is asked for its memory once the commands pause (docs/architecture.md). Fix: browser/audio.worker.js tellMemory`);
        console.log(`Worker replaced for its memory (${workers.length} in all, ${sent.memory} reports of it for ${sent.replies} answers): the rows stand, and a click, a zoom, a pointer and the comparison are answered by the new one.`);
    } catch (error) {
        fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
        await page.screenshot({ path: path.join(root, 'test-results/renewal-failure.png') }).catch(() => undefined);
        throw new Error('Replacing the Worker for its memory broke the page (staticWorker.ts renew). Screenshot: test-results/renewal-failure.png', { cause: error });
    } finally {
        await page.close();
    }
};
