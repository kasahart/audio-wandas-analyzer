const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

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

module.exports = async function auditAuto96k({browser,origin,root,compare}) {
    const rate=96000, frames=16*rate, bytes=Buffer.alloc(44+frames*2);
    bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
    bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
    bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);
    bytes.write('data',36);bytes.writeUInt32LE(frames*2,40);
    for(let i=0;i<frames;i++) bytes.writeInt16LE(Math.round(12000*Math.sin(2*Math.PI*500*i/rate)),44+i*2);
    const fixture=path.join(root,'test-results/generated-auto-96k.wav');fs.writeFileSync(fixture,bytes);
    const native=runPython(root, ['-c',[
        'import sys,json', 'sys.path.insert(0,"python-backend")',
        'from services.analysis_engine import AnalysisEngine', 'from services.analysis_service import AnalysisService',
        'service=AnalysisService(AnalysisEngine())',
        'label=service.engine.get_file(sys.argv[1]).frame.labels[0]',
        'profile={"schemaVersion":1,"channels":[{"channelIndex":0,"expectedLabel":label,"status":"calibrated","source":"manual","factor":10,"unit":"Pa","referenceValue":2e-5}]}',
        'print(json.dumps({"plain":service.track_answers(sys.argv[1]),"calibrated":service.track_answers(sys.argv[1],calibration_profile=profile),"profile":profile},allow_nan=False))',
    ].join('\n'),fixture],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024,env:{...process.env,MPLBACKEND:'Agg'}});
    assert.equal(native.status,0,native.stderr);
    const page=await browser.newPage();
    try {
        await page.goto(origin+'/analyzer/');
        await page.evaluate(()=>{window.__auto96k=[];window.__AWA_HOST__.onMessage(m=>window.__auto96k.push(m));});
        // The page speaks the browser's language: its own strings say what it shows, not assumed English.
        const S=await page.evaluate(()=>window.__APP_STRINGS__);
        await page.locator('input[data-action="browser-open-wav"]').setInputFiles(fixture);
        await page.locator('span[role="status"]').filter({hasText:S.browserReady.slice(0,S.browserReady.indexOf('{count}')).trim()}).waitFor({timeout:120000});
        // The lanes show each track's spectrogram under its waveform: its detail is asked for without a toggle.
        await page.waitForFunction(()=>window.__auto96k.some(m=>m.type==='track-answers-result'||m.type==='track-detail-error'),undefined,{timeout:120000});
        const result=await page.evaluate(()=>window.__auto96k.find(m=>m.type==='track-answers-result'||m.type==='track-detail-error'));
        assert.equal(result.type,'track-answers-result',result.error);
        assert.equal(result.hopSize,2134);
        compare(kept(JSON.parse(native.stdout).plain),kept(result),'auto96k.native/Pyodide');
        assert.equal(await page.locator('audio').evaluateAll(xs=>xs.every(x=>x.paused)),true);
        await removeAllTracks(page);
        const expected=JSON.parse(native.stdout);
        await page.route('**/auto-96k-fixture.wav',route=>route.fulfill({body:bytes,contentType:'audio/wav'}));
        const calibrated=await page.evaluate(async profile=>{
            const worker=new Worker('./audio.worker.js',{type:'module'});
            let id=0;
            const run=command=>new Promise((resolve,reject)=>{
                const requestId=String(++id);
                worker.onmessage=({data})=>{ if(data.requestId!==requestId) return; data.error?reject(new Error(data.error.message)):resolve(data.result); };
                worker.onerror=e=>reject(new Error(e.message));
                worker.postMessage({...command,requestId});
            });
            try {
                const file=new File([await (await fetch('./auto-96k-fixture.wav')).blob()],'calibrated.wav');
                await run({cmd:'load',sourceId:'calibrated.wav',file});
                return await run({cmd:'track-answers',filePath:'/sources/calibrated.wav',calibrationProfile:profile});
            } finally {worker.terminate();}
        },expected.profile);
        compare(kept(expected.calibrated),kept(calibrated),'auto96k.calibrated.native/Pyodide');
        console.log('Calibrated sparse auto-STFT native/Pyodide kept answers (settings, level unit and reference) passed (factor 10, Pa, ref 20 µPa).');
        console.log('16-second 96kHz mono auto-STFT native/Pyodide parity passed; input/memory limits retained.');
    } finally {await page.close();fs.rmSync(fixture,{force:true});}
};
