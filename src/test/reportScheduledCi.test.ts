import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

// The issue that says that the weekly CI run failed (scripts/report-scheduled-ci.mjs and its workflow).

const repoRoot = path.resolve(__dirname, '..', '..');
const script = pathToFileURL(path.join(repoRoot, 'scripts', 'report-scheduled-ci.mjs')).href;
const TITLE = 'The weekly CI run failed';

interface Report { number?: number; title?: string; body?: string; comment?: string; close?: boolean }
function runReport(conclusion: string | null, openIssues: object[], other = {}, newest = { id: 9 }) {
    const run = { id: 9, event: 'schedule', status: 'completed', conclusion, created_at: '2026-12-28T11:39:23Z', html_url: 'https://example.test/run', head_sha: 'abc', ...other };
    const jobs = [['verify (ubuntu-latest)', 'success'], ['verify (macos-latest)', 'cancelled'], ['deploy', 'skipped'], ['e2e', 'failure']]
        .map(([name, ended]) => ({ name, conclusion: conclusion === 'success' ? 'success' : ended, html_url: `https://example.test/${name}` }));
    return spawnSync(process.execPath, ['--input-type=module', '-e', `import { reportOf } from ${JSON.stringify(script)};
        console.log(JSON.stringify(reportOf(...${JSON.stringify([run, jobs, openIssues, newest])})));`], { encoding: 'utf8' });
}
function reportOf(conclusion: string, openIssues: object[], newest?: { id: number }): Report | null {
    const done = runReport(conclusion, openIssues, {}, newest);
    assert.equal(done.status, 0, done.stderr);
    return JSON.parse(done.stdout) as Report | null;
}
const ours = { number: 7, title: TITLE, user: { login: 'github-actions[bot]' } };

test('a failed weekly run opens an issue that names the jobs that did not pass and links the run', () => {
    const report = reportOf('failure', [{ ...ours, number: 5, user: { login: 'someone' } }, { ...ours, number: 6, title: 'Another' }]);
    assert.equal(report?.title, TITLE);
    assert.match(report?.body ?? '', /\[The run of 2026-12-28\]\(https:\/\/example\.test\/run\) ended as \*\*failure\*\*, at commit abc/u);
    assert.match(report?.body ?? '', /verify \(macos-latest\)\]\(.*\): cancelled\n- \[e2e\]\(.*\): failure/u);
    assert.doesNotMatch(report?.body ?? '', /ubuntu|deploy/u);
});

test('the next failure is said in the same issue, and the next pass closes it; a pass with none open says nothing', () => {
    const again = reportOf('failure', [ours]);
    assert.deepEqual([again?.number, again?.close, again?.title], [7, false, undefined]);
    assert.match(again?.comment ?? '', /e2e/u);
    assert.deepEqual(reportOf('success', [ours]), { number: 7, comment: '[The run of 2026-12-28](https://example.test/run) passed.', close: true });
    assert.equal(reportOf('success', []), null);
});

test('an older weekly run that is run again neither closes the issue of the newest one nor opens one', () => {
    assert.equal(reportOf('success', [ours], { id: 10 }), null);
    assert.equal(reportOf('failure', [], { id: 10 }), null);
});

test('a run named by hand that still runs, or is not a weekly one, is refused and neither opens nor closes an issue', () => {
    const running = runReport(null, [], { status: 'in_progress' });
    assert.deepEqual([running.status, running.stdout], [1, '']);
    assert.match(running.stderr, /Run 9 is not a weekly run that has ended \(event schedule, status in_progress\)/u);
    const pullRequest = runReport('success', [ours], { event: 'pull_request' });
    assert.deepEqual([pullRequest.status, pullRequest.stdout], [1, '']);
});

test('the workflow reports the scheduled runs of CI only, and ci.yml asks for no more than reading', () => {
    const read = (name: string): string => readFileSync(path.join(repoRoot, '.github', 'workflows', name), 'utf8');
    const workflow = read('report-scheduled-ci.yml');
    assert.match(workflow, /workflow_run:\n {4}workflows: \[CI\]/u);
    assert.match(workflow, /if: github\.event_name == 'workflow_dispatch' \|\| github\.event\.workflow_run\.event == 'schedule'\n/u);
    assert.doesNotMatch(read('ci.yml'), /: write\b/u, 'Rule: release.yml calls ci.yml with read access only, and GitHub refuses the whole release when a job of it asks for more. Fix: put the job that writes in a workflow of its own.');
});
