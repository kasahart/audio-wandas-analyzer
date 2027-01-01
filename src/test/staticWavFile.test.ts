import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExportWavLoopMessage } from '../shared/utils/audioTarget';
import { exportWavRegions } from '../shared/utils/exportArtifact';
import { openWavFile, wavFileExport, writesToFiles, type PickedFile } from '../webview/runtime/web/staticWavFile';
import { zipStore } from '../webview/runtime/web/zipStore';
import type { ExportPart } from '../webview/runtime/web/workerProtocol';

const FIX = 'Fix: src/webview/runtime/web/staticWavFile.ts';

/** A picked file as Chromium keeps it: what is written stays apart until `close`. `failAt`: the write that fails. */
function disk(before = new Uint8Array(0), failAt = Infinity) {
    const state = { content: before as Uint8Array | undefined, writes: 0, aborted: false };
    const file: PickedFile = {
        name: 'picked.wav',
        getFile: async () => { if (!state.content) throw new Error('gone'); return { size: state.content.length }; },
        remove: async () => { state.content = undefined; },
        createWritable: async () => {
            let swap = new Uint8Array(0);
            return {
                write: async ({ position, data }) => {
                    if (++state.writes === failAt) throw new Error('disk full');
                    if (position + data.length > swap.length) { const grown = new Uint8Array(position + data.length); grown.set(swap); swap = grown; }
                    swap.set(data, position);
                },
                truncate: async size => { swap = swap.slice(0, size); },
                close: async () => { state.content = swap; },
                abort: async () => { state.aborted = true; },
            };
        },
    };
    return { file, state };
}
/** A WAV as libsndfile writes it: a header, the samples in runs, the header again. */
function wav(size: number, seed: number): { bytes: Uint8Array<ArrayBuffer>; parts: ExportPart[] } {
    const bytes = Uint8Array.from({ length: size }, (_, i) => (i * seed + (i >> 7)) & 255), HEADER = 80, RUN = 3001;
    const part = (writes: Array<[number, Uint8Array]>, share: number): ExportPart => ({
        writes: writes.map(([position, data]) => ({ position, length: data.length })), bytes: Uint8Array.from(writes.flatMap(([, data]) => [...data])),
        share, ended: share === 1, sampleRate: 1000, startSeconds: 0.1, durationSeconds: 0.5,
    });
    const parts: ExportPart[] = [];
    for (let at = HEADER; at < size; at += RUN) {
        const after = Math.min(size, at + RUN), writes: Array<[number, Uint8Array]> = [[at, bytes.slice(at, after)]];
        if (at === HEADER) writes.unshift([0, new Uint8Array(HEADER)]);
        if (after === size) writes.push([0, bytes.slice(0, HEADER)]);
        parts.push(part(writes, after / size));
    }
    return { bytes, parts };
}
async function* given(parts: ExportPart[], fail = false): AsyncGenerator<ExportPart> {
    yield* fail ? parts.slice(0, 1) : parts;
    if (fail) throw new Error('unreadable');
}

test('a region is its WAV, and several are byte for byte the ZIP made in memory', async () => {
    const one = disk(), alone = wav(20000, 3);
    const single = await openWavFile(one.file, false, 'too large');
    await single.add('a.wav', given(alone.parts));
    assert.equal(one.state.content!.length, 0, 'nothing is in the file before it is whole');
    assert.equal(await single.complete(), true);
    assert.deepEqual(one.state.content, alone.bytes);

    // Shorter than, as long as and longer than the part of a WAV kept for its checksum (4096 bytes).
    const many = [['長い.wav', wav(20001, 5)], ['b.wav', wav(90, 7)], ['c.wav', wav(4096, 11)], ['d.wav', wav(4097, 13)]] as const;
    const all = disk(), zip = await openWavFile(all.file, true, 'too large');
    // A longer region that failed half way leaves nothing behind it.
    await zip.add(many[0][0], given(many[0][1].parts));
    await assert.rejects(zip.add('gone.wav', given(wav(60000, 9).parts, true)), /unreadable/);
    for (const [name, { parts }] of many.slice(1)) await zip.add(name, given(parts));
    assert.equal(await zip.complete(), true);
    assert.deepEqual(all.state.content, zipStore(many.map(([name, { bytes }]) => ({ name, bytes })), { maxEntries: 8, maxBytes: 1e9 }),
        `Rule: the bytes written are the same as those of the download (#1476). ${FIX} add, zipStore.ts`);
});

test('a file given up is not there, and one that was there before is as it was', async () => {
    const fresh = disk(), writing = await openWavFile(fresh.file, false, 'too large');
    await assert.rejects(writing.add('a.wav', given(wav(9000, 3).parts, true)));
    await writing.abandon();
    assert.deepEqual([fresh.state.aborted, fresh.state.content], [true, undefined], `Rule: a failed export leaves no file (#1476). ${FIX} abandon`);
    const old = disk(new Uint8Array(5)), over = await openWavFile(old.file, false, 'too large');
    await over.abandon();
    assert.equal(old.state.content!.length, 5);
    const empty = disk();
    assert.equal(await (await openWavFile(empty.file, true, 'too large')).complete(), false);
    assert.equal(empty.state.content, undefined);
    const huge = await openWavFile(disk().file, true, 'too large');
    await assert.rejects(huge.add('a.wav', given([{ ...wav(90, 1).parts[0], writes: [{ position: 2 ** 32 - 100, length: 90 }] }])), /too large/);
});

const message: ExportWavLoopMessage = {
    type: 'export-wav-loop', filePaths: ['/a.wav', '/b.wav'], startNorm: 0, endNorm: 1,
    fileRegions: [{ filePath: '/a.wav', startNorm: 0.1, endNorm: 0.6 }, { filePath: '/b.wav', startNorm: 0.1, endNorm: 0.6 }],
};
async function page(files: string[], picker: unknown, picked = disk()) {
    const asked: unknown[] = [], ended: string[] = [], said: string[] = [], offered: string[] = [], on = { current: true, selected: new Set(files) };
    let clearAt = Infinity, held = 0;
    const source = wav(20000, 3), at = new Map<string, number>();
    const window = { showSaveFilePicker: picker ?? (async (options: { suggestedName: string }) => { offered.push(options.suggestedName); return picked.file; }) } as unknown as Window;
    const plan = await wavFileExport(message, files.map(filePath => ({ filePath, fileName: filePath.slice(1), sampleRate: 1000, durationSeconds: 1 })), {
        window, strings: { browserExported: 'done', browserExportWriting: '{name} {percent}', browserExportTooLarge: 'too large' },
        hold: () => { held++; return () => { held--; }; },
        isCurrent: () => on.current, isSelected: path => on.selected.has(path), announce: text => { said.push(text); },
        part: async (owner, region) => { asked.push(region ?? owner); if (asked.length === clearAt) on.current = false; const index = at.get(owner) ?? 0; at.set(owner, index + 1); return source.parts[index]; },
        end: owner => { ended.push(owner); },
    });
    return { plan, asked, ended, said, offered, picked, source, held: () => held, clearAfter: (parts: number): void => { clearAt = parts; } };
}

test('the file is asked for by the region it gets, and written part after part with its progress', async () => {
    const one = await page(['/a.wav'], undefined);
    await exportWavRegions(message, one.plan!.sources, one.plan!.sink);
    assert.equal(one.held(), 1);
    await one.plan!.complete!();
    assert.equal(one.held(), 0);
    assert.deepEqual(one.offered, ['a_loop_0.100-0.600s.wav']);
    assert.deepEqual(one.asked[0], { cmd: 'export-wav-loop', filePath: '/a.wav', startNorm: 0.1, endNorm: 0.6 });
    assert.equal(one.asked.length, one.source.parts.length);
    assert.deepEqual(one.picked.state.content, one.source.bytes);
    assert.deepEqual(one.ended, [], 'an export asked to its end is let go by Python itself');
    assert.equal(one.said[0], 'picked.wav 0');
    assert.ok(one.said.length > 4 && one.said.length <= 11);
    assert.equal(one.said.at(-1), 'done');
    const two = await page(['/a.wav', '/b.wav'], undefined);
    assert.deepEqual(two.offered, ['selected-regions.zip']);
});

test('no file is picked: cancelled is no export, a page that may not ask downloads instead', async () => {
    const thrown = (name: string) => async (): Promise<never> => { throw Object.assign(new Error(name), { name }); };
    assert.equal((await page(['/a.wav'], thrown('AbortError'))).plan, null);
    assert.equal((await page(['/a.wav'], thrown('SecurityError'))).plan, undefined);
    assert.equal(writesToFiles({} as Window), false);
});

test('a list cleared while a region is written ends the writing, and Python lets go of it', async () => {
    const cleared = await page(['/a.wav'], undefined);
    cleared.clearAfter(2);
    await exportWavRegions(message, cleared.plan!.sources, cleared.plan!.sink);
    await cleared.plan!.abandon!();
    assert.equal(cleared.asked.length, 2, `Rule: nothing more is read after a Clear. ${FIX} parts`);
    assert.equal(cleared.ended.length, 1);
    assert.equal(cleared.held(), 0);
    assert.equal(cleared.picked.state.content, undefined);
});
