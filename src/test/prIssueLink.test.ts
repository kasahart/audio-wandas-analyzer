import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

// The check that a pull request belongs to an issue (scripts/check-pr-issue.mjs, AGENTS.md §7, 10).

const repoRoot = path.resolve(__dirname, '..', '..');
const script = pathToFileURL(path.join(repoRoot, 'scripts', 'check-pr-issue.mjs')).href;
const FIX = 'Rule: every pull request belongs to an issue of this repository (see AGENTS.md §7, 10). Fix: scripts/check-pr-issue.mjs';

/** What the check says of each pull request, where 12 and 14 are issues and 13 is a pull request. */
function problems(pulls: { login: string; body: string | null; branch?: string }[]): (string | null)[] {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `import { problemOf } from ${JSON.stringify(script)};
        const pulls = ${JSON.stringify(pulls)};
        console.log(JSON.stringify(await Promise.all(pulls.map(({ login, body, branch }) => problemOf({ user: { login }, head: { ref: branch }, body }, async number => number === 12 || number === 14)))));`], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout) as (string | null)[];
}
const by = (body: string | null) => ({ login: 'someone', body });

test('a pull request that closes an issue, or is a part of one, passes', () => {
    const bodies = ['Closes #12', 'fixes: #12', 'Resolved #12.', 'Part of #12', 'Part 6b of #12.', 'Closes #13, closes #14',
        'Closes kasahart/audio-wandas-analyzer#12', 'Fixes https://github.com/kasahart/audio-wandas-analyzer/issues/12'];
    assert.deepEqual(problems(bodies.map(by)), bodies.map(() => null), FIX);
});

test('a pull request that names no issue fails: none, a bare number, the template\'s comment, a pull request, an empty description, or an issue of another repository', () => {
    const none = 'its description names no issue';
    assert.deepEqual(
        problems(['A change.', 'Like #12', '<!-- Closes #12 -->', 'Closes #', 'Closes #13', null, 'Closes kasahart/wandas#12'].map(by)),
        [none, none, none, none, '#13 is no issue of this repository', none, none], FIX,
    );
});

test('the bots that update dependencies need no issue', () => {
    assert.deepEqual(problems([{ login: 'dependabot[bot]', body: 'Bumps x.' }, { login: 'github-actions[bot]', branch: 'automation/python-pins', body: 'Moves the pins.' }]), [null, null], FIX);
    assert.deepEqual(problems([{ login: 'github-actions[bot]', branch: 'other', body: 'A change.' }]), ['its description names no issue'], FIX);
});

test('CI runs the check in a job that main requires', () => {
    const verify = /\n {2}verify:\n[\s\S]*?(?=\n {2}[\w-]+:\n)/.exec(readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8'))?.[0] ?? '';
    assert.match(verify, /if: github\.event_name == 'pull_request' && runner\.os == 'Linux'\n[\s\S]{0,200}run: node scripts\/check-pr-issue\.mjs/, `${FIX}: keep its step in the verify job of .github/workflows/ci.yml`);
});
