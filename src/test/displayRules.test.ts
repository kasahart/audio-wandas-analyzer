import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { detailsFile, displayRules } from './helpers/displayRules';
import { namedTest, testProblem } from './namedTest';

const repoRoot = path.resolve(__dirname, '..', '..');
const MAIN = 'docs/display-rules.md';
/** The most characters docs/display-rules.md may have. It only goes down: every change of a chart starts with reading it. */
const MOST_CHARACTERS = 7200;

interface Rule { id: string; tests: Array<{ file: string; name: string }>; pending: boolean }

function rules(): Rule[] {
    return displayRules().map(({ id, short, details }) => {
        const lines = `${short}\n${details}`.split('\n');
        const listed = lines.map(line => /^- テスト: `([^`]+)` › (.+)$/.exec(line)).filter(found => found !== null);
        return { id, tests: listed.map(found => ({ file: found[1], name: found[2].trim() })), pending: lines.some(line => line.startsWith('- 未: ')) };
    });
}

test('the rules are short enough to be read before any change of a chart: what, why, a test, and where the details are (#1255)', () => {
    const characters = readFileSync(path.join(repoRoot, MAIN), 'utf8').length;
    assert.ok(characters <= MOST_CHARACTERS, `Rule: ${MAIN} says what each rule holds and why, and only gets shorter: it has ${characters} characters, ${MOST_CHARACTERS} at most. `
        + 'Fix: write what one screen does, and its tests, in the rule\'s own file under docs/display-rules/. MOST_CHARACTERS in src/test/displayRules.test.ts goes up only for a new rule.');
    const found = displayRules();
    for (const { id, short, details } of found) {
        const name = detailsFile(id);
        assert.ok(short.includes(`(${name.replace('docs/', '')})`), `Rule: a rule links to its details. Fix: ${MAIN}, ${id}: add the link to ${name}`);
        assert.match(short, /^- テスト: `[^`]+` › .+$/m, `Rule: a rule names one test beside what it holds. Fix: ${MAIN}, ${id}: add a line "- テスト: \`<file>\` › <the test's name>"`);
        assert.ok(short.includes('- 理由: '), `Rule: a rule says why. Fix: ${MAIN}, ${id}: add 理由`);
        assert.equal(details.split('\n')[0], `# ${short.split('\n')[0].slice(3)}`, `Rule: a rule has one name. Fix: the heading of ${name}`);
    }
    assert.deepEqual(readdirSync(path.join(repoRoot, 'docs', 'display-rules')).sort(), found.map(({ id }) => path.basename(detailsFile(id))), `Rule: every file under docs/display-rules/ is a rule's. Fix: ${MAIN}`);
});

test('every display rule is numbered in order and names at least one test', () => {
    const found = rules();
    assert.ok(found.length > 0);
    found.forEach((rule, index) => {
        assert.equal(rule.id, `R${index + 1}`);
        assert.ok(rule.tests.length > 0, `${rule.id} names no test`);
    });
});

test('every test a display rule names exists under that name', () => {
    for (const rule of rules()) {
        for (const { file, name } of rule.tests) {
            const source = path.join(repoRoot, file);
            assert.ok(existsSync(source), `${rule.id}: ${file} does not exist`);
            // A pytest name is a def; a node:test or Playwright name is a whole quoted title (quotes may be escaped).
            assert.ok(namedTest(file, readFileSync(source, 'utf8'), name), `${rule.id}: "${name}" is not a test in ${file}`);
        }
    }
});

/** A rule's test checks it (namedTest.ts testProblem): it runs, and its body asserts something. */
test('every test a display rule names runs and asserts something', () => {
    for (const rule of rules()) {
        for (const { file, name } of rule.tests) {
            const text = readFileSync(path.join(repoRoot, file), 'utf8');
            if (!namedTest(file, text, name)) continue;
            const problem = testProblem(file, text, name);
            assert.equal(problem, null, `${rule.id}: ${problem}`);
        }
    }
});

test('a named test\'s body ends where its own call or def does, at any indent, so a later test\'s assertion is not its', () => {
    const ts = ["describe('group', () => {", "    test('empty', () => {", '        const x = 1;', '    });', "    test('checks', () => {", '        assert.equal(1, 1);', '    });', '});'].join('\n');
    assert.doesNotMatch(namedTest('a.test.ts', ts, 'empty')!.body, /assert/);
    assert.match(namedTest('a.test.ts', ts, 'checks')!.body, /assert\.equal/);
    const py = ['class TestGroup:', '    async def test_empty(', '        self,', '    ) -> None:', '        x = 1', '', '    def test_checks(self) -> None:', '        assert 1 == 1', ''].join('\n');
    // A method of a test class is named as pytest collects it, class first (check_test_proofs.py tests_of).
    assert.doesNotMatch(namedTest('test_a.py', py, 'TestGroup::test_empty')!.body, /assert/);
    assert.match(namedTest('test_a.py', py, 'TestGroup::test_checks')!.body, /assert 1 == 1/);
    assert.equal(namedTest('test_a.py', py, 'test_checks'), null);
});

/** Every rule's screens and Frame kinds are reached by its tests: a rule is never left marked 未 (not yet checked). */
test('no display rule is marked 未: each is checked on every screen and Frame kind it names', () => {
    assert.deepEqual(rules().filter(rule => rule.pending).map(rule => rule.id), [], 'docs/display-rules/ marks these rules 未');
});
