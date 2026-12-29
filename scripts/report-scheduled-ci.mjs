#!/usr/bin/env node
// Says in an issue that the weekly CI run failed, since nobody waits for it as for a pull request's: opens one, or
// comments on the one still open, and closes it when a later weekly run passes. Run by
// .github/workflows/report-scheduled-ci.yml with RUN_ID, the CI run that ended.
import { pathToFileURL } from 'node:url';

/** The issue is found again by this title and by who opened it (GITHUB_TOKEN acts as this account). */
export const TITLE = 'The weekly CI run failed';
const OPENED_BY = 'github-actions[bot]';

/** What to do about a run that ended: its conclusion, link and jobs, the open issues, and the newest weekly run. Null: nothing. */
export function reportOf(run, jobs, openIssues, newest) {
    // A run named by hand can be any: one still running has no conclusion, and a pull request's says nothing of the weekly one.
    if (run.event !== 'schedule' || run.status !== 'completed') {
        throw new Error(`Run ${run.id} is not a weekly run that has ended (event ${run.event}, status ${run.status}).`);
    }
    // An older run that is run again says nothing of how the newest one ended.
    if (run.id !== newest.id) return null;
    const open = openIssues.find(issue => issue.title === TITLE && issue.user.login === OPENED_BY && !issue.pull_request);
    const link = `[The run of ${run.created_at.slice(0, 10)}](${run.html_url})`;
    if (run.conclusion === 'success') return open ? { number: open.number, comment: `${link} passed.`, close: true } : null;
    const failed = jobs.filter(job => !['success', 'skipped'].includes(job.conclusion));
    const text = [`${link} ended as **${run.conclusion}**, at commit ${run.head_sha}.`, '',
        ...failed.map(job => `- [${job.name}](${job.html_url}): ${job.conclusion}`), '',
        'A macOS job cancelled because no runner was free only needs a re-run. This issue is closed when a later weekly run passes.'].join('\n');
    return open ? { number: open.number, comment: text, close: false } : { title: TITLE, body: text };
}

async function main() {
    const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN, RUN_ID } = process.env;
    const ask = async (method, path, body) => {
        const answer = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
            method, headers: { authorization: `Bearer ${GITHUB_TOKEN}` }, body: body && JSON.stringify(body),
        });
        if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${method} ${path}: ${await answer.text()}`);
        return answer.json();
    };
    const run = await ask('GET', `actions/runs/${RUN_ID}`);
    const { jobs } = await ask('GET', `actions/runs/${RUN_ID}/jobs?per_page=100`);
    const issues = await ask('GET', `issues?state=open&per_page=100&creator=${encodeURIComponent(OPENED_BY)}`);
    const { workflow_runs: [newest] } = await ask('GET', `actions/workflows/ci.yml/runs?event=schedule&per_page=1`);
    const report = reportOf(run, jobs, issues, newest);
    if (!report) return console.log(`Nothing to say of run ${RUN_ID}: it passed and no issue is open, or it is not the newest weekly run (${newest.id}).`);
    if (report.title) {
        const issue = await ask('POST', 'issues', { title: report.title, body: report.body });
        return console.log(`Opened ${issue.html_url}`);
    }
    await ask('POST', `issues/${report.number}/comments`, { body: report.comment });
    if (report.close) await ask('PATCH', `issues/${report.number}`, { state: 'closed' });
    console.log(`${report.close ? 'Closed' : 'Commented on'} issue #${report.number}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
