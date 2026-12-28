import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { ExportFlows, ExportHost } from '../extension/exportFlows';
import type { ExportReportOptionsMessage, ExportWavLoopMessage } from '../shared/utils/audioTarget';
import { exportWavRegions, reportArtifact } from '../shared/utils/exportArtifact';

// Drives the native ports the way the shared ComparisonSessionController sequences them.
async function exportWav(flows: ExportFlows, message: ExportWavLoopMessage): Promise<void> {
    const plan = await flows.wavExport(message);
    if (!plan) return;
    await exportWavRegions(message, plan.sources, plan.sink);
    await plan.complete?.();
}
async function exportReport(flows: ExportFlows, message: ExportReportOptionsMessage): Promise<void> {
    const format = await flows.pickReportFormat();
    if (format) await flows.saveReport(reportArtifact(message, format), format, message);
}

function load() {
    const exports: { ExportFlows?: typeof ExportFlows } = {};
    runInNewContext(readFileSync(join(__dirname, '../extension/exportFlows.js'), 'utf8'), {
        exports, Buffer,
        require: (name: string) => name === 'vscode'
            ? { Uri: { joinPath: (folder: { fsPath: string }, name: string) => ({ fsPath: `${folder.fsPath}/${name}` }) } }
            // (What tells and asks in VS Code: the tests' host stands in for it.)
            : name === './notify' ? {}
            // (Its other imports from here: shared/ lies beside both folders.)
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            : require(name.replace(/^\.\//, '../extension/')),
    });
    return exports.ExportFlows!;
}

test('desktop export honors per-file timeline regions and still supports legacy normalized requests', async () => {
    const Flows = load();
    const calls: Array<[string, number, number]> = [];
    const writes: string[] = [], moved: string[] = [];
    const notices: string[] = [];
    const host = {
        pickOutputFolder: async () => ({ fsPath: '/export' }),
        moveFile: async (from: string, to: { fsPath: string }) => { moved.push(readFileSync(from, 'utf8')); rmSync(from); writes.push(to.fsPath); },
        exists: async (uri: { fsPath: string }) => writes.includes(uri.fsPath),
        showInformation: (message: string) => { notices.push(message); },
        showError: (reason: string) => { throw new Error(reason); },
        language: () => 'ja',
    } as unknown as ExportHost;
    const flows = new Flows({ exportWavLoop: async (filePath: string, start: number, end: number, wavPath?: string) => {
        calls.push([filePath, start, end]);
        assert.ok(wavPath, 'Rule: Python writes a sound to a file, as a long one is no string Node can read (#1224). Fix: ExportFlows names it (src/extension/soundFiles.ts).');
        writeFileSync(wavPath, `WAV of ${filePath}`);
        return { wavPath, sampleRate: 8000, startSeconds: start * 10, durationSeconds: (end - start) * 10 };
    } }, host);
    const message: ExportWavLoopMessage = {
        type: 'export-wav-loop', filePaths: ['/short.wav', '/long.wav'], startNorm: 0.2, endNorm: 0.6,
        fileRegions: [ { filePath: '/short.wav', startNorm: 0.5, endNorm: 1 }, { filePath: '/long.wav', startNorm: 0.2, endNorm: 0.6 } ],
    };
    await exportWav(flows, message);
    assert.deepEqual(calls, [['/short.wav', 0.5, 1], ['/long.wav', 0.2, 0.6]]);
    assert.deepEqual(writes, ['/export/short_loop_5.000-10.000s.wav', '/export/long_loop_2.000-6.000s.wav']);
    assert.deepEqual(moved, ['WAV of /short.wav', 'WAV of /long.wav']);
    assert.deepEqual(notices, ['WAV を書き出しました (2 ファイル) → /export']);
    calls.length = 0;
    await exportWav(flows, { type: 'export-wav-loop', filePaths: ['/short.wav'], startNorm: 0.1, endNorm: 0.9 });
    assert.deepEqual(calls, [['/short.wav', 0.1, 0.9]]);
    // Exported again into the same folder: another region has a name of its own, and the same region gets a number.
    await exportWav(flows, { type: 'export-wav-loop', filePaths: ['/short.wav'], startNorm: 0.1, endNorm: 0.9 });
    assert.deepEqual(writes.slice(2), ['/export/short_loop_1.000-9.000s.wav', '/export/short_loop_1.000-9.000s_2.wav']);
});

test('desktop report saves exact UTF-8 shared content and cancel writes nothing', async () => {
    const Flows = load();
    const writes: string[] = [];
    let format: 'markdown' | 'notebook' | undefined = 'markdown';
    const host = {
        pickReportFormat: async () => format,
        pickReportDestination: async (name: string, selected: string) => ({ fsPath: `/export/${name}.${selected === 'markdown' ? 'md' : 'ipynb'}` }),
        writeFile: async (_uri: unknown, content: Uint8Array) => { writes.push(Buffer.from(content).toString('utf8')); },
        showInformation: () => undefined,
        language: () => 'ja',
    } as unknown as ExportHost;
    const flows = new Flows({ exportWavLoop: async () => { throw new Error('unused'); } }, host);
    const message = { type: 'export-report-options' as const, defaultName: '測定', markdownContent: '# 測定\n', notebookContent: '{"nbformat":4}' };
    await exportReport(flows, message);
    format = 'notebook'; await exportReport(flows, message);
    format = undefined; await exportReport(flows, message);
    assert.deepEqual(writes, [message.markdownContent, message.notebookContent]);
});

test('a WAV export some files of which failed says how many were written and why the others were not, and is not said to be complete (#1252)', async () => {
    const Flows = load();
    const notices: string[] = [], errors: string[] = [], writes: string[] = [];
    const host = {
        pickOutputFolder: async () => ({ fsPath: '/export' }),
        moveFile: async (_from: string, uri: { fsPath: string }) => { if (uri.fsPath.includes('full')) throw new Error('disk full'); writes.push(uri.fsPath); },
        exists: async () => false,
        showInformation: (message: string) => { notices.push(message); },
        showError: (message: string) => { errors.push(message); },
        language: () => 'en',
    } as unknown as ExportHost;
    const flows = new Flows({ exportWavLoop: async (filePath: string, _start: number, _end: number, wavPath: string) => {
        if (filePath === '/gone.wav') throw new Error('no such file');
        return { wavPath, sampleRate: 8000, startSeconds: 0, durationSeconds: 1 };
    } }, host);
    await exportWav(flows, { type: 'export-wav-loop', filePaths: ['/gone.wav', '/full.wav', '/good.wav'], startNorm: 0, endNorm: 1 });
    const why = 'Rule: an export that is not whole is never said to be complete (#1252). Fix: src/extension/exportFlows.ts: complete';
    assert.deepEqual(writes, ['/export/good_loop_0.000-1.000s.wav'], 'the files after a failed one are written');
    assert.deepEqual(notices, [], why);
    assert.equal(errors.length, 1, why);
    assert.match(errors[0], /1 succeeded, 2 failed/);
    assert.match(errors[0], /gone\.wav: .*no such file.*full\.wav: .*disk full/);
});
