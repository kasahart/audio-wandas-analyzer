import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

// The check that a release tag is at the tip of its release branch (scripts/check-release-tag.mjs, docs/developer-guide.md §10).

const repoRoot = path.resolve(__dirname, '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-release-tag.mjs');
const FIX = 'Rule: a version is tagged at the tip of release/vX.Y.Z (see docs/developer-guide.md §10). Fix: scripts/check-release-tag.mjs';

/** A repository whose main has gone on after release/v1.2.3 was made, and whose release branch has a fix main has not. */
function withRepository(use: (check: (tag: string, commit: string) => { status: number | null; said: string }) => void): void {
    const root = mkdtempSync(path.join(tmpdir(), 'awa-release-tag-'));
    const origin = path.join(root, 'origin');
    const work = path.join(root, 'work');
    const git = (...args: string[]) => execFileSync('git', ['-C', work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
    const commit = (version: string, message: string) => {
        writeFileSync(path.join(work, 'package.json'), JSON.stringify({ version }));
        git('add', '.');
        git('commit', '--allow-empty', '-m', message);
    };
    try {
        execFileSync('git', ['init', '--bare', origin], { stdio: 'pipe' });
        execFileSync('git', ['init', '-b', 'main', work], { stdio: 'pipe' });
        git('remote', 'add', 'origin', origin);
        commit('1.2.3', 'Release v1.2.3');
        git('checkout', '-b', 'release/v1.2.3');
        commit('1.2.3', 'A fix for the version');
        git('checkout', 'main');
        commit('1.2.3', 'Work for the version after');
        git('push', 'origin', 'main', 'release/v1.2.3');
        git('checkout', '-b', 'no-release-branch');
        commit('1.2.4', 'Release v1.2.4');
        use((tag, at) => {
            git('checkout', '--detach', at);
            const run = spawnSync(process.execPath, [script, tag], { cwd: work, encoding: 'utf8' });
            return { status: run.status, said: run.stderr };
        });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

test('a tag at the tip of its release branch passes, though that commit is not on main', () => {
    withRepository(check => assert.deepEqual(check('v1.2.3', 'release/v1.2.3'), { status: 0, said: '' }, FIX));
});

test('a tag on main, on an older commit of the branch, of another version or without a branch stops the release', () => {
    withRepository(check => {
        for (const [tag, at, why] of [
            ['v1.2.3', 'main', 'the tip of release/v1.2.3 is'],
            ['v1.2.3', 'release/v1.2.3~1', 'the tip of release/v1.2.3 is'],
            ['v1.2.4', 'release/v1.2.3', 'package.json there says 1.2.3'],
            ['v1.2.4', 'no-release-branch', 'the branch release/v1.2.4 does not exist'],
        ]) {
            const { status, said } = check(tag, at);
            assert.equal(status, 1, FIX);
            assert.ok(said.includes(why), said);
        }
    });
});

test('release.yml checks the tag before every other job', () => {
    const workflow = readFileSync(path.join(repoRoot, '.github', 'workflows', 'release.yml'), 'utf8');
    const jobs = workflow.slice(workflow.indexOf('\njobs:')).split(/\n(?= {2}[\w-]+:\n)/).slice(1);
    assert.match(jobs[0], /^ {2}tag:[\s\S]*check-release-tag\.mjs "\$GITHUB_REF_NAME"/, FIX);
    for (const job of jobs.slice(1)) assert.match(job, /\n {4}needs: /, `${FIX}; every job of release.yml after "tag" needs it, or a job that does`);
});
