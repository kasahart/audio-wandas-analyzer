import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { findingsFile } from '../extension/findingsFile';
import { FINDINGS_NAME, notOvertaken, readFindings, withNote, withVerdicts, type FindingNote } from '../shared/findings/findings';
import { createVerdictWriter, openFindings, type FindingNoteMessage, type FindingVerdictMessage } from '../shared/findings/findingsMessages';
import { getStrings } from '../shared/i18n/strings';
import { openedRecipe } from '../shared/recipe/recipeOpen';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { recipeChain, recipeUpTo } from '../shared/recipe/recipeSteps';
import { reportRecipe } from '../shared/recipe/regionRecipe';
import { parsePanelMessage } from '../shared/protocol/panelMessages';
import { isHostInboundMessage } from '../webview/runtime/common/hostMessaging';
import { authorWords } from '../shared/findings/findingWords';
import { valueWords } from '../webview/runtime/findings/findingsPanel';
import { createKeptFindings } from '../webview/runtime/web/keptFindings';
import { markOnLane } from '../webview/screens/markedPlace';

const one = { id: 'a', text: 'higher at 3.5 kHz', recording: 'day2/fan-09.wav', base: 'fan-01.wav', frequencyHz: 3500, differenceDb: 25.8 };
const fileOf = (findings: unknown[], more: Record<string, unknown> = {}): string => JSON.stringify({ format: 'wavegaze.findings', version: '1.0', ...more, findings });
const readOne = (more: Record<string, unknown>): unknown => { const read = readFindings(fileOf([{ ...one, ...more }])); return 'fault' in read ? read : read.findings[0]; };
const given = (more: Partial<FindingVerdictMessage['given']> = {}): FindingVerdictMessage['given'] => ({ id: 'a', text: one.text, verdict: 'accepted', reason: '', ...more });

test('a finding names its two recordings below the folder, its place as a band, and what else it says is optional', () => {
    const read = readOne({}) as { band: [number, number] };
    assert.ok(Math.abs(read.band[0] - 3118.1) < 0.1 && Math.abs(read.band[1] - 3928.6) < 0.1, `a third of an octave about the frequency: ${read.band.join('–')}`);
    assert.deepEqual({ ...read, band: null }, { id: 'a', text: one.text, recording: 'day2/fan-09.wav', base: 'fan-01.wav', band: null, differenceDb: 25.8, recipe: null, recordingContent: null, baseContent: null, verdict: null, reason: '', author: null, writtenAt: null });
    assert.deepEqual((readOne({ bandHz: [0, 200] }) as { band: unknown }).band, [0, 200]);
    assert.equal((readOne({ frequencyHz: undefined }) as { band: unknown }).band, null);
    assert.equal((readOne({ recording: 'day2\\fan-09.wav' }) as { recording: string }).recording, 'day2/fan-09.wav');
    assert.equal((readOne({ verdict: 'perhaps' }) as { verdict: unknown }).verdict, null);
    assert.ok('findings' in readFindings(`\uFEFF${fileOf([one])}`), 'a byte order mark is no fault');
});

test('a file that cannot be read as findings says what is wrong and where', () => {
    assert.deepEqual(readFindings('{'), { fault: 'json' });
    assert.deepEqual(readFindings('[]'), { fault: 'format' });
    assert.deepEqual(readFindings(fileOf([one], { version: '2.0' })), { fault: 'format' });
    for (const wrong of [{ id: '' }, { text: undefined }, { recording: '../x.wav' }, { recording: '/x.wav' }, { base: 'C:\\x.wav' }, { frequencyHz: -1 }, { bandHz: [300, 200] }, { differenceDb: '3' }]) {
        assert.deepEqual(readFindings(fileOf([{ ...one, id: 'b' }, { ...one, ...wrong }])), { fault: 'finding', number: 2 }, JSON.stringify(wrong));
    }
    assert.deepEqual(readFindings(fileOf([one, one])), { fault: 'finding', number: 2 }, 'an id is one finding\'s');
});

test('a verdict goes on its own finding and leaves the rest of the file as it was', () => {
    const file = fileOf([one, { ...one, id: 'b', note: 'mine' }], { by: 'a script' }), at = '2026-12-30T07:00:00.000Z';
    const written = JSON.parse(withVerdicts(file, [{ ...given({ id: 'b', verdict: 'rejected', reason: 'steady' }), at }])!) as Record<string, unknown>;
    assert.deepEqual(written, { format: 'wavegaze.findings', version: '1.0', by: 'a script', findings: [one, { ...one, id: 'b', note: 'mine', verdict: 'rejected', reason: 'steady', judgedAt: at }] });
    assert.equal(withVerdicts(file, [{ ...given({ text: 'another' }), at }]), null, 'the same id with other words is another finding');
    const back = JSON.parse(withVerdicts(file, [{ ...given({ verdict: null }), at }])!) as { findings: Array<Record<string, unknown>> };
    assert.deepEqual([back.findings[0]['verdict'], back.findings[0]['judgedAt']], [null, null]);
    const kept = [{ ...given(), at }];
    assert.deepEqual(notOvertaken(fileOf([{ ...one, judgedAt: '2026-12-30T08:00:00Z' }]), kept), [], 'the file\'s later verdict stands');
    assert.deepEqual(notOvertaken(fileOf([one]), kept), kept);
});

test('VS Code: verdicts are written one after another into the opened folder\'s file, each over the file as it is then', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'awa-findings-')), file = path.join(folder, FINDINGS_NAME);
    try {
        const ports = findingsFile(() => folder);
        assert.deepEqual(await openFindings(ports, folder), { type: 'findings', file: null, folder, verdictsGo: 'file' });
        await writeFile(file, fileOf([one, { ...one, id: 'b' }]));
        const write = createVerdictWriter(ports, () => 'gone', () => '2026-12-30T07:00:00.000Z');
        const ask = (more: Partial<FindingVerdictMessage['given']>, rootPath = folder): FindingVerdictMessage => ({ type: 'finding-verdict', requestId: '1', rootPath, folder: rootPath, given: given(more) });
        await Promise.all([write(ask({})), write(ask({ id: 'b', verdict: 'unsure' })), assert.rejects(write(ask({ id: 'c' })), /gone/), assert.rejects(write(ask({}, tmpdir())), /gone/)]);
        const read = readFindings(await readFile(file, 'utf8'));
        assert.ok('findings' in read);
        assert.deepEqual(read.findings.map(({ verdict }) => verdict), ['accepted', 'unsure']);
        assert.deepEqual(await readdir(folder), [FINDINGS_NAME], 'nothing else is left in the folder');
        await rm(file);
        await assert.rejects(write(ask({})), /gone/, 'a file taken away is not made again');
        assert.deepEqual(await readdir(folder), []);
    } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the browser: verdicts are kept by the folder, come back with the file, and give way to a later one in it', async () => {
    const stored = new Map<string, unknown>(), store = { read: (key: string) => Promise.resolve(stored.get(key)), write: (key: string, value: unknown) => { stored.set(key, value); return Promise.resolve(); } };
    const kept = createKeptFindings(store, 'changed'), { ports } = kept;
    assert.equal((await openFindings(ports, '/sources/rec')).file, null);
    kept.opened(new File([fileOf([one])], FINDINGS_NAME), '/sources/rec');
    const write = createVerdictWriter(ports, () => 'gone', () => '2026-12-30T07:00:00.000Z');
    await write({ type: 'finding-verdict', requestId: '1', rootPath: '/sources', folder: '/sources/rec', given: given({ reason: 'heard' }) });
    const verdictOf = async (): Promise<unknown> => { const read = readFindings((await openFindings(ports, '/sources')).file!); return 'fault' in read ? read : [read.findings[0].verdict, read.findings[0].reason]; };
    assert.deepEqual(await verdictOf(), ['accepted', 'heard'], 'whatever else is listed beside the folder');
    assert.equal((await openFindings(ports, '/sources')).folder, '/sources/rec', 'its recordings are below its own folder');
    kept.opened(new File([fileOf([one])], FINDINGS_NAME), '/sources/other');
    assert.deepEqual(await verdictOf(), [null, '']);
    assert.equal(kept.opened(null, '/sources/beside'), false, 'a folder without the file leaves the findings of another');
    assert.equal(kept.opened(null, '/sources/other'), true, 'the same folder, its file taken away, has none');
    assert.equal((await openFindings(ports, '/sources')).file, null);
    // A verdict on its way while another folder is opened goes to its own folder.
    kept.opened(new File([fileOf([one])], FINDINGS_NAME), '/sources/slow');
    const slow = write({ type: 'finding-verdict', requestId: '3', rootPath: '/sources/slow', folder: '/sources/slow', given: given({ verdict: 'unsure' }) });
    kept.opened(new File([fileOf([one])], FINDINGS_NAME), '/sources/next');
    await slow;
    assert.deepEqual([stored.has('awa.findings.v1:/sources/slow'), stored.has('awa.findings.v1:/sources/next')], [true, false]);
    // The file's own verdicts: taken back, one stays so, and one not touched is not kept as if given here.
    kept.opened(new File([fileOf([{ ...one, verdict: 'accepted' }, { ...one, id: 'b', verdict: 'accepted' }])], FINDINGS_NAME), '/sources/judged');
    await write({ type: 'finding-verdict', requestId: '2', rootPath: '/sources', folder: '/sources/judged', given: given({ verdict: null }) });
    const judged = readFindings((await openFindings(ports, '/sources')).file!);
    assert.deepEqual('fault' in judged ? judged : judged.findings.map(({ verdict }) => verdict), [null, 'accepted']);
    assert.deepEqual((stored.get('awa.findings.v1:/sources/judged') as Array<{ id: string }>).map(({ id }) => id), ['a']);
    kept.opened(new File([fileOf([{ ...one, verdict: 'rejected', reason: 'later', judgedAt: '2100-01-01T00:00:00Z' }])], FINDINGS_NAME), '/sources/rec');
    assert.deepEqual(await verdictOf(), ['rejected', 'later']);
});

const noteOf = (more: Partial<FindingNote> = {}): FindingNote => ({ id: 'n', text: 'the whine is gone', was: null, author: 'Aoi', recording: 'fan-09.wav', base: 'fan-01.wav', recipe: null, recordingContent: 'sha256:9', baseContent: null, ...more });
const itemsIn = (file: string | null): Array<Record<string, unknown>> => (JSON.parse(file ?? '{"findings":[]}') as { findings: Array<Record<string, unknown>> }).findings;
const DAY = '2026-12-30T07:00:00.000Z', LATER = '2026-12-31T07:00:00.000Z';

test('a finding says who wrote it where its file does, and a person or a program is told apart (#1531)', () => {
    const authorOf = (more: Record<string, unknown>): unknown => (readOne(more) as { author: unknown }).author;
    assert.deepEqual([authorOf({ author: 'Claude', authorKind: 'program' }), authorOf({ authorKind: 'person' }), authorOf({ author: 'Aoi', authorKind: 'robot' }), authorOf({ author: 3 })],
        [{ name: 'Claude', kind: 'program' }, { name: '', kind: 'person' }, { name: 'Aoi', kind: null }, null]);
    assert.deepEqual([(readOne({ writtenAt: DAY }) as { writtenAt: unknown }).writtenAt, (readOne({ writtenAt: 'soon' }) as { writtenAt: unknown }).writtenAt], [DAY, null]);
    const strings = getStrings('en');
    assert.deepEqual([{ name: 'Claude', kind: 'program' as const }, { name: '', kind: 'person' as const }, null].map(author => authorWords(strings, author)), ['Written by Claude (a program)', 'Written by no name given', '']);
});

test('a person\'s finding is added, changed and taken away with its author; a program\'s words are no one\'s to change (#1531)', () => {
    const first = withNote(null, noteOf(), DAY);
    assert.deepEqual(itemsIn(first), [{ id: 'n', text: 'the whine is gone', recording: 'fan-09.wav', base: 'fan-01.wav', author: 'Aoi', authorKind: 'person', writtenAt: DAY, recordingContentId: 'sha256:9' }], 'the first one makes the file');
    assert.ok('findings' in readFindings(first!));
    const theirs = { ...one, author: 'Claude', authorKind: 'program' }, file = withNote(fileOf([theirs], { by: 'a script' }), noteOf(), DAY)!;
    assert.deepEqual([(JSON.parse(file) as { by: string }).by, itemsIn(file)[0]], ['a script', theirs], 'the rest of the file stays');
    const judged = withVerdicts(file, [{ id: 'n', text: 'the whine is gone', verdict: 'accepted', reason: '', at: DAY }])!;
    const changed = withNote(judged, noteOf({ text: 'less whine', was: 'the whine is gone', author: '' }), LATER)!;
    assert.deepEqual(itemsIn(changed)[1], { id: 'n', text: 'less whine', recording: 'fan-09.wav', base: 'fan-01.wav', authorKind: 'person', writtenAt: LATER, recordingContentId: 'sha256:9' }, 'a verdict was on the words before');
    assert.deepEqual(itemsIn(withNote(changed, noteOf({ text: null, was: 'less whine' }), LATER)), [theirs]);
    assert.equal(withNote(file, noteOf({ id: 'a', text: 'mine', was: one.text }), DAY), null, 'a program\'s');
    assert.equal(withNote(file, noteOf({ text: 'x', was: 'other words' }), DAY), null, 'changed meanwhile');
    assert.equal(withNote(null, noteOf({ was: 'the whine is gone' }), DAY), null, 'a file taken away is not made again');
    assert.equal(withNote('{', noteOf(), DAY), null, 'a file that cannot be read is not written over');
    assert.equal(withNote(fileOf(Array.from({ length: 500 }, (_, id) => ({ ...one, id: String(id) }))), noteOf(), DAY), null, 'more than is read');
});

test('VS Code: the first finding written makes the folder\'s file, and none is written where no folder is open (#1531)', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'awa-notes-'));
    try {
        const write = createVerdictWriter(findingsFile(() => folder), () => 'gone', () => DAY);
        const ask = (rootPath: string): FindingNoteMessage => ({ type: 'finding-note', requestId: '1', rootPath, folder: rootPath, note: noteOf() });
        await write(ask(folder));
        assert.deepEqual(itemsIn(await readFile(path.join(folder, FINDINGS_NAME), 'utf8')).map(item => item['author']), ['Aoi']);
        await assert.rejects(write(ask('')));
        assert.deepEqual(await readdir(folder), [FINDINGS_NAME]);
    } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the browser: findings written are kept by the folder, with or without a file of its own, and give way to a later word in it (#1531)', async () => {
    const stored = new Map<string, unknown>(), store = { read: (key: string) => Promise.resolve(stored.get(key)), write: (key: string, value: unknown) => { stored.set(key, value); return Promise.resolve(); } };
    const kept = createKeptFindings(store, 'changed'), folder = '/sources/rec', write = createVerdictWriter(kept.ports, () => 'gone', () => DAY);
    const put = (more: Partial<FindingNote>): Promise<string> => write({ type: 'finding-note', requestId: '1', rootPath: folder, folder, note: noteOf(more) });
    const now = async (): Promise<unknown[]> => itemsIn((await openFindings(kept.ports, folder)).file).map(item => [item['id'], item['text'], item['verdict'] ?? null]);
    assert.equal((await openFindings(kept.ports, folder)).file, null);
    await put({});
    assert.deepEqual(await now(), [['n', 'the whine is gone', null]]);
    // The folder gets a file of its own: both are there, and a verdict goes on either.
    const own = { ...one, author: 'Ren', authorKind: 'person', writtenAt: DAY };
    kept.opened(new File([fileOf([own])], FINDINGS_NAME), folder);
    await write({ type: 'finding-verdict', requestId: '2', rootPath: folder, folder, given: given() });
    assert.deepEqual(await now(), [['a', one.text, 'accepted'], ['n', 'the whine is gone', null]]);
    await put({ id: 'a', text: 'higher at 3.4 kHz', was: one.text, author: '' });
    assert.deepEqual(itemsIn((await openFindings(kept.ports, folder)).file).map(item => [item['author'], item['authorKind']])[0], [undefined, 'person'], 'an author taken off stays off when the folder is read again');
    await put({ text: null, was: 'the whine is gone' });
    assert.deepEqual(await now(), [['a', 'higher at 3.4 kHz', null]]);
    await put({ id: 'a', text: null, was: 'higher at 3.4 kHz' });
    assert.deepEqual(await now(), [], 'one of the file\'s own stays away');
    kept.opened(new File([fileOf([{ ...own, text: 'again', writtenAt: '2100-01-01T00:00:00Z' }])], FINDINGS_NAME), folder);
    assert.deepEqual(await now(), [['a', 'again', null]], 'the file\'s later word stands');
    // A verdict the file itself has is of its words: not of those written over them.
    kept.opened(new File([fileOf([{ ...own, verdict: 'rejected', judgedAt: DAY }])], FINDINGS_NAME), '/sources/judged');
    await write({ type: 'finding-note', requestId: '3', rootPath: '/sources/judged', folder: '/sources/judged', note: noteOf({ id: 'a', text: 'higher at 3.3 kHz', was: one.text }) });
    assert.deepEqual(itemsIn((await openFindings(kept.ports, '/sources/judged')).file).map(item => [item['text'], item['verdict'] ?? null]), [['higher at 3.3 kHz', null]]);
});

test('the steps kept with a finding end at the step on show, and open again on it with the region (#1531)', () => {
    const recipe = JSON.parse(readFileSync(path.join(__dirname, '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
    const part = recipeUpTo(recipe, 'node-1');
    assert.deepEqual([recipeChain(part).map(node => node.id), part.output], [['node-0', 'node-1'], 'node-1']);
    assert.equal(recipeUpTo(recipe, 'gone'), recipe);
    assert.deepEqual(recipeUpTo(recipe, 'node-2'), recipe);
    const opened = openedRecipe(reportRecipe(part, { start: 1, end: 2 }));
    assert.deepEqual('recipe' in opened && [opened.recipe.output, opened.range], ['node-1', { start: 1, end: 2 }]);
});

test('only whole messages cross', () => {
    const message = { type: 'finding-verdict', requestId: '1', rootPath: '/r', folder: '/r', given: given() };
    assert.deepEqual(parsePanelMessage(message), message);
    for (const wrong of [{ ...message, rootPath: 1 }, { ...message, folder: undefined }, { ...message, given: given({ verdict: 'yes' as never }) }, { ...message, given: given({ reason: 'x'.repeat(2001) }) }, { type: 'finding-verdict' }]) assert.equal(parsePanelMessage(wrong), undefined);
    const note = { type: 'finding-note', requestId: '1', rootPath: '/r', folder: '/r', note: noteOf() };
    assert.deepEqual(parsePanelMessage(note), note);
    for (const wrong of [{ text: '' }, { text: 'x'.repeat(2001) }, { author: 'x'.repeat(81) }, { recording: '../x.wav' }, { base: '/x.wav' }, { recipe: [] as never }, { id: '' }]) assert.equal(parsePanelMessage({ ...note, note: noteOf(wrong) }), undefined, JSON.stringify(wrong).slice(0, 60));
    assert.ok(isHostInboundMessage({ type: 'findings', file: null, folder: '/r', verdictsGo: 'kept' }) && isHostInboundMessage({ type: 'finding-verdict-result', requestId: '1', error: 'no' }));
    assert.ok(!isHostInboundMessage({ type: 'findings', file: 3, folder: '/r', verdictsGo: 'kept' }) && !isHostInboundMessage({ type: 'findings', file: null, verdictsGo: 'kept' }) && !isHostInboundMessage({ type: 'finding-verdict-result', requestId: '1' }));
});

test('the finding\'s number stands beside the page\'s own, the same within a tenth of a decibel where both are of the same steps', () => {
    const strings = getStrings('en'), here = (value: number) => ({ at: '', amount: '', above: value > 0, value, range: '', calibrated: false });
    assert.deepEqual(valueWords(strings, 25.8, here(25.7), true), { text: 'Finding says +25.8 dB · This screen +25.7 dB', mark: '✓ Same', same: true });
    assert.deepEqual(valueWords(strings, 12, here(29.1), true), { text: 'Finding says +12.0 dB · This screen +29.1 dB', mark: 'Differs by +17.1 dB', same: false });
    assert.deepEqual(valueWords(strings, 12, here(29.1), false), { text: 'Finding says +12.0 dB · This screen +29.1 dB', mark: '', same: null }, 'worked out with other steps, two numbers are not held against each other');
    assert.equal(valueWords(strings, 12, here(-12), true).text, 'Finding says +12.0 dB · This screen −12.0 dB');
    assert.equal(valueWords(strings, null, here(3), true).mark, '');
    assert.equal(valueWords(strings, 12, undefined, true).text, 'Finding says +12.0 dB · …');
    assert.equal(valueWords(strings, 12, null, true).text, 'Finding says +12.0 dB · No value on this screen');
});

test('a place out of the range shown is not marked, one partly in it is cut at the plot\'s edge', () => {
    const frame = { left: 50, top: 10, width: 200, height: 100 };
    assert.deepEqual(markOnLane(frame, 'x', [100, 120]), { axis: 'x', low: 100, high: 120 });
    assert.deepEqual(markOnLane(frame, 'y', [140, 90]), { axis: 'y', low: 90, high: 110 });
    assert.equal(markOnLane(frame, 'x', [10, 40]), null);
});
