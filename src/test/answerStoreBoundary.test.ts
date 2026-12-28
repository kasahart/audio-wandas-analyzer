/**
 * The answer store's boundary (docs/plot-layers.md, layer 1): answers are kept in answerStore.ts (and the part of it the host shares, shared/answers/latestAnswers.ts) alone. The webview and the
 * host's side (src/extension, src/shared) are both read: a host's cache of answers (a stored scan, a track's analysis)
 * is an answer kept too. Outside the store no code keeps a Map, WeakMap, Set or array that outlives a call (a closure's, a class's or a module's) unless it is listed
 * in NOT_ANSWERS with what it holds instead (a request's callbacks, a canvas's drawing, a gesture's state); and no
 * answer source schedules with a timer (a failure's pause or wake of its own), known by the call, not by its names. The list only shrinks: an entry that no longer matches fails too, so a
 * cache moved onto the store is taken off it.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { isNewPath } from './helpers/newPath';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { ANSWER_DECLARATIONS, answerProgram, findAnswerWrites, findFileKeysWithoutVersion, findFilelessKeys, findHeldCollections, findLatestAnswers, findScheduling, isAnswerSource, type HeldCollection } from './answerBoundary';
import { FILELESS_KEYS, LATEST_ANSWERS, NOT_ANSWER_WRITES, NOT_ANSWERS, SCHEDULING_OWNERS, SCHEDULING_OWNERS_CEILING, UNMIGRATED_CEILING, type Listed } from './answerBoundaryAllowlist';

const repoRoot = path.resolve(__dirname, '..', '..');
const STORE = new Set(['src/webview/runtime/common/answerStore.ts', 'src/webview/runtime/common/answerTypes.ts', 'src/shared/answers/latestAnswers.ts']);

function webviewSources(): string[] {
    const found: string[] = [];
    const walk = (dir: string): void => {
        for (const name of readdirSync(path.join(repoRoot, dir)).sort()) {
            const rel = `${dir}/${name}`;
            if (statSync(path.join(repoRoot, rel)).isDirectory()) walk(rel);
            // The new figure path's own code is held by its own rules (helpers/newPath.ts), not this scan.
            else if (rel.endsWith('.ts') && !rel.endsWith('.d.ts') && !STORE.has(rel) && !isNewPath(rel)) found.push(rel);
        }
    };
    // The webview, and the host's side, whose caches of answers (stored scans, a track's analysis) are answers kept too.
    for (const dir of ['src/webview', 'src/extension', 'src/shared']) walk(dir);
    return found;
}

const sources = (): Array<{ file: string; source: ts.SourceFile }> => webviewSources().map(file => ({
    file, source: ts.createSourceFile(file, readFileSync(path.join(repoRoot, file), 'utf8'), ts.ScriptTarget.Latest, true),
}));

const id = (held: Pick<HeldCollection, 'file' | 'name'>): string => `${held.file}#${held.name}`;

test('outside the answer store, every collection that outlives a call is listed with what it holds instead of answers', () => {
    const found = sources().flatMap(({ file, source }) => findHeldCollections(file, source));
    const unlisted = found.filter(held => !(id(held) in NOT_ANSWERS));
    assert.deepEqual(unlisted.map(held => `${id(held)} (${held.kind}, line ${held.line})`), [],
        'Answers are kept in answerStore.ts (createAnswerStore / createLatestAnswers): its key holds the file version, calibration, recipe, region and condition, '
        + 'and its states hold pending, failed (retried after FAILED_RETRY_MS), empty and missing. A collection that holds no answer goes in NOT_ANSWERS with what it holds.');
    const ids = new Set(found.map(id));
    assert.deepEqual(Object.keys(NOT_ANSWERS).filter(entry => !ids.has(entry)), [], 'an entry that matches nothing any more is taken off NOT_ANSWERS (the list only shrinks)');
    for (const [entry, reason] of Object.entries(NOT_ANSWERS)) assert.ok(reason.why.trim().length >= 12, `${entry} says what it holds`);
});

test('the boundary check finds a cache of answers added outside the store (mutation)', () => {
    // A source as a cache would be written outside the store: a factory's Map of answers, and a failure time of its own.
    const text = `
        export function createSource(post: (m: unknown) => void) {
            const answers = new Map<string, number>();
            const kept: number[] = [];
            const failedAt = new Map<string, number>();
            return {
                get(key: string) { kept.push(1); return answers.get(key); },
                set(key: string, value: number) { answers.set(key, value); failedAt.delete(key); },
            };
        }
        export function transient(xs: number[]) {
            const seen = new Set<number>();
            return xs.filter(x => (seen.has(x) ? false : (seen.add(x), true)));
        }
        export class Holder { private readonly byKey = new Map<string, number>(); }
        const moduleCache = new WeakMap<object, number>();
        export const read = (o: object) => moduleCache.get(o);
    `;
    const source = ts.createSourceFile('mutant.ts', text, ts.ScriptTarget.Latest, true);
    assert.deepEqual(findHeldCollections('mutant.ts', source).map(held => held.name).sort(), ['answers', 'byKey', 'failedAt', 'kept', 'moduleCache']);
});

test('an answer of a file names the file\'s own version and calibration in its key, never leaves them to the ask', () => {
    assert.deepEqual(sources().flatMap(({ file, source }) => findFileKeysWithoutVersion(file, source)), []);
    const mutant = ts.createSourceFile('m.ts', "answerKey({ ask: 'spec', file: path, version: { by: 'request' } });", ts.ScriptTarget.Latest, true);
    assert.deepEqual(findFileKeysWithoutVersion('m.ts', mutant), ['m.ts:1']);
});

/** The webview's sources with a type checker: an answer is known by its type, not by what its variable is called. */
const ANSWER_FILES = new Set(ANSWER_DECLARATIONS.map(file => ts.sys.resolvePath(path.join(repoRoot, file))));
let typed: ts.Program | null = null;
const program = (): ts.Program => (typed ??= answerProgram(repoRoot, webviewSources()));
const writesIn = (checked: ts.Program, files: readonly string[]): string[] => files.flatMap(file => {
    const source = checked.getSourceFile(path.join(repoRoot, file));
    assert.ok(source, file);
    return findAnswerWrites(file, source, checked.getTypeChecker(), ANSWER_FILES);
});

test('outside the answer store, no host answer is written into a field of an object or a lasting let, except those listed with why', () => {
    const found = writesIn(program(), webviewSources());
    assert.deepEqual(found.filter(entry => !(entry in NOT_ANSWER_WRITES)), [], 'An answer is kept in answerStore.ts (createAnswerSlot for one per track), not in an object\'s field or a let');
    assert.deepEqual(Object.keys(NOT_ANSWER_WRITES).filter(entry => !found.includes(entry)), [], 'an entry that matches nothing any more is taken off NOT_ANSWER_WRITES (the list only shrinks)');
    for (const [entry, reason] of Object.entries(NOT_ANSWER_WRITES)) assert.ok(reason.why.trim().length >= 12, `${entry} says why`);
});

test('the write check knows an answer by its type, whatever it is called: a field, an element\'s field, an object kept as a cache, a lasting let (mutation)', () => {
    const file = 'src/webview/runtime/common/__answerWriteMutant.ts';
    const text = `
        import type { HostInboundMessage } from './hostMessaging';
                type Kept = Extract<HostInboundMessage, { type: 'track-answers-result' }>['channels'][number];
        export function createKeeper(target: Array<{ kept?: Kept }>, label: { textContent: string }, record: { kept?: unknown; size?: number }) {
            let last: Kept | null = null;
            let count = 0;
            const byPath: Record<string, unknown> = {};
            return {
                take(event: HostInboundMessage) {
                    if (event.type !== 'track-answers-result') return;
                    event.channels.forEach((channel, index) => { if (target[index]) target[index].kept = channel; });
                    last = event.channels[0] ?? null;
                    record.kept = { x: event.requestId };
                    record.size = 3;
                    count = count + 1;
                    byPath[event.filePath] = event.channels;
                    label.textContent = event.filePath;
                },
                last: () => last, count: () => count,
            };
        }
        export function local(event: HostInboundMessage) { let seen = event.type; return seen; }
    `;
    const checked = answerProgram(repoRoot, [], { [file]: text });
    assert.deepEqual(writesIn(checked, [file]).sort(), [`${file}#byPath[event.filePath]`, `${file}#let last`, `${file}#record.kept`, `${file}#target[index].kept`]);
});

test('no answer source schedules with a timer of its own: when a failed answer is asked again is the store\'s (whenFailureEnds)', () => {
    const checked = program();
    const timed = new Map<string, string[]>();
    for (const file of webviewSources()) {
        const source = checked.getSourceFile(path.join(repoRoot, file));
        assert.ok(source, file);
        if (!isAnswerSource(source, checked.getTypeChecker())) continue;
        const found = findScheduling(file, source, checked.getTypeChecker());
        if (found.length) timed.set(file, found);
    }
    assert.deepEqual([...timed].filter(([file]) => !(file in SCHEDULING_OWNERS)).flatMap(([, found]) => found), [],
        'An answer source (a maker of answerStore.ts, or a fetched full source) keeps no timer: a failed read resumes through the store\'s whenFailureEnds, a pending one through whenSettled');
    assert.deepEqual(Object.keys(SCHEDULING_OWNERS).filter(file => !timed.has(file)), [], 'an entry that matches nothing any more is taken off SCHEDULING_OWNERS (the list only shrinks)');
    for (const [entry, reason] of Object.entries(SCHEDULING_OWNERS)) assert.ok(reason.why.trim().length >= 12, `${entry} says what its timers are for`);
    const owners = Object.keys(SCHEDULING_OWNERS).length;
    assert.ok(owners <= SCHEDULING_OWNERS_CEILING, `Rule: SCHEDULING_OWNERS only shrinks (docs/plot-layers.md, the answer store). ${owners} answer sources keep timers, more than the ${SCHEDULING_OWNERS_CEILING} allowed. Fix: take the new entry off SCHEDULING_OWNERS and wait through the store (whenFailureEnds for a failure, whenSettled for a pending answer), or move the timer out of the answer source.`);
    assert.equal(SCHEDULING_OWNERS_CEILING, owners, `Rule: SCHEDULING_OWNERS only shrinks, and its ceiling follows it down (docs/plot-layers.md, the answer store). It is down to ${owners}. Fix: lower SCHEDULING_OWNERS_CEILING in src/test/answerBoundaryAllowlist.ts to ${owners}.`);
    // The region peaks are an answer source: the rule holds them.
    for (const file of ['src/webview/runtime/common/regionPeak.ts']) {
        const source = checked.getSourceFile(path.join(repoRoot, file));
        assert.ok(source && isAnswerSource(source, checked.getTypeChecker()), `${file} is an answer source`);
    }
});

test('the timer rule knows a wake of its own by the call, whatever it is named: the `wakeAt` the name check let through (mutation)', () => {
    const file = 'src/webview/runtime/common/__wakeAtMutant.ts';
    // A wake of a source's own, under names no retry pattern matches, and through aliases.
    const text = `
        import { createAnswerStore, answerKey } from './answerStore';
        export function createSource(now: () => number) {
            const kept = createAnswerStore<number>({ capacity: 4, now });
            let woken: ReturnType<typeof setTimeout> | null = null;
            const wakeAt = (at: number, ready: () => void): void => {
                if (woken !== null) return;
                woken = setTimeout(() => { woken = null; ready(); }, Math.max(0, at - now()) + 1);
            };
            const later = globalThis.setTimeout;
            const { requestAnimationFrame: frame } = window;
            return {
                read(ready: () => void) { kept.ask(answerKey({ ask: 'x', version: { by: 'source' } })); wakeAt(now() + 10, ready); },
                soon(ready: () => void) { later(ready, 5); frame(ready); window.setInterval(ready, 100); },
            };
        }
        export function notASource(ready: () => void) { setTimeout(ready, 1); }
    `;
    const checked = answerProgram(repoRoot, [], { [file]: text });
    const source = checked.getSourceFile(path.join(repoRoot, file));
    assert.ok(source);
    assert.equal(isAnswerSource(source, checked.getTypeChecker()), true, 'it makes an answer store: an answer source');
    const lines = findScheduling(file, source, checked.getTypeChecker()).map(at => Number(at.split(':').pop()));
    // setTimeout in wakeAt (line 8), the alias taken (10), the destructured frame (11), the aliased calls (14).
    for (const line of [8, 10, 11, 14]) assert.ok(lines.includes(line), `line ${line} schedules: found ${lines.join(', ')}`);
    assert.ok(!lines.includes(5), 'a type of a timer schedules nothing');
    const plainFile = 'src/webview/runtime/common/__plainTimer.ts';
    const plainProgram = answerProgram(repoRoot, [], { [plainFile]: 'export const f = (r: () => void) => setTimeout(r, 1);' });
    const plain = plainProgram.getSourceFile(path.join(repoRoot, plainFile));
    assert.ok(plain);
    assert.equal(isAnswerSource(plain, plainProgram.getTypeChecker()), false, 'a file that makes no answer is no answer source');
});

const listed = (found: readonly string[], list: Record<string, Listed>, what: string): void => {
    assert.deepEqual(found.filter(entry => !(entry in list)), [], what);
    assert.deepEqual(Object.keys(list).filter(entry => !found.includes(entry)), [], 'an entry that matches nothing any more is taken off the list (it only shrinks)');
    for (const [entry, reason] of Object.entries(list)) assert.ok(reason.why.trim().length >= 12, `${entry} says why`);
};

test('every listed place says which kind it is, and the places still keeping answers outside the store are UNMIGRATED_CEILING, which only goes down', () => {
    const lists = { NOT_ANSWERS, NOT_ANSWER_WRITES, FILELESS_KEYS, LATEST_ANSWERS };
    const all = Object.entries(lists).flatMap(([name, list]) => Object.entries(list).map(([entry, reason]) => ({ at: `${name}: ${entry}`, reason })));
    for (const { at, reason } of all) assert.ok(['not-answer', 'in-layer', 'unmigrated'].includes(reason.kind), `${at} says its kind`);
    // A key of no file goes through the store (its key and states are the store's): never "no answer", never outside it.
    for (const [entry, reason] of Object.entries(FILELESS_KEYS)) assert.equal(reason.kind, 'in-layer', `${entry} is an answerKey: the store's`);
    const outside = all.filter(({ reason }) => reason.kind === 'unmigrated').map(({ at }) => at);
    assert.ok(outside.length <= UNMIGRATED_CEILING, `${outside.length} places keep answers outside the store, more than the ${UNMIGRATED_CEILING} allowed: a new one is moved onto the store, not listed\n${outside.join('\n')}`);
    assert.equal(UNMIGRATED_CEILING, outside.length, `places outside the store are down to ${outside.length}: lower UNMIGRATED_CEILING to it`);
});

test('an answer of no one file says where its versions are, each such key listed with how', () => {
    listed(sources().flatMap(({ file, source }) => findFilelessKeys(file, source)), FILELESS_KEYS,
        'An answerKey with no `file` keeps an answer of no one file: list it in FILELESS_KEYS with where the file versions and calibration are (the data keys, the request, the source)');
    const mutant = ts.createSourceFile('m.ts', "const pairKey = (request: string) => answerKey({ ask: request, version: { by: 'request' } });", ts.ScriptTarget.Latest, true);
    assert.deepEqual(findFilelessKeys('m.ts', mutant), ['m.ts#pairKey']);
});

test('every latest-answer place outside the store is listed with what keys it and what makes a value of it old', () => {
    listed(sources().flatMap(({ file, source }) => findLatestAnswers(file, source)), LATEST_ANSWERS,
        'createLatestAnswers keeps one value per subject with no file version or Recipe of its own: list it in LATEST_ANSWERS with what keys it and what keeps it current');
});

test('the boundary check finds a Map handed to a call, a parameter property\'s Map and an answer put with .set (mutation)', () => {
    const held = ts.createSourceFile('m.ts', `
        export function create(requests: { ask(meta: unknown): void }) {
            return { ask() { requests.ask({ row: 1, results: new Map<string, number>() }); } };
        }
        export class Session { constructor(private records = new Map<string, number>()) {} }
    `, ts.ScriptTarget.Latest, true);
    assert.deepEqual(findHeldCollections('m.ts', held).map(item => item.name).sort(), ['records', 'results']);
    const file = 'src/webview/runtime/common/__answerSetMutant.ts';
    const text = `
        import type { HostInboundMessage } from './hostMessaging';
        export function createKeeper() {
            const pending = { results: new Map<string, unknown>() };
            const local = (event: HostInboundMessage) => { const seen = new Map<string, unknown>(); seen.set('x', event); return seen.size; };
            return {
                take(event: HostInboundMessage) { pending.results.set(event.type, event); return local(event); },
                size: () => pending.results.size,
            };
        }
    `;
    const checked = answerProgram(repoRoot, [], { [file]: text });
    assert.deepEqual(writesIn(checked, [file]), [`${file}#pending.results.set`]);
});
