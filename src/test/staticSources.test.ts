import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings, leftOutText } from '../shared/i18n/strings';
import {
    byPath, collectDroppedSourceFiles, collectSourceFiles, createFolderKeys, inputTooLarge, listingRoot, listOpenedFiles, listOpenedFolder,
    LoadFailures, NoTrackLeft, sessionFull, type FolderEntryHandle, type FoundFile,
} from '../webview/runtime/web/staticSources';

const strings = getStrings('en');
const file = (name: string, size = 10, lastModified = 1): File => ({ name, size, lastModified }) as File;
const limits = { maxInputBytes: 16 * 1024 * 1024, maxCsvBytes: 4 * 1024 * 1024, maxRecordingBytes: 1, maxSources: 2, maxExportBytes: 1 };

test('the folder picker and a dropped folder both list only supported audio files, by their path from the folder', async () => {
    const handle = (name: string, children?: FolderEntryHandle[]): FolderEntryHandle => children
        ? { kind: 'directory', name, values: async function* () { yield* children; } }
        : { kind: 'file', name, getFile: async () => file(name) };
    const root = handle('rec', [handle('b.wav'), handle('notes.txt'), handle('day1', [handle('a.flac')])]) as FolderEntryHandle & { kind: 'directory' };
    const picked: FoundFile[] = [];
    await collectSourceFiles(root, root.name, picked, []);
    assert.deepEqual(picked.sort(byPath).map(found => found.path), ['rec/b.wav', 'rec/day1/a.flac']);

    // A dropped folder's reader hands out its children in batches until an empty one.
    const entry = (name: string, children?: FileSystemEntry[]): FileSystemEntry => (children ? {
        name, isDirectory: true,
        createReader: () => { const batches = [children.slice(0, 1), children.slice(1), []]; return { readEntries: (done: (entries: FileSystemEntry[]) => void) => done(batches.shift() ?? []) }; },
    } : { name, isDirectory: false, file: (done: (value: File) => void) => done(file(name)) }) as unknown as FileSystemEntry;
    const dropped: FoundFile[] = [];
    await collectDroppedSourceFiles(entry('rec', [entry('b.wav'), entry('x.txt'), entry('day1', [entry('a.wav')])]) as FileSystemDirectoryEntry, 'rec', dropped, []);
    assert.deepEqual(dropped.map(found => found.path), ['rec/b.wav', 'rec/day1/a.wav']);
});

test('what cannot be read inside a folder is left out and named; the folder itself failing reaches the caller', async () => {
    const refused = async (): Promise<never> => { throw new DOMException('no permission', 'NotReadableError'); };
    // Its list fails after the first entry: that entry is left out with it, as the message says.
    const locked = { kind: 'directory', name: 'locked', values: async function* () {
        yield { kind: 'file', name: 'first.wav', getFile: async () => file('first.wav') };
        await refused();
    } } as FolderEntryHandle & { kind: 'directory' };
    const root = { kind: 'directory', name: 'rec', values: async function* () {
        yield locked;
        yield { kind: 'file', name: 'gone.wav', getFile: refused };
        yield { kind: 'file', name: 'b.wav', getFile: async () => file('b.wav') };
    } } as FolderEntryHandle & { kind: 'directory' };
    const picked: FoundFile[] = [], unread: string[] = [];
    await collectSourceFiles(root, 'rec', picked, unread);
    assert.deepEqual([picked.map(found => found.path), unread], [['rec/b.wav'], ['rec/locked', 'rec/gone.wav']]);
    await assert.rejects(collectSourceFiles(locked, 'locked', [], []), /no permission/u);

    const fails = (_done: unknown, failed: (error: Error) => void): void => failed(new Error('no permission'));
    const lockedEntry = { name: 'locked', isDirectory: true, createReader: () => {
        let reads = 0;
        return { readEntries: (done: (entries: unknown[]) => void, failed: (error: Error) => void) => {
            if (reads++) fails(done, failed);
            else done([{ name: 'first.wav', isDirectory: false, file: (given: (value: File) => void) => given(file('first.wav')) }]);
        } };
    } } as unknown as FileSystemDirectoryEntry;
    const batches = [[lockedEntry, { name: 'gone.wav', isDirectory: false, file: fails }, { name: 'b.wav', isDirectory: false, file: (done: (value: File) => void) => done(file('b.wav')) }], []];
    const dropped: FoundFile[] = [], undropped: string[] = [];
    await collectDroppedSourceFiles({ name: 'rec', isDirectory: true, createReader: () => ({ readEntries: (done: (entries: unknown[]) => void) => done(batches.shift() ?? []) }) } as unknown as FileSystemDirectoryEntry, 'rec', dropped, undropped);
    assert.deepEqual([dropped.map(found => found.path), undropped], [['rec/b.wav'], ['rec/locked', 'rec/gone.wav']]);
    await assert.rejects(collectDroppedSourceFiles(lockedEntry, 'locked', [], []), /no permission/u);

    assert.equal(leftOutText(strings, 'rec', ['a', 'b', 'c', 'd', 'e']), 'Not listed from rec, because reading failed: a, b, c (+2)');
});

test('opened files get free top-level names, and an idle listed file picked again keeps its entry', () => {
    const folder = new Map<string, File>([['/sources/rec/a.wav', file('a.wav')]]);
    const first = listOpenedFiles(folder, [file('a.wav'), file('a/b\u0001.wav', 5)], () => true);
    assert.deepEqual(first.map(added => added.sourceId), ['a.wav', 'a_b_.wav'], 'a file inside an opened folder is not reused');
    const again = listOpenedFiles(folder, [file('a.wav'), file('a.wav')], () => true);
    assert.deepEqual(again.map(added => added.sourceId), ['a.wav', 'a (2).wav'], 'one listed entry is reused once per pick');
    const loaded = listOpenedFiles(folder, [file('a.wav')], path => path !== '/sources/a.wav');
    assert.deepEqual(loaded.map(added => added.sourceId), ['a (2).wav'], 'a loaded entry is not reused');
    assert.deepEqual([...folder.keys()], ['/sources/rec/a.wav', '/sources/a.wav', '/sources/a_b_.wav', '/sources/a (2).wav']);
});

test('an opened folder is listed under its name; the same folder again is kept, another one with that name is numbered', () => {
    const folder = new Map<string, File>();
    const files = [{ path: 'rec/a.wav', file: file('a.wav') }];
    assert.deepEqual(listOpenedFolder(folder, 'rec', files), { root: '/sources/rec', added: true });
    assert.deepEqual(listOpenedFolder(folder, 'rec', files), { root: '/sources/rec', added: false });
    assert.deepEqual(listOpenedFolder(folder, 'rec', [{ path: 'rec/a.wav', file: file('a.wav', 99) }]), { root: '/sources/rec (2)', added: true });
    assert.deepEqual([...folder.keys()], ['/sources/rec/a.wav', '/sources/rec (2)/a.wav']);
});

test('a list of one folder is shown under its name, anything else from /sources', () => {
    assert.deepEqual(listingRoot(['/sources/rec/a.wav', '/sources/rec/d/b.wav']), { rootPath: '/sources/rec', rootLabel: 'rec' });
    assert.deepEqual(listingRoot(['/sources/rec/a.wav', '/sources/a.wav']), { rootPath: '/sources', rootLabel: '' });
    assert.deepEqual(listingRoot(['/sources/a.wav']), { rootPath: '/sources', rootLabel: '' });
    assert.deepEqual(listingRoot([]), { rootPath: '/sources', rootLabel: '' });
});

test('the limit checks name the Worker limits in MiB', () => {
    const sized = (name: string, size: number) => inputTooLarge({ name, size }, limits, strings);
    assert.equal(sized('a.wav', limits.maxInputBytes), undefined);
    assert.equal(sized('a.csv', limits.maxCsvBytes), undefined);
    assert.equal(sized('a.CSV', limits.maxCsvBytes + 1), strings.browserCsvTooLarge.replace('{mib}', '4'));
    assert.equal(sized('a.wav', limits.maxInputBytes + 1), strings.browserInputTooLarge.replace('{mib}', '16'));
    assert.equal(sessionFull(1, limits, strings), undefined);
    assert.equal(sessionFull(2, limits, strings), strings.browserAggregateLimit.replace('{count}', '2'), 'the session holds maxSources tracks');
});

test('a batch reports its failures grouped by reason, else the last file and the track count', () => {
    assert.equal(new LoadFailures().announcement(strings, 'b.wav', 2), `b.wav: ${strings.browserReady.replace('{count}', '2')}`);
    const failures = new LoadFailures();
    failures.add('a.wav', new Error('full'), '/sources/a.wav');
    failures.add('b.wav', new Error('full'), '/sources/b.wav');
    failures.add('c.wav', 'broken', '/sources/c.wav');
    assert.equal(failures.announcement(strings, 'c.wav', 0), [
        strings.browserFileFailed.replace('{file}', 'a.wav (+1)').replace('{error}', 'full'),
        strings.browserFileFailed.replace('{file}', 'c.wav').replace('{error}', 'broken'),
    ].join(' | '));
    // The line that stays under the top row (#1565): how many were added, each that was not by its name, and why.
    const told = failures.leftOut(strings, 5);
    assert.deepEqual(told.filePaths, ['/sources/a.wav', '/sources/b.wav', '/sources/c.wav']);
    assert.deepEqual(told.full, [], 'Rule: only a file for which no track was left can be given one by taking others off (docs/display-rules.md R1). Fix: LoadFailures in src/webview/runtime/web/staticSources.ts');
    const noTrack = new LoadFailures();
    noTrack.add('d.wav', new NoTrackLeft('full'), '/sources/d.wav');
    assert.deepEqual(noTrack.leftOut(strings, 1).full, ['/sources/d.wav']);
    assert.equal(told.text, '2 added. Not added (3): a.wav, b.wav, c.wav. full broken');
    assert.equal(failures.leftOut(strings, 3).text, 'Not added (3): a.wav, b.wav, c.wav. full broken', 'none was added: nothing is said of 0');
    assert.deepEqual(new LoadFailures().leftOut(strings, 3), { type: 'files-left-out', filePaths: [], full: [], text: null }, 'all were added: the line goes');
});

/** Each visit opens the folder `rec` with these files, on what the visits before stored. */
function folderVisits() {
    const kept = new Map<string, unknown>();
    const store = { read: async (key: string) => kept.get(key), write: async (key: string, value: unknown) => { kept.set(key, value); } };
    const visit = (...files: File[]) => createFolderKeys(new Map(files.map(each => [`/sources/rec/${each.name}`, each])), store);
    return { kept, visit };
}
const SESSION = 'awa.session.x:/sources/rec';

test('a folder\'s session is kept by the browser\'s own key for it, never by reading a file', () => {
    const keys = folderVisits().visit(file('a.wav'));
    assert.equal(keys.isFolderKey(SESSION), true);
    assert.equal(keys.isFolderKey('awa.scanIndex.x:/sources/rec'), false, 'no scan index is kept: the entry scans nothing');
    assert.equal(keys.isFolderKey('audioWandasAnalyzer.viewState'), false);
    assert.equal(keys.identity('/sources/rec/a.wav'), 'a.wav|10|1');
    assert.equal(keys.identity('/sources/gone.wav'), undefined);
});

test('a folder finds its session again with a recording added, rewritten or taken away (#1231)', async () => {
    const { visit } = folderVisits();
    const [a, b, c] = [file('a.wav'), file('b.wav'), file('c.wav')];
    await visit(b, c).write(SESSION, 'memos');
    assert.equal(await visit(b, c).read(SESSION), 'memos');
    assert.equal(await visit(a, b, c).read(SESSION), 'memos', 'one added, first in the list');
    assert.equal(await visit(b).read(SESSION), 'memos', 'one missing');
    assert.equal(await visit(a, file('b.wav', 11), c).read(SESSION), 'memos', 'one rewritten');
    await visit(a, b, c).write(SESSION, 'more memos');
    assert.equal(await visit(b, c).read(SESSION), 'more memos', 'one session goes on, not one for each listing');
});

test('another folder of the same name has a session of its own, also where a few files are in both (#1231)', async () => {
    const { visit } = folderVisits();
    const day = (n: number): File[] => ['a.wav', 'b.wav', 'c.wav'].map(name => file(name, 10, n));
    const noise = file('noise.wav');
    await visit(...day(1), noise).write(SESSION, 'day 1');
    assert.equal(await visit(...day(2), noise).read(SESSION), undefined, 'the same names with other content, and one file in both');
    await visit(...day(2), noise).write(SESSION, 'day 2');
    assert.deepEqual([await visit(...day(1), noise).read(SESSION), await visit(...day(2), noise).read(SESSION)], ['day 1', 'day 2']);
    // A folder a day of one recording and the same calibration beside it: half of the files are in both.
    const small = folderVisits().visit;
    await small(file('r.wav', 10, 1), noise).write(SESSION, 'day 1');
    assert.equal(await small(file('r.wav', 10, 2), noise).read(SESSION), undefined, 'Rule: a memo is never shown on another recording. Fix: staticSources.ts sameFolder()');
});

test('a session stored by a version up to 0.4.0 is found, and from then on also with a recording added (#1231)', async () => {
    const { kept, visit } = folderVisits();
    const [a, b] = [file('a.wav'), file('b.wav')];
    await visit(a, b).write(SESSION, 'memos');
    // Those versions kept no list of a folder's files.
    kept.delete('awa.folders.v1:/sources/rec');
    assert.match([...kept.keys()].join(), /^awa\.session\.x:\/sources\/rec#2:[0-9a-f]{8}$/);
    assert.equal(await visit(a, b).read(SESSION), 'memos');
    assert.equal(await visit(a, b, file('c.wav')).read(SESSION), 'memos', 'nothing was saved in between');
});
