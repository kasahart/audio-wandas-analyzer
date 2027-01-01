const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
// Views are switched through the UI tests' one helper (src/test/uiSmoke/viewSwitch.ts, compiled by build:browser).
const { showView } = require(path.join(__dirname, '..', 'dist/test/uiSmoke/viewSwitch.js'));

/**
 * Runs the Python the tests use, found as the extension finds it (dist/test/helpers/python.js, compiled by
 * build:browser): a command and its own arguments (`py -3`), then `args`.
 */
const runPython = (root, args, options) => {
    const python = require(path.join(root, 'dist/test/helpers/python.js')).testPython();
    if (!python) throw new Error('no Python found (dist/test/helpers/python.js testPython)');
    return spawnSync(python.command, [...python.args, ...args], options);
};

/** Every track taken off with its lane's × (the entry table replaced the selection panel's clear-all), until none is left. */
async function removeAllTracks(page, act = 'click') {
    for (let left = await page.locator('.track-row').count(); left > 0; left = await page.locator('.track-row').count()) {
        await page.locator('.track-row [data-action="remove-track"]').first()[act]();
        await page.waitForFunction(count => document.querySelectorAll('.track-row').length < count, left);
    }
}

/** What a row's answers reply says of what was kept (the keys themselves are each host's own). */
const kept=m=>({windowSize:m.windowSize,hopSize:m.hopSize,windowed:m.windowed,sampleRateHz:m.sampleRateHz,durationSeconds:m.durationSeconds,channels:m.channels.map(c=>({channelIndex:c.channelIndex,level:c.level,unit:c.unit,signal:typeof c.signal,image:typeof c.image}))});
/** Where a lane of the first track's drawn row sits on the page. */
const rowBox=async(target,lane='wave')=>(await target.waitForFunction(id=>{const canvas=[...document.querySelectorAll('[id^="track-row-figure-"]')].find(node=>/^track-row-figure-\d+$/.test(node.id))?.querySelector('canvas[data-figure]'),seen=canvas?.__figureInspect?.();const found=seen&&!seen.waiting&&seen.pictureId!==null&&seen.lanes.find(item=>item.id===id);if(!found)return null;const box=canvas.getBoundingClientRect();return{x:box.left+found.frame.left,y:box.top+found.frame.top,width:found.frame.width,height:found.frame.height};},lane,{timeout:120000})).jsonValue();

module.exports = async function auditMulti({ browser, origin, root, nativeResults, compare }) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
        const OriginalWorker = window.Worker;
        window.__workers = [];
        window.Worker = class extends OriginalWorker {
            constructor(...args) { super(...args); window.__workers.push(this); }
        };
    });
    await page.route('**/audio.worker.js', route => route.fulfill({contentType:'text/javascript',body:
        fs.readFileSync(path.join(root,'browser/audio.worker.js'),'utf8')
        + '\nself.addEventListener("message", event => {if(event.data.cmd === "__test_throw") throw new Error("intentional-multi-worker-failure");});'}));
    try {
        await page.goto(origin + '/analyzer/');
        await page.evaluate(() => {
            window.__multiIn = []; window.__multiOut = [];
            window.__AWA_HOST__.onMessage(message => window.__multiIn.push(message));
            const original = window.__AWA_HOST__.postMessage;
            window.__AWA_HOST__.postMessage = message => { window.__multiOut.push(message); original(message); };
        });
        const fixture = name => path.join(root,'src/test/fixtures',name);
        // The page speaks the browser's language: its own strings say what it shows, not assumed English.
        const S = await page.evaluate(() => window.__APP_STRINGS__);
        const tracks = count => S.browserReady.replace('{count}', String(count));
        const picker = page.locator('input[data-action="browser-open-wav"]');
        const status = page.locator('span[role="status"]');
        assert.equal(await picker.evaluate(input=>input.multiple),true);
        await picker.setInputFiles([fixture('short-stereo.wav'),fixture('changing-stereo.wav')]);
        await status.filter({hasText:tracks(2)}).waitFor({timeout:120000});
        assert.equal(await page.locator('.track-row').count(),2);
        assert.equal(await page.evaluate(()=>window.__workers.length),1,'one shared Python runtime');
        // The analysis is a recording's summary (no picture in it); each row asks for its answers at once.
        const initial = await page.evaluate(()=>window.__multiIn.filter(m=>m.type==='analysis-update').at(-1).results);
        for(let i=0;i<2;i++) compare(nativeResults[i][0].channels,initial[i].channels,`multi.summary[${i}]`);
        await page.waitForFunction(()=>new Set(window.__multiIn.filter(m=>m.type==='track-answers-result'&&m.windowSize>0).map(m=>m.filePath)).size===2,undefined,{timeout:120000});
        await page.locator('[data-action="spectrogram-settings"]').click();
        await page.locator('#spec-auto').uncheck();await page.locator('#spec-nfft').selectOption('256');await page.locator('#spec-overlap').selectOption('75');
        await page.evaluate(()=>window.__multiIn=[]);await page.locator('#spec-apply').click();
        await page.waitForFunction(()=>new Set(window.__multiIn.filter(m=>m.type==='track-answers-result'&&m.windowSize===256&&m.hopSize===64&&m.channels.every(c=>typeof c.image==='string')).map(m=>m.filePath)).size===2,undefined,{timeout:120000});
        const detail = await page.evaluate(()=>window.__multiIn.filter(m=>m.type==='track-answers-result'&&m.windowSize===256&&m.channels.every(c=>typeof c.image==='string')));
        // What each row's reply says was kept, against the native backend's (the values kept are compared by the
        // parity script's row picture; here the page's own route to them).
        for(let i=0;i<2;i++) compare(kept(nativeResults[i][1]),kept(detail.findLast(m=>m.filePath===initial[i].filePath)),`multi.STFT[${i}]`);
        await rowBox(page,'spectrogram');
        await page.screenshot({path:path.join(root,'test-results/browser-multi-stft.png'),fullPage:true});
        // The pair view goes through the same session controller to the Worker's pair-answers command: the reply
        // names each response's three kept lines, and the Figure draws them (a lane each: gain, phase, coherence).
        await page.locator('[data-action="set-pair-reference"]').first().click();
        await page.waitForFunction(()=>window.__multiIn.some(m=>m.type==='pair-answers-result'),undefined,{timeout:120000});
        const pair = await page.evaluate(()=>window.__multiIn.filter(m=>m.type==='pair-answers-result').at(-1));
        assert.equal(pair.nFft,256);assert.equal(pair.responses.length,3);
        assert.ok(pair.responses.every(r=>r.status==='ok'&&r.averages>=8&&typeof r.keys?.gain==='string'),JSON.stringify(pair.responses.map(r=>[r.status,r.averages])));
        await page.waitForFunction(()=>{const seen=document.querySelector('#pair-spectrum-figure canvas[data-figure]')?.__figureInspect?.();return !!seen&&!seen.waiting&&seen.pictureId!==null&&seen.lanes.length===3&&seen.lanes.every(lane=>lane.lines.length===3);},undefined,{timeout:120000});
        const averages = S.pairAverages.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{n\\}', '\\d+');
        assert.match(await page.locator('#pair-spectrum-summary').innerText(),new RegExp(`^H1 · ${averages} · Δf \\d+(\\.\\d+)? Hz · \\d\\.\\d\\d–\\d\\.\\d\\d s$`));
        assert.equal(await page.locator('[data-action="spectrum-octave-3"]').isDisabled(),true);
        await page.screenshot({path:path.join(root,'test-results/browser-multi-pair.png'),fullPage:true});
        await page.locator('[data-action="set-pair-reference"]').first().click();
        assert.equal(await page.locator('#pair-spectrum-wrap').isVisible(),false);
        console.log('Pair view: H1/γ² for',pair.responses.length,'responses against the first lane,',pair.responses[0].averages,'averages.');
        await showView(page, 'tracks');
        // One track plays at a time, so a track has no mute of its own.
        assert.equal(await page.locator('[data-action="toggle-mute"]').count(),0);
        // The offset is in the lane's time offset menu.
        await page.locator('.track-row .track-more > summary').first().click();
        await page.locator('[data-action="offset-up"]').first().click();
        assert.match(await page.locator('#offset-val-0').innerText(),/0\.010/);
        const box = await rowBox(page);assert.ok(box);
        // A plain drag on a track sets the loop (Alt+drag is the box zoom there).
        await page.mouse.move(box.x+box.width*.21,box.y+box.height*.5);await page.mouse.down();
        await page.mouse.move(box.x+box.width*.63,box.y+box.height*.5,{steps:5});await page.mouse.up();
        await page.locator('#export-menu > summary').click();
        // As a browser that writes to no picked file does it: the regions in one download.
        await page.evaluate(()=>{window.showSaveFilePicker=undefined;});
        const [download] = await Promise.all([page.waitForEvent('download'),page.locator('[data-action="export-wav"]').click()]);
        assert.equal(download.suggestedFilename(),'selected-regions.zip');
        const selection = await page.evaluate(()=>window.__multiOut.filter(m=>m.type==='export-wav-loop').at(-1));
        assert.equal(selection.fileRegions.length,2);
        const first = selection.fileRegions.find(r=>r.filePath===initial[0].filePath);
        assert.equal(first.endNorm,1);assert.ok(Math.abs(first.startNorm-(selection.startNorm*2.5-.01))<1e-8);
        const checked = runPython(root, ['-c',[
            'import sys,json,zipfile,io,numpy as np,soundfile as sf',
            'z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None',
            'regions=json.loads(sys.argv[2]); paths=json.loads(sys.argv[3])',
            'counts=[]',
            'for region,name,stem in zip(regions,z.namelist(),["short-stereo","changing-stereo"],strict=True):',
            ' source,rate=sf.read(paths[region["filePath"]],always_2d=True)',
            ' output,out_rate=sf.read(io.BytesIO(z.read(name)),always_2d=True)',
            ' a,b=(int(region[key]*len(source)) for key in ("startNorm","endNorm"))',
            ' assert name==f"{stem}_loop_{a/rate:.3f}-{b/rate:.3f}s.wav", name',
            ' assert out_rate==rate==8000 and output.shape==(b-a,2)',
            ' assert sf.info(io.BytesIO(z.read(name))).subtype=="PCM_16"',
            ' assert np.array_equal(output,source[a:b]); counts.append(len(output))',
            'print(json.dumps(counts))',
        ].join('\n'),await download.path(),JSON.stringify(selection.fileRegions),JSON.stringify(Object.fromEntries(initial.map((r,i)=>[r.filePath,fixture(i?'changing-stereo.wav':'short-stereo.wav')])) )],{encoding:'utf8'});
        assert.equal(checked.status,0,checked.stderr);console.log('Multi-track global-time/offset WAV ZIP exact samples:',checked.stdout.trim());
        // Shared generators feed both save adapters; inspect real downloaded UTF-8 files.
        async function exportReport(choice, extension) {
            // The export menu closes after each export: open it again. The format is asked in the page, not a browser prompt.
            const menu = page.locator('details').filter({ has: page.locator('[data-action="export-report"]') });
            if (!await menu.evaluate(node => node.open)) await menu.locator('summary').click();
            await page.locator('[data-action="export-report"]').click();
            const [report] = await Promise.all([page.waitForEvent('download'), page.locator('[data-web-choice] button').nth(Number(choice) - 1).click()]);
            assert.equal(report.suggestedFilename(), 'short-stereo.' + extension);
            return fs.readFileSync(await report.path(), 'utf8');
        }
        const markdown = await exportReport('1', 'md');
        assert.match(markdown, /## Source paths/); assert.match(markdown, /^- short-stereo\.wav: short-stereo\.wav$/m);
        const notebook = JSON.parse(await exportReport('2', 'ipynb'));
        assert.equal(notebook.nbformat, 4);
        const code = notebook.cells.filter(cell => cell.cell_type === 'code').map(cell => cell.source.join('')).join('\n');
        assert.match(code, /wd.read\("short-stereo.wav"\)/); assert.ok(!code.includes('/sources/'));
        const syntax = runPython(root, ['-c', 'import sys; compile(sys.stdin.read(), "export.ipynb", "exec")'], {input:code,encoding:'utf8'});
        assert.equal(syntax.status, 0, syntax.stderr);
        // Cancelled: Esc closes the format choice and nothing is downloaded.
        const reportMenu = page.locator('details').filter({ has: page.locator('[data-action="export-report"]') });
        if (!await reportMenu.evaluate(node => node.open)) await reportMenu.locator('summary').click();
        await page.locator('[data-action="export-report"]').click();
        await page.locator('[data-web-choice]').waitFor();
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('[data-web-choice]').count(), 0);
        if (await reportMenu.evaluate(node => node.open)) await reportMenu.locator('summary').click();
        await page.locator('[data-action="toggle-playback"]').last().click();
        await page.waitForFunction(()=>!document.querySelectorAll('audio')[1].paused);
        await page.locator('[data-action="stop-playback"]').last().click();
        await page.waitForFunction(()=>[...document.querySelectorAll('audio')].every(x=>x.paused),null,{timeout:2000});
        const firstUrl=await page.locator('audio').first().getAttribute('src');
        await picker.setInputFiles(fixture('short-stereo.wav'));
        await status.filter({hasText:tracks(3)}).waitFor();
        assert.equal(await page.locator('.track-row').count(),3);
        assert.equal(await page.locator('audio').first().getAttribute('src'),firstUrl);
        assert.match(await page.locator('#offset-val-0').innerText(),/0\.010/);
        const removedUrl=await page.locator('audio').last().getAttribute('src');
        await page.locator('[data-action="remove-track"]').last().click();
        assert.equal(await page.locator('.track-row').count(),2);
        assert.equal(await page.evaluate(async u=>{try{await fetch(u);return true;}catch{return false;}},removedUrl),false);
        const bytes=fs.readFileSync(fixture('short-stereo.wav'));
        await picker.setInputFiles([{name:'bad.wav',mimeType:'audio/wav',buffer:Buffer.from('invalid')},{name:'added.wav',mimeType:'audio/wav',buffer:bytes}]);
        await status.filter({hasText:'Unable to read audio'}).waitFor();assert.equal(await page.locator('.track-row').count(),3);
        await picker.setInputFiles(Array.from({length:6},(_,i)=>({name:`additional-${i}.wav`,mimeType:'audio/wav',buffer:bytes})));
        await status.filter({hasText:S.browserAggregateLimit.replace('{count}','8')}).waitFor();assert.equal(await page.locator('.track-row').count(),8);
        assert.equal(await page.evaluate(()=>window.__workers.length),1);
        // Rows are drawn (and ask for their answers) near the view only: each is scrolled to before its picture is checked.
        // A row is one Figure per channel; its spectrogram lane is painted when the lane's frame holds pixels.
        const waitStftPainted = async () => {
            assert.equal(await page.locator('.track-row-figure').count(), 16);
            for (let row = 0; row < 8; row++) {
                await page.locator('.track-row').nth(row).scrollIntoViewIfNeeded();
                await page.waitForFunction((index) => {
                    const canvases = Array.from(document.querySelectorAll('.track-row')[index].querySelectorAll('.track-row-figure canvas[data-figure]'));
                    return canvases.length === 2 && canvases.every(canvas => {
                        const seen = canvas.__figureInspect?.();
                        const lane = seen && !seen.waiting && seen.pictureId !== null && seen.lanes.find(item => item.id === 'spectrogram');
                        if (!lane) return false;
                        const scale = canvas.width / canvas.getBoundingClientRect().width;
                        const pixels = canvas.getContext('2d').getImageData(Math.ceil(lane.frame.left * scale), Math.ceil(lane.frame.top * scale),
                            Math.max(1, Math.floor(lane.frame.width * scale / 2)), Math.max(1, Math.floor(lane.frame.height * scale) - 1)).data;
                        return pixels.some((value, i) => i % 4 === 3 && value > 0);
                    });
                }, row, {timeout:30000});
            }
        };
        await waitStftPainted();
        await page.locator('[data-action="remove-track"]').last().click();
        await picker.setInputFiles({name:'replacement.wav',mimeType:'audio/wav',buffer:bytes});
        await status.filter({hasText:tracks(8)}).waitFor();
        await waitStftPainted();
        console.log('Eight-track STFT remove/add: all 16 row pictures drawn again.');
        await page.evaluate(()=>window.__workers[0].postMessage({cmd:'__test_throw',requestId:'test-fault'}));
        await status.filter({hasText:S.browserWorkerFailed}).waitFor();assert.equal(await page.locator('.track-row').count(),0);
        assert.equal(await page.evaluate(async u=>{try{await fetch(u);return true;}catch{return false;}},firstUrl),false);
        await picker.setInputFiles(fixture('changing-stereo.wav'));await status.filter({hasText:tracks(1)}).waitFor({timeout:120000});
        await removeAllTracks(page);assert.equal(await page.locator('.track-row').count(),0);
        assert.ok(errors.every(error=>error.includes('intentional-multi-worker-failure')),errors.join('\n'));
        await page.reload();
        assert.equal(await page.locator('.track-row').count(),0,'audio is never persisted');
        const preferences = await page.evaluate(() => ({ settings: window.__APP_STATE__.spectrogramSettings, view: window.__AWA_HOST__.getState() }));
        assert.equal(preferences.settings.stft.nFft,256); assert.equal(preferences.settings.stft.overlapPercent,75);
        assert.equal(preferences.settings.auto,false);
        const context = await browser.newContext({locale:'ja-JP'});
        try {
            const japanese = await context.newPage(); await japanese.goto(origin+'/analyzer/');
            assert.equal(await japanese.locator('html').getAttribute('lang'),'ja');
            assert.equal(await japanese.locator('input[data-action="browser-open-wav"]').count(),1);
            assert.equal(await japanese.evaluate(()=>window.__APP_STRINGS__.btnExportReport),'レポート（Markdown か Notebook）');
            await japanese.locator('input[data-action="browser-open-wav"]').setInputFiles({name:'測定.wav',mimeType:'audio/wav',buffer:bytes});
            await japanese.locator('span[role="status"]').filter({hasText:'波形の準備完了'}).waitFor({timeout:120000});
            await japanese.locator('#export-menu > summary').click();
            await japanese.locator('[data-action="export-report"]').click();
            assert.match(await japanese.locator('[data-web-choice]').getAttribute('aria-label'),/レポート形式を選択/);
            const [report] = await Promise.all([japanese.waitForEvent('download'),japanese.locator('[data-web-choice] button').first().click()]);
            assert.equal(report.suggestedFilename(),'測定.md'); assert.match(fs.readFileSync(await report.path(),'utf8'),/測定.wav/);
            await removeAllTracks(japanese);
        } finally { await context.close(); }
        console.log('Multi-track lifecycle, shared WAV names, real Markdown/notebook downloads and Python syntax, report cancel, persisted STFT/display mode and Japanese browser locale/Unicode report passed.');
    } finally { await page.close(); }
};
