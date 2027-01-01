const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { showView } = require(path.join(__dirname, '..', 'dist/test/uiSmoke/viewSwitch.js'));

/**
 * The trend view in the browser version (#1475: web/staticSummary.ts): an update is stopped and goes on after a
 * reload with what it had not read, a file written again is read again and no other, and what the page keeps and
 * draws is what the VS Code version's table has (services/summary_index.py, summary_trend.py) of the same folder.
 */
const RATE = 16000, SECONDS = 6;
const NAMES = ['m_20260301_0700.wav', 'm_20260302_0700.wav', 'm_20260303_0700.wav', 'line2/m_20260304_0700.wav', 'untimed.wav'];
const BAD = 'm_20260305_0700.wav';
/** The largest difference of a level [dB] between the browser's Python and the native one. */
const TOLERANCE_DB = 1e-4;

/** Stereo noise of a fixed seed with a 1 kHz tone of `amplitude` in it (16 bit). */
function wav(amplitude, seed) {
    const frames = RATE * SECONDS, bytes = Buffer.alloc(44 + frames * 4);
    bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(2, 22);
    bytes.writeUInt32LE(RATE, 24); bytes.writeUInt32LE(RATE * 4, 28); bytes.writeUInt16LE(4, 32); bytes.writeUInt16LE(16, 34);
    bytes.write('data', 36); bytes.writeUInt32LE(frames * 4, 40);
    let state = seed;
    const noise = () => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return state / 2 ** 31 - 1; };
    for (let i = 0; i < frames; i++) {
        const tone = amplitude * Math.sin(2 * Math.PI * 1000 * i / RATE);
        bytes.writeInt16LE(Math.round(32767 * (tone + 0.02 * noise())), 44 + i * 4);
        bytes.writeInt16LE(Math.round(32767 * (tone / 3 + 0.02 * noise())), 46 + i * 4);
    }
    return bytes;
}

const NATIVE = `
import json, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from services.analysis_engine import file_version
from services.summary_index import SummaryIndex, Target
from services.summary_trend import trend
folder, table, names = Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4:]
index = SummaryIndex(table)
index.build(folder, [Target(name, file_version((folder / name).stat())) for name in names], jobs=1)
rows = index.rows()
index.close()
print(json.dumps({"rows": {f"{row['path']}#{row['channel']}": row["summary"] for row in rows}, "trend": trend(table, {})}))
`;

/** Both alike: the same shape and words, each number within the tolerance. */
function alike(got, wanted, at) {
    if (typeof wanted === 'number') { assert.ok(typeof got === 'number' && Math.abs(got - wanted) <= TOLERANCE_DB, `${at}: ${got}, natively ${wanted}`); return; }
    if (wanted === null || typeof wanted !== 'object') { assert.equal(got, wanted, at); return; }
    assert.deepEqual(Object.keys(got).sort(), Object.keys(wanted).sort(), at);
    for (const key of Object.keys(wanted)) alike(got[key], wanted[key], `${at}.${key}`);
}
/** (A key is of the values' own bits: another build of numpy may make another.) */
const withoutKeys = trend => JSON.parse(JSON.stringify(trend, (name, value) => (/^(key|usualKey)$/.test(name) ? 'kept' : value)));

module.exports = async function auditTrend({ browser, origin, root }) {
    const python = require(path.join(root, 'dist/test/helpers/python.js')).testPython();
    fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
    const scratch = fs.mkdtempSync(path.join(root, 'test-results/trend-')), folder = path.join(scratch, 'machine');
    fs.mkdirSync(path.join(folder, 'line2'), { recursive: true });
    NAMES.forEach((name, index) => fs.writeFileSync(path.join(folder, name), wav(0.05 * (index + 1), index + 1)));
    fs.writeFileSync(path.join(folder, BAD), 'not audio');
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } }), page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const state = page.locator('[data-trend-state]');
    /** Opens the page, the folder and the trend view; what an update would read is said then. */
    const open = async () => {
        await page.goto(origin + '/analyzer/');
        await page.evaluate(() => { window.__trendSeen = []; window.__AWA_HOST__.onMessage(message => window.__trendSeen.push(message)); });
        await page.locator('input[webkitdirectory]').setInputFiles(folder);
        await page.locator('[data-entry-rows] tr.entry-row').first().waitFor({ timeout: 60000 });
        await showView(page, 'trend');
        await page.waitForFunction(() => window.__trendSeen.some(message => message.type === 'summary-result' && message.value?.lines), undefined, { timeout: 120000 });
    };
    const plan = () => page.evaluate(() => window.__trendSeen.filter(message => message.value && 'unchanged' in message.value).at(-1).value);
    const trend = () => page.evaluate(() => window.__trendSeen.filter(message => message.value?.lines).at(-1).value);
    const update = async () => {
        await page.locator('[data-action="trend-update"]').click();
        await page.locator('[data-action="trend-stop"]').waitFor({ timeout: 60000 });
    };
    const ended = async () => {
        await page.locator('[data-action="trend-update"]').waitFor({ timeout: 180000 });
        await page.waitForFunction(() => document.querySelector('[data-trend-state]').textContent === window.__APP_STRINGS__.trendCurrent.replace('{n}', '6'), undefined, { timeout: 60000 });
    };
    /** Every recording's rows as the browser keeps them. */
    const kept = () => page.evaluate(() => new Promise((resolve, reject) => {
        const opened = indexedDB.open('audio-wandas-analyzer', 1);
        opened.onerror = () => reject(opened.error);
        opened.onsuccess = () => {
            const store = opened.result.transaction('entry').objectStore('entry'), names = store.getAllKeys(), values = store.getAll();
            values.onsuccess = () => { opened.result.close(); resolve(names.result.flatMap((name, at) => (String(name).startsWith('awa.summary.v1:') ? [values.result[at].rows] : []))); };
        };
    }));
    try {
        await open();
        assert.deepEqual([(await plan()).new, (await plan()).secondsPerRow], [6, null], 'Rule: opening the view reads no recording. Fix: staticSummary.ts plan');
        await update();
        // (The word before the counts is the locale's.)
        await page.waitForFunction(() => /[1-5] \/ 6/.test(document.querySelector('[data-trend-state]').textContent), undefined, { timeout: 180000 });
        await page.locator('[data-action="trend-stop"]').click();
        await page.locator('[data-action="trend-update"]').waitFor({ timeout: 5000 });
        // (The browser says so a moment after the page ended it: a Worker in the middle of Python's work is not gone at once.)
        for (const since = Date.now(); page.workers().length > 1 && Date.now() - since < 10000;) await page.waitForTimeout(50);
        assert.equal(page.workers().length, 1, 'Rule: the Worker that reads the recordings ends with the update. Fix: staticSummary.ts finish');
        const stoppedWith = (await kept()).length;
        assert.ok(stoppedWith >= 1 && stoppedWith < NAMES.length, `${stoppedWith} recordings kept when stopped (${await state.innerText()})`);

        await open();
        assert.equal((await plan()).unchanged, stoppedWith, 'Rule: what was read before the page was left is not read again. Fix: staticSummary.ts look');
        assert.ok((await plan()).secondsPerRow > 0, 'the time is told from the recordings read before');
        await update();
        await ended();
        const native = spawnSync(python.command, [...python.args, '-c', NATIVE, path.join(root, 'python-backend'), folder, path.join(scratch, 'table.sqlite'), ...NAMES, BAD], { encoding: 'utf8', maxBuffer: 2 ** 26 });
        assert.equal(native.status, 0, native.stderr);
        const wanted = JSON.parse(native.stdout.trim().split('\n').at(-1));
        const byContent = new Map((await kept()).map(rows => [rows[0].summary.contentId, rows]));
        assert.equal(byContent.size, NAMES.length);
        let values = 0;
        for (const [name, summary] of Object.entries(wanted.rows)) {
            if (!summary) continue;
            alike(byContent.get(summary.contentId)?.[Number(name.split('#')[1])].summary, summary, name);
            values++;
        }
        assert.equal(values, NAMES.length * 2);
        const shown = await trend();
        assert.equal(shown.failures.length, 1);
        assert.equal(shown.failures[0].path, BAD);
        alike(withoutKeys({ ...shown, failures: [] }), withoutKeys({ ...wanted.trend, failures: [] }), 'trend');
        await page.waitForFunction(() => {
            const seen = document.querySelector('[data-trend-figure] canvas[data-figure]')?.__figureInspect?.();
            return seen && !seen.waiting && !seen.failure && seen.lanes.some(lane => lane.lines.length) && seen.lanes.some(lane => lane.image);
        }, undefined, { timeout: 60000 });
        await page.screenshot({ path: path.join(root, 'test-results/browser-trend.png') });

        // One recording written again: it alone is read (and the file that is no audio, tried again on every visit).
        fs.writeFileSync(path.join(folder, NAMES[0]), wav(0.4, 9));
        await open();
        assert.deepEqual([(await plan()).new, (await plan()).unchanged], [2, 4], 'Rule: a file written again is read again, and no other. Fix: staticSummary.ts contentKey');
        await update();
        await ended();
        assert.equal((await kept()).length, NAMES.length + 1);
        assert.deepEqual(errors, []);
        console.log(`Trend in the page: stopped after ${stoppedWith} of 6, gone on after a reload, a file written again read again, and ${values} channels' summaries as the native table has them.`);
    } catch (error) {
        await page.screenshot({ path: path.join(root, 'test-results/trend-failure.png') }).catch(() => undefined);
        throw new Error('The browser version\'s trend broke (web/staticSummary.ts, browser_service.py). Screenshot: test-results/trend-failure.png', { cause: error });
    } finally {
        await context.close();
        fs.rmSync(scratch, { recursive: true, force: true });
    }
};
