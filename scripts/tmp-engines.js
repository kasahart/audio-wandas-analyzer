const fs = require('node:fs'), http = require('node:http'), path = require('node:path'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'), base = path.join(root, 'browser-dist');
const engine = process.env.ENGINE || 'chromium', only = (process.env.ONLY || 'journey,renewal,multi,hour,big,flac').split(',');
const pw = require('@playwright/test');
const { showView } = require(path.join(root, 'dist/test/uiSmoke/viewSwitch.js'));
const say = (name, ok, text) => { const line = `${engine}/${process.platform} ${name}: ${ok ? 'OK' : 'FAIL'} ${String(text)}`.replace(/\u001b\[\d+m/g, '').slice(0, 3000); console.log(line); if (process.env.CI) console.log(`::${ok ? 'notice' : 'error'} title=${name}::${line.replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`); };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer((req, res) => {
    let p = new URL(req.url, 'http://local').pathname.replace(/^\/analyzer/, ''); if (p.endsWith('/')) p += 'index.html';
    fs.readFile(path.resolve(base, '.' + decodeURIComponent(p)), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.setHeader('Content-Type', types[path.extname(p)] || 'application/octet-stream'); res.end(d); });
});
/** A 16-bit 48 kHz stereo WAV of noise and a tone, one second repeated. */
function wav(file, seconds) {
    const rate = 48000, second = Buffer.alloc(rate * 4), head = Buffer.alloc(44), size = seconds * rate * 4;
    for (let i = 0; i < rate; i++) for (const c of [0, 1]) second.writeInt16LE(Math.round(3000 * (Math.random() - 0.5) + 8000 * Math.sin(2 * Math.PI * (c ? 1000 : 440) * i / rate)), i * 4 + c * 2);
    head.write('RIFF'); head.writeUInt32LE(size + 36, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
    head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(size, 40);
    const out = fs.openSync(file, 'w'); fs.writeSync(out, head); const minute = Buffer.concat(Array(60).fill(second));
    for (let left = seconds; left > 0; left -= 60) fs.writeSync(out, minute, 0, Math.min(60, left) * rate * 4);
    fs.closeSync(out); return file;
}
(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const origin = `http://127.0.0.1:${server.address().port}`, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'engines-'));
    fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
    const launch = () => pw[engine].launch({ headless: true, ...(engine === 'chromium' ? { executablePath: process.env.AWA_CHROMIUM_EXECUTABLE || undefined, args: ['--mute-audio'] } : {}) });
    const long = async (name, file) => {
        const browser = await launch(), page = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale: 'en-US' });
        const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('crash', () => errors.push('PAGE CRASHED'));
        const words = () => page.evaluate(() => [...document.querySelectorAll('[role="status"], #task-status, #hint-footer, [data-stage-note], .track-row')].map(e => e.innerText.trim()).filter(Boolean).join(' | ').slice(0, 700)).catch(e => 'page gone: ' + e.message);
        let at = 'open';
        try {
            await page.addInitScript(() => { window.__heap = 0; window.Worker = class extends Worker { constructor(...a) { super(...a); this.addEventListener('message', ({ data }) => { if (data.memory) window.__heap = JSON.stringify(data.memory); }); } }; });
            await page.goto(origin + '/analyzer/');
            await page.waitForFunction(() => /ready/i.test(document.querySelector('[data-python-state]')?.textContent ?? ''), null, { timeout: 180000 });
            const started = Date.now();
            await page.locator('input[data-action="browser-open-wav"]').setInputFiles(file);
            const drawn = () => page.waitForFunction(() => { const seen = [...document.querySelectorAll('.track-row canvas[data-figure]')].map(c => c.__figureInspect?.()); return seen.length === 2 && seen.every(s => s && !s.waiting && !s.failure && s.pictureId !== null && s.lanes.some(l => l.image)); }, null, { timeout: 400000 });
            await drawn();
            const opened = (Date.now() - started) / 1000;
            at = 'zoom';
            const box = await page.locator('.track-row canvas[data-figure]').first().boundingBox();
            await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.25);
            await page.keyboard.down('Control'); for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -400); await page.keyboard.up('Control');
            await page.waitForTimeout(500); await drawn();
            at = 'play';
            await page.evaluate(() => document.querySelectorAll('audio').forEach(a => { a.muted = true; }));
            await page.locator('[data-action="toggle-playback"]').first().click();
            const plays = await page.waitForFunction(() => [...document.querySelectorAll('audio')].some(a => !a.paused && a.currentTime > 0.3), null, { timeout: 30000 }).then(() => true, () => false);
            const sound = await page.evaluate(() => [...document.querySelectorAll('audio')].map(a => [a.paused, a.currentTime, a.error?.message ?? null, a.readyState, (a.currentSrc || '').slice(0, 12)]));
            say(`${name} opened, zoomed, played`, plays && !errors.length, `${opened.toFixed(1)} s to draw; plays ${plays} ${JSON.stringify(sound)}; heap ${await page.evaluate(() => window.__heap)}; errors ${errors.join('; ')}`);
            at = 'filter';
            await page.keyboard.press('Escape'); await showView(page, 'compare');
            await page.waitForTimeout(2000);
            const fold = page.locator('[data-action="stage-steps"][aria-expanded="false"]'); if (await fold.count()) await fold.click({ timeout: 10000 });
            const bar = page.locator('.track-stage-bar'); await bar.waitFor({ timeout: 60000 });
            await bar.locator('[data-action="step-add"]').click({ timeout: 60000 }); await bar.locator('[data-action="step-add-op"][data-op="wandas.audio.lowpass_filter"]').click({ timeout: 30000 });
            const t = Date.now(); await page.waitForTimeout(3000);
            const end = await page.waitForFunction(() => { const s = document.querySelector('[data-stage-figure] canvas[data-figure]')?.__figureInspect?.(); const said = document.querySelector('.track-stage')?.innerText ?? ''; return (s && !s.waiting && s.pictureId !== null) ? 'drawn' : /memory/i.test(said) ? 'refused' : null; }, null, { timeout: 240000 }).then(h => h.jsonValue(), () => 'still going after 240 s');
            say(`${name} filter over the whole`, !errors.length && end !== 'still going after 240 s', `${end} after ${((Date.now() - t) / 1000).toFixed(0)} s; ${await page.evaluate(() => (document.querySelector('.track-stage')?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 600))}; heap ${await page.evaluate(() => window.__heap)}; errors ${errors.join('; ')}`);
        } catch (error) { say(`${name} at ${at}`, false, `${error.message.slice(0, 700)} -- on the page: ${await words()} -- errors ${errors.join('; ')}`); }
        finally { await page.screenshot({ path: path.join(root, `test-results/${name}.png`) }).catch(() => undefined); await browser.close().catch(() => undefined); }
    };
    for (const name of ['journey', 'renewal']) if (only.includes(name)) {
        const browser = await launch(), t = Date.now();
        const pinned = { newPage: (o = {}) => browser.newPage({ locale: 'en-US', ...o }), newContext: (o = {}) => browser.newContext({ locale: 'en-US', ...o }) };
        try { await require(`./test-browser-${name}.js`)({ browser: pinned, origin, root }); say(name, true, `${((Date.now() - t) / 1000).toFixed(0)} s`); }
        catch (error) { say(name, false, `${error.message} ${error.cause?.message ?? ''}`); }
        finally { await browser.close().catch(() => undefined); }
    }
    if (only.includes('hour')) await long('hour-wav', wav(path.join(tmp, 'hour.wav'), 3600));
    if (only.includes('flac')) {
        const source = path.join(tmp, 'hour.wav'); if (!fs.existsSync(source)) wav(source, 3600);
        const made = spawnSync(process.env.PYTHON || 'python', ['-c', 'import sys,soundfile as s\nwith s.SoundFile(sys.argv[1]) as i, s.SoundFile(sys.argv[2],"w",i.samplerate,i.channels,"PCM_16",format="FLAC") as o:\n  for b in i.blocks(1<<20,dtype="int16"): o.write(b)', source, path.join(tmp, 'hour.flac')], { encoding: 'utf8' });
        if (made.status === 0) await long('hour-flac', path.join(tmp, 'hour.flac')); else say('hour-flac', false, made.stderr);
    }
    fs.rmSync(path.join(tmp, 'hour.wav'), { force: true });
    if (only.includes('big')) await long('2GiB-wav', wav(path.join(tmp, 'big.wav'), 11000));
    fs.rmSync(tmp, { recursive: true, force: true }); server.close(); process.exit(0);
})().catch(e => { say('script', false, e.stack); process.exit(1); });
