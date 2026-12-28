import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// The second-try gate of `npm run test:ui` (scripts/playwright-flaky-reporter.mjs): in CI a test that passes only when
// run again is named in the job's summary and fails the run, unless scripts/test-flaky-list.json lists it.

const repoRoot = path.resolve(__dirname, '..', '..');
/** The list's entries; lower it when an entry goes, never raise it. */
const FLAKY_LIST_CEILING = 14;

test('in CI a test that passes only on the second try is in the summary and fails test:ui unless listed', () => {
    // Inside the repository, so the probe spec resolves @playwright/test.
    const dir = mkdtempSync(path.join(repoRoot, '.flaky-gate-'));
    try {
        writeFileSync(path.join(dir, 'a.spec.js'), `const { expect, test } = require('@playwright/test');
test('passes at once', () => {});
test.describe('a group', () => { test('fails | first', ({}, info) => { expect(info.retry, 'the <first> try').toBe(1); }); });
`);
        const name = `${path.basename(dir)}/a.spec.js > a group > fails | first`;
        const summary = path.join(dir, 'summary.md');
        const run = (ci: boolean, flaky: object[]) => {
            rmSync(summary, { force: true });
            writeFileSync(path.join(dir, 'list.json'), JSON.stringify({ flaky }));
            const reporter = [path.join(repoRoot, 'scripts', 'playwright-flaky-reporter.mjs'), { list: path.join(dir, 'list.json') }];
            writeFileSync(path.join(dir, 'pw.config.mjs'), `export default { testDir: '.', outputDir: './out', workers: 1, retries: 1, reporter: [${JSON.stringify(reporter)}] };\n`);
            const env: NodeJS.ProcessEnv = { ...process.env, GITHUB_STEP_SUMMARY: summary };
            delete env['CI'];
            delete env['NODE_TEST_CONTEXT'];
            if (ci) env['CI'] = 'true';
            const done = spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'playwright.mjs'), 'test', '-c', path.join(dir, 'pw.config.mjs')], { cwd: repoRoot, encoding: 'utf8', env });
            return { ...done, said: `${done.stdout}${done.stderr}`, summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '' };
        };

        const unlisted = run(true, []);
        assert.equal(unlisted.status, 1, unlisted.said);
        assert.ok(unlisted.stderr.includes(`second try: ${name} passed only on the second try. Rule: `), unlisted.said);
        const row = `| ${name.replace('|', '\\|')} | Error: the &lt;first> try | `;
        assert.ok(unlisted.summary.includes(`${row}**new** |`), unlisted.summary);
        assert.ok(!unlisted.summary.includes('passes at once'), unlisted.summary);

        const listed = run(true, [{ test: name, issue: '#1' }]);
        assert.equal(listed.status, 0, listed.said);
        assert.ok(listed.summary.includes(`${row}#1 |`), 'a listed one is still shown');
        assert.equal(run(false, []).status, 0, 'outside CI it is only reported');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the list of second tries only shrinks, names tests that exist, and test:ui uses it', () => {
    const { flaky } = JSON.parse(readFileSync(path.join(repoRoot, 'scripts', 'test-flaky-list.json'), 'utf8')) as { flaky: Array<{ test: string; issue: string }> };
    assert.equal(flaky.length, FLAKY_LIST_CEILING, 'Rule: the list only shrinks (AGENTS.md section 3). Fix: take out what is fixed and lower FLAKY_LIST_CEILING here with it; a new one is fixed, not added to scripts/test-flaky-list.json.');
    for (const entry of flaky) {
        assert.match(entry.issue, /^#\d+$/u, `${entry.test}: an entry names the issue that ends it`);
        const [file, title] = entry.test.split(/ > (.*)/su);
        const source = readFileSync(path.join(repoRoot, file), 'utf8').replaceAll("\\'", "'");
        assert.ok(source.includes(title), `Rule: an entry names a test as it is now. Fix: correct "${title}" in scripts/test-flaky-list.json, or take it out if the test is gone from ${file}.`);
    }
    assert.match(readFileSync(path.join(repoRoot, 'playwright.config.ts'), 'utf8'), /\['\.\/scripts\/playwright-flaky-reporter\.mjs'\]/u);
});
