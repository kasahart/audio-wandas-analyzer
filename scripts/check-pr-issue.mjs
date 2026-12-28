#!/usr/bin/env node
// Fails a pull request whose description names no issue of this repository (AGENTS.md §7, 10). CI runs it first in
// verify on Linux. The description is read from GitHub as it is now, not from the event that started the run: after it
// was corrected, re-running the failed job is enough.
import { pathToFileURL } from 'node:url';

/** Whether a bot made the pull request, which says itself what it changes and why: Dependabot, or the weekly python-pins.yml. */
const ofABot = pull => pull.user.login === 'dependabot[bot]'
    || (pull.user.login === 'github-actions[bot]' && pull.head.ref === 'automation/python-pins');

/** GitHub's longer ways to write "#12" for an issue of this repository. */
const LONG_REFERENCE = /(?:https:\/\/github\.com\/)?kasahart\/audio-wandas-analyzer(?:\/issues\/|#)(?=\d)/gi;

/** The numbers a description names as its issues: "Closes #12" (any of GitHub's closing words) or "Part of #12". */
export function namedIssues(description) {
    const written = (description ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(LONG_REFERENCE, '#');
    const named = written.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part(?:\s+\w+)?\s+of):?\s+#(\d+)\b/gi);
    return [...new Set([...named].map(match => Number(match[1])))];
}

/** Why the pull request may not be merged as it is, or null. `isIssue` answers whether a number is an issue here. */
export async function problemOf(pull, isIssue) {
    if (ofABot(pull)) return null;
    const named = namedIssues(pull.body);
    if (!named.length) return 'its description names no issue';
    for (const number of named) if (await isIssue(number)) return null;
    return `${named.map(number => `#${number}`).join(', ')} is no issue of this repository`;
}

async function main() {
    const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN, PR_NUMBER } = process.env;
    const ask = async path => {
        const answer = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, { headers: { authorization: `Bearer ${GITHUB_TOKEN}` } });
        if (answer.status === 404) return null;
        if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${path}: ${await answer.text()}`);
        return answer.json();
    };
    const pull = await ask(`pulls/${PR_NUMBER}`);
    if (!pull) throw new Error(`Pull request #${PR_NUMBER} was not found in ${GITHUB_REPOSITORY}`);
    const problem = await problemOf(pull, async number => {
        const issue = await ask(`issues/${number}`);
        return issue !== null && !issue.pull_request;
    });
    if (!problem) return;
    console.error(`Pull request #${PR_NUMBER}: ${problem}.`);
    console.error('Rule: every pull request belongs to an issue of this repository, which says why the change is made (AGENTS.md §7, 10).');
    console.error('Fix: open the issue if there is none, write "Closes #<number>" (or "Part of #<number>" when more is to come) in the description, then re-run the failed job.');
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
