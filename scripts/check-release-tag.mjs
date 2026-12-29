#!/usr/bin/env node
// Stops a release whose tag is on the wrong commit, before anything is built or published (docs/developer-guide.md §10).
// release.yml runs it first, in a checkout of the tag: node scripts/check-release-tag.mjs vX.Y.Z
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const tag = process.argv[2];
const branch = `release/${tag}`;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const commit = git('rev-parse', 'HEAD');
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const tip = git('ls-remote', 'origin', `refs/heads/${branch}`).split('\t')[0];

const problem = tag !== `v${version}` ? `package.json there says ${version}`
    : !tip ? `the branch ${branch} does not exist`
    : tip !== commit ? `the tip of ${branch} is ${tip}`
    : null;
if (problem) {
    console.error(`Tag ${tag} is on commit ${commit}, but ${problem}. Nothing was published.`);
    console.error('Rule: a version is tagged at the tip of its release branch, release/vX.Y.Z, whose package.json has that version (docs/developer-guide.md §10).');
    console.error(`Fix: delete the tag (and its GitHub Release, if there is one), put ${branch} right, then tag its tip.`);
    process.exitCode = 1;
}
