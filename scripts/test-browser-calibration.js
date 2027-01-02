const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Calibration as a user enters it in the browser version (#1471): through the page's own questions, computed by the
 * real Worker, and kept by the browser over a reload. (That a calibrated answer's numbers are the native ones is
 * test-browser-auto-96k.js.)
 */

const RATE = 16000, FACTOR = 10, OTHER = 20;

/** A mono 16-bit WAV of a 1 kHz tone of `amplitude` (full scale 1). */
function toneWav(amplitude) {
    const frames = RATE, bytes = Buffer.alloc(44 + frames * 2);
    bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(RATE, 24); bytes.writeUInt32LE(RATE * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
    bytes.write('data', 36); bytes.writeUInt32LE(frames * 2, 40);
    for (let i = 0; i < frames; i++) bytes.writeInt16LE(Math.round(32768 * amplitude * Math.sin(2 * Math.PI * 1000 * i / RATE)), 44 + i * 2);
    return bytes;
}
/** The level of the tone's peak in dB SPL, to the header's one decimal. */
const peakLevel = (amplitude, factor) => (20 * Math.log10(amplitude * factor / 2e-5)).toFixed(1);

module.exports = async function auditCalibration({ browser, origin, root }) {
    fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
    const folder = fs.mkdtempSync(path.join(root, 'test-results/calibration-folder-'));
    fs.writeFileSync(path.join(folder, 'a.wav'), toneWav(0.1));
    fs.writeFileSync(path.join(folder, 'b.wav'), toneWav(0.25));
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    /** Opens the folder, and compares both recordings, so that they are tracks (after a reload the folder's stored session brings them back). */
    const open = async press => {
        const S = await page.evaluate(() => window.__APP_STRINGS__);
        await page.locator('input[webkitdirectory]').setInputFiles(folder);
        for (const name of ['a.wav', 'b.wav']) {
            const row = page.locator('[data-entry-rows] tr.entry-row').filter({ hasText: name });
            if (press) await row.locator('.role-cell.slot-more').click();
            await track(name).waitFor({ timeout: 120000 });
        }
        return S;
    };
    const track = name => page.locator('.track-row').filter({ hasText: name });
    const box = page.locator('[data-web-choice]');
    /** Types a value into the open question that is titled so, and presses Enter. */
    const type = async (title, value) => {
        const field = page.locator(`[data-web-choice][aria-label^="${title}"] input`);
        await field.fill(value);
        await field.press('Enter');
    };
    /** The track's header says this level, and its row is drawn under the calibration it is of (nothing waits, nothing failed). */
    const level = async (name, value) => {
        await track(name).locator('.track-meta').filter({ hasText: `${value} dB SPL` }).waitFor({ timeout: 60000 });
        await page.waitForFunction(of => {
            const row = [...document.querySelectorAll('.track-row')].find(each => each.textContent.includes(of));
            const seen = row?.querySelector('canvas[data-figure]')?.__figureInspect?.();
            return seen && !seen.waiting && !seen.failure && seen.lanes.some(lane => lane.image) && JSON.stringify(seen.lanes).includes('dB SPL');
        }, name, { timeout: 60000 });
    };
    try {
        await page.goto(origin + '/analyzer/');
        const S = await open(true);
        const title = template => template.split('{')[0];

        await track('a.wav').locator('[data-action="configure-calibration"]').click();
        await box.getByRole('button').first().click();
        await box.getByRole('button', { name: S.calModeCalibratedLabel }).first().click();
        // What cannot be a factor is refused where it is typed, and the question stays.
        await type(title(S.calFactorTitle), '-1');
        assert.equal(await box.locator('input').getAttribute('aria-invalid'), 'true', 'Rule: a factor below 0 is refused in the question. Fix: askText (runtime/web/staticDialogs.ts)');
        await type(title(S.calFactorTitle), String(FACTOR));
        await type(title(S.calUnitTitle), 'Pa');
        await type(title(S.calReferenceTitle), '0.00002');
        await level('a.wav', peakLevel(0.1, FACTOR));
        assert.equal(await track('b.wav').locator('.track-meta').filter({ hasText: 'dB SPL' }).count(), 0, 'the other recording is as it was');

        // Calibrate all, written over the one entered above as well.
        await page.locator('[data-entry-more] > summary').click();
        await page.locator('[data-action="entry-calibrate-all"]').click();
        await box.getByRole('button').last().click({ timeout: 60000 });
        await type(title(S.bulkCalTitle), String(OTHER));
        await type(title(S.bulkCalTitle), 'Pa');
        await type(title(S.bulkCalTitle), '0.00002');
        await box.getByRole('button', { name: S.bulkCalApply }).click();
        await level('a.wav', peakLevel(0.1, OTHER));
        await level('b.wav', peakLevel(0.25, OTHER));
        // The notice's Undo puts both back as they were.
        await page.locator('[data-web-offer]').getByRole('button', { name: S.bulkCalUndo }).click();
        await level('a.wav', peakLevel(0.1, FACTOR));
        await track('b.wav').locator('.track-meta').filter({ hasNotText: 'dB SPL' }).waitFor({ timeout: 60000 });

        await page.reload();
        await open(false);
        await level('a.wav', peakLevel(0.1, FACTOR));
        assert.deepEqual(errors, []);
        console.log('Calibration entered in the page: levels in dB SPL, a refused factor, Calibrate all with its undo, and kept over a reload passed.');
    } catch (error) {
        await page.screenshot({ path: path.join(root, 'test-results/calibration-failure.png') }).catch(() => undefined);
        throw new Error('The browser version\'s calibration broke (staticCalibration.ts, staticDialogs.ts, staticHost.ts recalibrate()). Screenshot: test-results/calibration-failure.png', { cause: error });
    } finally {
        await page.close();
        fs.rmSync(folder, { recursive: true, force: true });
    }
};
