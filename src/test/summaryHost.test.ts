import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { BackendRequestError, type SummaryCommand } from '../shared/protocol/backendProtocol';
import { isSummaryRequestMessage } from '../shared/protocol/summaryMessages';
import { parsePanelMessage } from '../shared/protocol/panelMessages';
import { getStrings } from '../shared/i18n/strings';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';
import { nameBelow, SummaryHost, summaryIndexName, type SummaryHostDeps } from '../extension/summaryHost';

const FIX = 'Fix: src/extension/summaryHost.ts';
const FOLDER = path.resolve('/data/plant');
const STORAGE = path.resolve('/storage/summary');
const STATUS = { buildId: 'b1', total: 2, done: 0, failed: 0, running: true, stopped: false, failure: '' };

/** The extension's side of the summary table over a stand-in backend: what it asks Python, in whose name. */
function host(options: { folder?: string | null; storage?: string | null; files?: string[]; calibrated?: string[]; relist?: (files: string[]) => void; status?: () => Error; heads?: Record<string, string> } = {}) {
    const asked: Array<{ command: SummaryCommand; payload: Record<string, unknown> }> = [];
    const deps: SummaryHostDeps = {
        backend: {
            summary: (async (command: SummaryCommand, payload: Record<string, unknown>) => {
                asked.push({ command, payload });
                switch (command) {
                    case 'summary-plan': return { new: 2, changed: 0, unchanged: 0, failed: 0, missing: 0, absent: 0, secondsPerRow: null, jobs: 4 };
                    case 'summary-status': if (options.status) throw options.status(); return STATUS;
                    case 'summary-start': return STATUS;
                    case 'summary-stop': return { ...STATUS, running: false, stopped: true };
                    case 'summary-trend': return { lines: [], images: [], rows: 0, failed: 0, failures: [], untimed: 0, silent: 0, sourceChanged: 0, invalid: 0, bandsDiffer: 0, examples: [] };
                    default: throw new Error(`not asked by the host: ${command}`);
                }
            }) as SummaryHostDeps['backend']['summary'],
        },
        folder: () => (options.folder === null ? undefined : options.folder ?? FOLDER),
        files: () => options.files ?? [path.join(FOLDER, 'a.wav'), path.join(FOLDER, 'line2', 'b.wav')],
        readHead: async filePath => {
            const text = options.heads?.[path.basename(filePath)];
            if (text === undefined) throw new Error('no such file');
            return new TextEncoder().encode(text);
        },
        relist: async () => { options.relist?.(options.files!); },
        storage: async () => (options.storage === null ? undefined : options.storage ?? STORAGE),
        calibration: filePath => ((options.calibrated ?? []).includes(filePath) ? { channels: [{ channel: 0, factor: 2, unit: 'Pa' }] } as never : undefined),
        words: () => ({ noFolder: 'no folder', noStorage: 'no storage' }),
    };
    return { summary: new SummaryHost(deps), asked };
}
const ask = (op: 'plan' | 'start' | 'status' | 'stop' | 'trend') => ({ type: 'summary', requestId: op, op }) as const;

test('a plan and an update name the folder, its recordings below it and the folder\'s own table file', async () => {
    const h = host();
    await h.summary.handle(ask('plan'));
    await h.summary.handle(ask('start'));
    const expected = { indexPath: path.join(STORAGE, summaryIndexName(FOLDER)), root: FOLDER, files: ['a.wav', 'line2/b.wav'] };
    assert.deepEqual(h.asked, [{ command: 'summary-plan', payload: expected }, { command: 'summary-start', payload: expected }], FIX);
    assert.notEqual(summaryIndexName(FOLDER), summaryIndexName(path.join(FOLDER, 'line2')), 'two folders never share a table');
    assert.match(summaryIndexName(FOLDER), /^[0-9a-f]{24}\.sqlite$/u);
});

test('a plan and an update are of the folder as it is now: recordings put into it since are counted and read', async () => {
    for (const op of ['plan', 'start'] as const) {
        const h = host({ files: [path.join(FOLDER, 'a.wav')], relist: files => { files.push(path.join(FOLDER, 'new.wav')); } });
        await h.summary.handle(ask(op));
        assert.deepEqual(h.asked[0].payload['files'], ['a.wav', 'new.wav'], `${FIX}: ${op} lists the folder again first`);
    }
});

test('an update that a new Python knows nothing of is no update, and another failure is told (#1390)', async () => {
    let error: Error = new BackendRequestError('input-error', 'invalid-input', "That summary update is not this backend's");
    const h = host({ status: () => error });
    await h.summary.handle(ask('start'));
    assert.deepEqual(await h.summary.handle(ask('status')), {}, `${FIX}: ofUpdate`);
    assert.deepEqual(await h.summary.handle(ask('stop')), {}, `${FIX}: it is forgotten`);
    await h.summary.handle(ask('start'));
    error = new Error('Python ended');
    await assert.rejects(h.summary.handle(ask('status')), /Python ended/);
});

test('a recording outside the folder is never named to the backend', async () => {
    const h = host({ files: [path.join(FOLDER, 'a.wav'), path.resolve('/elsewhere/c.wav'), FOLDER] });
    await h.summary.handle(ask('plan'));
    assert.deepEqual(h.asked[0].payload['files'], ['a.wav'], FIX);
    assert.equal(nameBelow(FOLDER, path.join(FOLDER, '..', 'plant2', 'x.wav')), undefined);
    assert.equal(nameBelow(FOLDER, path.dirname(FOLDER)), undefined);
    assert.equal(nameBelow(FOLDER, path.join(FOLDER, '..20260301.wav')), '..20260301.wav', `${FIX}: a name that starts with two dots is a recording of the folder`);
});

test('a CSV of values is not one of the folder\'s recordings: it is not counted, read or drawn, as the folder\'s table does not list it', async () => {
    const h = host({ files: [path.join(FOLDER, 'a.wav'), path.join(FOLDER, 'scores.csv'), path.join(FOLDER, 'line2', 'Notes.CSV')], heads: { 'scores.csv': 'file,score\na.wav,1\nb.wav,2\n' } });
    for (const op of ['plan', 'start', 'trend'] as const) await h.summary.handle(ask(op));
    assert.deepEqual(h.asked.map(item => item.payload['files']), [['a.wav'], ['a.wav'], ['a.wav']], `Fix: src/shared/analysis/listedRecordings.ts`);
});

test('a CSV signal is a recording of the folder, and one written again since is judged anew with the next update', async () => {
    const heads: Record<string, string> = { 'log.csv': 'time,x\n0,1\n0.5,2\n1,3\n' };
    const h = host({ files: [path.join(FOLDER, 'a.wav'), path.join(FOLDER, 'log.csv')], heads });
    for (const op of ['plan', 'trend'] as const) await h.summary.handle(ask(op));
    heads['log.csv'] = 'file,score\na.wav,1\nb.wav,2\n';
    await h.summary.handle(ask('plan'));
    assert.deepEqual(h.asked.map(item => item.payload['files']), [['a.wav', 'log.csv'], ['a.wav', 'log.csv'], ['a.wav']], `Fix: src/shared/analysis/listedRecordings.ts`);
});

test('a CSV of values stays out of a request that was still reading when the folder is listed again', async () => {
    const scores = 'file,score\na.wav,1\nb.wav,2\n', files = ['a.wav', 'one.csv', 'two.csv', 'three.csv'].map(name => path.join(FOLDER, name));
    // (The new listing comes at every point of the first request's reading.)
    for (let later = 0; later < 40; later += 1) {
        const h = host({ files, heads: { 'one.csv': scores, 'two.csv': scores, 'three.csv': scores } });
        const first = h.summary.handle(ask('start'));
        for (let tick = 0; tick < later; tick += 1) await Promise.resolve();
        await Promise.all([first, h.summary.handle(ask('plan'))]);
        assert.deepEqual(h.asked.map(item => item.payload['files']), [['a.wav'], ['a.wav']], `Fix: src/shared/analysis/listedRecordings.ts (${later})`);
    }
});

test('status and stop ask after the update this panel started, and say there is none before one was', async () => {
    const h = host();
    assert.deepEqual(await h.summary.handle(ask('status')), {});
    assert.deepEqual(await h.summary.handle(ask('stop')), {});
    assert.deepEqual(h.asked, [], 'no update: nothing to ask the backend');
    await h.summary.handle(ask('start'));
    assert.deepEqual(await h.summary.handle(ask('status')), { build: STATUS });
    await h.summary.handle(ask('stop'));
    assert.deepEqual(h.asked.slice(1), [{ command: 'summary-status', payload: { buildId: 'b1' } }, { command: 'summary-stop', payload: { buildId: 'b1' } }], FIX);
});

test('a closed panel stops the update it started, once; one that started none asks nothing', async () => {
    const idle = host();
    await idle.summary.dispose();
    assert.deepEqual(idle.asked, []);
    const h = host();
    await h.summary.handle(ask('start'));
    await h.summary.dispose();
    await h.summary.dispose();
    assert.deepEqual(h.asked.slice(1), [{ command: 'summary-stop', payload: { buildId: 'b1' } }], `${FIX}: dispose stops the update, or no panel can stop it or start another`);
});

test('the trend is asked with each calibrated recording\'s calibration under its name in the table; an uncalibrated one is not named', async () => {
    const h = host({ calibrated: [path.join(FOLDER, 'line2', 'b.wav')] });
    await h.summary.handle(ask('trend'));
    assert.deepEqual(h.asked, [{ command: 'summary-trend', payload: {
        indexPath: path.join(STORAGE, summaryIndexName(FOLDER)),
        // The recordings the folder lists now: one that left it is not drawn (and so never without its calibration).
        files: ['a.wav', 'line2/b.wav'],
        calibrations: [{ path: 'line2/b.wav', profile: { channels: [{ channel: 0, factor: 2, unit: 'Pa' }] } }],
    } }], FIX);
});

test('a trend narrowed by the folder table names only those of the listed recordings, and their calibrations; a path the panel does not list is ignored', async () => {
    const b = path.join(FOLDER, 'line2', 'b.wav');
    const h = host({ calibrated: [path.join(FOLDER, 'a.wav'), b] });
    await h.summary.handle({ ...ask('trend'), only: [{ file: b }, { file: path.resolve('/elsewhere/x.wav') }, { file: path.join(FOLDER, 'not-listed.wav') }] });
    assert.deepEqual(h.asked[0].payload['files'], ['line2/b.wav'], `${FIX}: \`only\` narrows the listing, it never adds to it`);
    assert.deepEqual((h.asked[0].payload['calibrations'] as Array<{ path: string }>).map(item => item.path), ['line2/b.wav']);
    assert.equal(h.asked[0].payload['channels'], undefined, 'every channel of a file named without channels');
    // Narrowed to nothing is nothing drawn, not everything.
    await h.summary.handle({ ...ask('trend'), only: [] });
    assert.deepEqual(h.asked[1].payload['files'], []);
    // Some channels of a listed file: named to the backend under the file's name in the table; never of an unlisted one.
    await h.summary.handle({ ...ask('trend'), only: [{ file: path.join(FOLDER, 'a.wav') }, { file: b, channels: [1] }, { file: path.resolve('/elsewhere/x.wav'), channels: [0] }] });
    assert.deepEqual(h.asked[2].payload['files'], ['a.wav', 'line2/b.wav']);
    assert.deepEqual(h.asked[2].payload['channels'], [{ path: 'line2/b.wav', channels: [1] }], FIX);
});

test('with no folder open, or nowhere to keep the table, the step fails in words and the backend is not asked', async () => {
    const none = host({ folder: null });
    await assert.rejects(none.summary.handle(ask('plan')), /no folder/u);
    const nowhere = host({ storage: null });
    await assert.rejects(nowhere.summary.handle(ask('trend')), /no storage/u);
    assert.deepEqual([...none.asked, ...nowhere.asked], []);
});

test('a summary request names a step and, for a trend only, which listed recordings it is of: nothing else comes from the webview', () => {
    assert.ok(isSummaryRequestMessage({ type: 'summary', requestId: 'r', op: 'plan' }));
    assert.ok(!isSummaryRequestMessage({ type: 'summary', requestId: 'r', op: 'rows' }));
    assert.ok(!isSummaryRequestMessage({ type: 'summary', op: 'plan' }));
    assert.deepEqual(parsePanelMessage({ type: 'summary', requestId: 'r', op: 'trend' }), { type: 'summary', requestId: 'r', op: 'trend' });
    assert.ok(isSummaryRequestMessage({ type: 'summary', requestId: 'r', op: 'trend', only: [{ file: '/d/a.wav' }, { file: '/d/b.wav', channels: [0, 2] }] }));
    for (const bad of [['/d/a.wav'], [{ file: 1 }], [{ file: '/d/a.wav', channels: [-1] }], [{ file: '/d/a.wav', channels: [0.5] }], [{ file: '/d/a.wav', channels: 'all' }]]) assert.ok(!isSummaryRequestMessage({ type: 'summary', requestId: 'r', op: 'trend', only: bad }), JSON.stringify(bad));
    assert.ok(!isSummaryRequestMessage({ type: 'summary', requestId: 'r', op: 'start', only: [{ file: '/d/a.wav' }] }), 'an update is always of the whole folder');
});

test('every summary step gets one reply: the host\'s value, its failure in words, or that this host keeps no summary', async () => {
    const published: SessionPublication[] = [];
    const ports = (summary?: ComparisonSessionPorts['summary']) => ({
        strings: getStrings('en'),
        scope: () => ({ isCurrent: () => true, canPublish: () => true }),
        publish: (message: SessionPublication) => { published.push(message); },
        unsupported: () => undefined,
        showError: () => undefined,
        summary,
    }) as unknown as ComparisonSessionPorts;
    await new ComparisonSessionController(ports(async () => ({}))).dispatch({ type: 'summary', requestId: 'a', op: 'status' });
    await new ComparisonSessionController(ports(async () => { throw new Error('no folder'); })).dispatch({ type: 'summary', requestId: 'b', op: 'plan' });
    await new ComparisonSessionController(ports()).dispatch({ type: 'summary', requestId: 'c', op: 'trend' });
    assert.deepEqual(published, [
        { type: 'summary-result', requestId: 'a', value: {} },
        { type: 'summary-result', requestId: 'b', error: 'no folder' },
        { type: 'summary-result', requestId: 'c', error: 'The summary table is not available here' },
    ], 'Fix: ComparisonSessionController.summary always publishes a summary-result');
});
