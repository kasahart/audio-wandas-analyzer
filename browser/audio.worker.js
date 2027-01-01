let pyodide;
let queue = Promise.resolve();
const networkFetch = self.fetch.bind(self);
const RUNTIME_CACHE = 'awa-runtime';
// libsndfile asks for 8 KiB at a time, and a read of a picked file costs far more than one of a disk.
const READ_AHEAD_BYTES = 4 * 1024 * 1024;
const PICKED = '/picked';
// The page replaces a Worker with 1 GiB unused (staticWorker.ts RENEW_UNUSED_BYTES), so a smaller memory is not told.
const TOLD_HEAP_BYTES = 1024 * 1024 * 1024;
// Asking Python collects its garbage (tens of ms), so it waits until nothing has been asked for this long.
const TELL_AFTER_MS = 1000;
let telling;
/** Loads what reading a .wdf needs, which the first .wdf opened asks for and no other visit downloads (set by initialize). */
let loadWdfPackages;
let wdfPackages;
let picks = 0;
/** The files of the sources whose samples are left in them (load_source's `leftInFile`), by the source's path. */
const placedFiles = new Map();
/**
 * Puts a picked file at a `path` of its own in Python's file system without its bytes: they are fetched from the browser
 * when Python reads them. `readError()`: why the browser refused a read since it was last asked (the file was changed,
 * moved or deleted since it was picked), which Python sees as an I/O error only. `remove()` takes the file out again.
 */
function placeFile(file) {
    const { FS } = pyodide, reader = new FileReaderSync();
    let held = new Uint8Array(0), heldFrom = 0, refused;
    const path = `${PICKED}-${++picks}`;
    const node = FS.createFile('/', path.slice(1), {}, true, false);
    Object.defineProperty(node, 'usedBytes', { get: () => file.size });
    node.stream_ops = {
        ...node.stream_ops,
        read(_stream, buffer, offset, length, position) {
            const wanted = Math.min(length, file.size - position);
            if (wanted <= 0) return 0;
            if (position < heldFrom || position >= heldFrom + held.length) {
                try {
                    held = new Uint8Array(reader.readAsArrayBuffer(file.slice(position, position + READ_AHEAD_BYTES)));
                    heldFrom = position;
                } catch (error) {
                    refused = error;
                    throw new FS.ErrnoError(29); // EIO
                }
            }
            // Fewer bytes than asked for where the held part ends: the reader asks again for the rest.
            const part = held.subarray(position - heldFrom, position - heldFrom + wanted);
            buffer.set(part, offset);
            return part.length;
        },
    };
    return {
        // (Python may keep the file open for a while: the part held goes now.)
        path, remove: () => { FS.unlink(path); held = new Uint8Array(0); },
        readError: () => { const why = refused; refused = undefined; return why; },
    };
}
function removePlaced(filePath) {
    placedFiles.get(filePath)?.remove();
    placedFiles.delete(filePath);
}
async function sha256Hex(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
async function initialize() {
    const base = new URL('./runtime/', self.location.href);
    const lock = await (await networkFetch(new URL('lock.json', base))).json();
    // Entries are keyed by the locked sha256, so a cached runtime file is reused across visits until the lock changes it.
    const cache = await self.caches?.open(RUNTIME_CACHE).catch(() => undefined);
    const cacheKey = asset => `${new URL(asset.path, base).href}?sha256=${asset.sha256}`;
    const download = async asset => {
        const cached = await cache?.match(cacheKey(asset)).catch(() => undefined);
        if (cached) {
            const bytes = new Uint8Array(await cached.arrayBuffer());
            if (await sha256Hex(bytes) === asset.sha256) return bytes;
        }
        const response = await networkFetch(new URL(asset.path, base));
        if (!response.ok) throw new Error(`Missing runtime asset: ${asset.path}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (await sha256Hex(bytes) !== asset.sha256) throw new Error(`Runtime integrity mismatch: ${asset.path}`);
        cache?.put(cacheKey(asset), new Response(bytes)).catch(() => {});
        return bytes;
    };
    const assets = new Map(lock.assets.map(asset => [new URL(asset.path, base).href, asset]));
    const onDemand = new Set(lock.wdf.assets);
    const downloads = new Map([...assets].filter(([, asset]) => !onDemand.has(asset.path)).map(([url, asset]) => [url, download(asset)]));
    // Every runtime file starts downloading at once; a boot that fails earlier would otherwise leave these rejections unhandled.
    for (const bytes of downloads.values()) bytes.catch(() => {});
    // Each download is handed out once and then released, so the boot does not hold the whole runtime twice.
    const takeVerified = url => {
        const bytes = downloads.get(url) ?? download(assets.get(url));
        downloads.delete(url);
        return bytes;
    };
    const fetchVerified = path => {
        const url = new URL(path, base).href;
        if (!assets.has(url)) throw new Error(`Missing runtime asset: ${path}`);
        return takeVerified(url);
    };
    // Pyodide fetches the wasm, the stdlib and the native wheels itself; answering from the downloads above hands it
    // the verified, possibly cached bytes instead of a second, unverified request.
    self.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, self.location.href).href;
        if (!assets.has(url)) return networkFetch(input, init);
        const type = url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
        return new Response(await takeVerified(url), { headers: { 'Content-Type': type } });
    };
    const pureWheels = Promise.all(lock.pureWheels.map(fetchVerified));
    const sources = fetch('./python/manifest.json').then(response => response.json()).then(files => Promise.all(files.map(async name => {
        const response = await fetch(`./python/${name}`);
        if (!response.ok) throw new Error(`Missing Python module: ${name}`);
        return [name, await response.text()];
    })));
    pureWheels.catch(() => {});
    sources.catch(() => {});
    // Pyodide's module scripts are loaded by import(), not fetch, so their locked hash is checked here first.
    await Promise.all(lock.assets.filter(asset => asset.path.endsWith('.mjs')).map(asset => fetchVerified(asset.path)));
    // Handing Pyodide the verified bytes keeps a second, unverified fetch from supplying the wheel hashes.
    const lockFileContents = new TextDecoder().decode(await fetchVerified('pyodide-lock.json'));
    const module = await import(new URL('pyodide.mjs', base).href);
    if (module.version !== lock.pyodideVersion) throw new Error('Pyodide version mismatch');
    pyodide = await module.loadPyodide({ indexURL: base.href, packageBaseUrl: base.href, cdnUrl: base.href, lockFileContents });
    const purelib = pyodide.runPython('import sysconfig; sysconfig.get_path("purelib")');
    const install = async (nativePackages, wheels) => {
        // loadPackage may only report a wheel that fails to download or verify, so either outcome fails here.
        const packageErrors = [];
        await pyodide.loadPackage(nativePackages, { checkIntegrity: true, errorCallback: message => packageErrors.push(message) })
            .catch(error => packageErrors.push(String(error)));
        if (packageErrors.length) throw new Error(`Failed to load runtime packages: ${packageErrors.join('; ')}`);
        for (const wheel of await wheels) pyodide.unpackArchive(wheel, 'zip', { extractDir: purelib });
    };
    await install(lock.nativePackages, pureWheels);
    loadWdfPackages = async () => {
        const wheels = Promise.all(lock.wdf.pureWheels.map(fetchVerified));
        wheels.catch(() => {});
        await install(lock.wdf.nativePackages, wheels);
        pyodide.runPython('import importlib; importlib.invalidate_caches()');
    };
    for (const [name, text] of await sources) {
        // A module of a package (figures/service.py) needs its folder first.
        if (name.includes('/')) pyodide.FS.mkdirTree(`/home/pyodide/${name.slice(0, name.lastIndexOf('/'))}`);
        pyodide.FS.writeFile(`/home/pyodide/${name}`, text);
    }
    // perf.py logs by default; a Worker has no one reading stderr, so it is silenced before the import.
    pyodide.runPython('import os; os.environ.setdefault("AWA_PERF_LOG", "0")');
    pyodide.runPython('from browser_service import load_source, release_source, prepare_export_json, export_part_json, export_part_bytes, end_export_json, dispatch_json, summary_kind_json, summarize_json, trend_json');
    downloads.clear();
    // Files from an earlier lock are dropped so the cache holds one runtime.
    const current = new Set(lock.assets.map(cacheKey));
    cache?.keys().then(keys => Promise.all(keys.filter(key => !current.has(key.url)).map(key => cache.delete(key)))).catch(() => {});
}
// Booting at Worker start (not on the first message) lets the host start Pyodide before any WAV is chosen.
// The unsolicited `ready` message only drives the host's Python indicator; each command still reports a failed boot itself.
const initialization = initialize();
// With `lacks`: the optional packages this runtime cannot import, so the host offers only what runs here.
initialization.then(() => {
    let lacks = [];
    try { lacks = JSON.parse(pyodide.runPython('import json; from services import optional_packages; json.dumps(optional_packages.lacking())')); } catch { /* an older cached runtime: nothing reported */ }
    self.postMessage({ ready: true, lacks });
}, () => self.postMessage({ ready: false }));
/** Once the commands have paused, with Python's memory grown large: how large, and what of it is in use (staticWorker.ts renew). WebAssembly memory only grows. */
function tellMemory() {
    const heapBytes = pyodide._module.HEAPU8.length;
    try {
        const usedBytes = pyodide.runPython('import gc; gc.collect(); from services.free_memory import wasm_used_bytes; wasm_used_bytes()');
        self.postMessage({ memory: { heapBytes, usedBytes } });
    } catch { /* A Python that cannot say is kept. */ }
}
self.onmessage = ({ data }) => {
    clearTimeout(telling);
    queue = queue.then(async () => {
        try {
            await initialization;
            let output, refused, bytes;
            if (data.cmd === 'load') {
                if (/\.wdf$/i.test(data.sourceId)) {
                    wdfPackages ??= loadWdfPackages();
                    try { await wdfPackages; } catch (error) {
                        // (Asked for again by the next .wdf: the connection may be back.)
                        wdfPackages = undefined;
                        console.error(error);
                        self.postMessage({ requestId: data.requestId, error: { code: 'input-error', kind: 'invalid-input', message: 'What a .wdf file is read with could not be downloaded. Check the connection, and open the file again.' } });
                        return;
                    }
                }
                const placed = placeFile(data.file);
                const load = pyodide.globals.get('load_source');
                // `passing`: read for one answer and let go right after (a scan, a tile's picture): no track.
                let kept;
                try {
                    output = load(data.sourceId, placed.path, data.passing === true);
                    const { leftInFile, ...answer } = JSON.parse(output);
                    if (leftInFile) { kept = answer.filePath; output = JSON.stringify(answer); }
                } finally {
                    load.destroy();
                    if (kept === undefined) placed.remove(); else { removePlaced(kept); placedFiles.set(kept, placed); }
                }
                refused = placed.readError();
            } else if (data.cmd === 'export-plan') {
                const prepare = pyodide.globals.get('prepare_export_json');
                try { output = prepare(JSON.stringify(data.commands)); }
                finally { prepare.destroy(); }
            } else if (data.cmd === 'export-part' || data.cmd === 'export-end') {
                // A region written to a picked file (staticWavFile.ts): the next of its bytes, handed over beside the answer.
                const made = pyodide.globals.get(data.cmd === 'export-part' ? 'export_part_json' : 'end_export_json'), take = pyodide.globals.get('export_part_bytes');
                try {
                    output = data.cmd === 'export-part' ? made(data.owner, data.region ? JSON.stringify(data.region) : '') : made(data.owner);
                    if (data.cmd === 'export-part') {
                        const held = take(), view = held.getBuffer('u8');
                        try { bytes = view.data.slice(); } finally { view.release(); held.destroy(); }
                    }
                } finally { made.destroy(); take.destroy(); }
            } else if (data.cmd === 'summary-kind' || data.cmd === 'summarize' || data.cmd === 'trend') {
                // Trend (staticSummary.ts): the page keeps each recording's rows, and hands them back to be drawn.
                const [name, ...given] = { 'summary-kind': ['summary_kind_json'], summarize: ['summarize_json', data.filePath], trend: ['trend_json', data.asked] }[data.cmd];
                const answer = pyodide.globals.get(name);
                try { output = answer(...given); }
                finally { answer.destroy(); }
            } else if (data.cmd === 'unload') {
                const release = pyodide.globals.get('release_source');
                try { output = release(data.filePath); }
                finally { release.destroy(); removePlaced(data.filePath); }
            } else if (data.cmd === 'live' || data.cmd === 'live-end') {
                // The recording strip (#874): the page's newest samples of a take, and its end. Imported on use, as clear.
                const service = pyodide.pyimport('browser_service');
                const samples = data.cmd === 'live' ? pyodide.toPy(new Uint8Array(data.bytes)) : undefined;
                try {
                    output = data.cmd === 'live'
                        ? service.keep_live_json(data.owner, data.startFrame, data.rate, data.channels, samples)
                        : service.end_live_json(data.owner);
                } finally { samples?.destroy(); service.destroy(); }
            } else if (data.cmd === 'clear') {
                // Imported on use, so a stale cached browser_service.py without it fails only this command, not the boot.
                output = pyodide.runPython('import browser_service; browser_service.release_all_sources()');
                for (const filePath of [...placedFiles.keys()]) removePlaced(filePath);
            } else {
                const { bytes, ...command } = data;
                const dispatch = pyodide.globals.get('dispatch_json');
                try { output = dispatch(JSON.stringify(command)); }
                finally { dispatch.destroy(); }
            }
            // "NotReadableError: …": the page says it in its own words, as for a file it reads itself (staticSources.ts fileReadError).
            for (const placed of placedFiles.values()) refused = placed.readError() ?? refused;
            if (refused) { self.postMessage({ requestId: data.requestId, error: { code: 'input-error', kind: 'invalid-input', message: String(refused) } }); return; }
            const result = JSON.parse(output);
            if (result.error) {
                self.postMessage({ requestId: data.requestId, error: result.error });
            } else {
                if (bytes) self.postMessage({ requestId: data.requestId, result: { ...result, bytes } }, [bytes.buffer]);
                else self.postMessage({ requestId: data.requestId, result });
            }
        } catch (error) {
            self.postMessage({ requestId: data.requestId, error: { code: 'internal-error', kind: 'analysis-failed', message: String(error).slice(-1200) } });
        } finally {
            clearTimeout(telling);
            if ((pyodide?._module.HEAPU8.length ?? 0) >= TOLD_HEAP_BYTES) telling = setTimeout(tellMemory, TELL_AFTER_MS);
        }
    });
};
