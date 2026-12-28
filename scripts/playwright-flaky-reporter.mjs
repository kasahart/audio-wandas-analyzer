// The second-try gate for `npm run test:ui`: in CI playwright.config.ts runs a failed test once more, and a test that
// passes only then leaves the run green. This reporter names each such test, with why its first try failed, in the
// job's summary (GITHUB_STEP_SUMMARY) and the log, and in CI fails the run for one scripts/test-flaky-list.json does
// not list. Why: 46 of 188 runs of 2026-12-27 and 28 hid such a test, among them one fault of the app.
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testId } from './playwright-skip-reporter.mjs';

export const FLAKY_LIST = join(dirname(fileURLToPath(import.meta.url)), 'test-flaky-list.json');

/** The first line of why the first try failed, without the terminal's colours. */
function firstFailure(test) {
    const message = test.results.find(result => result.status !== 'passed')?.error?.message ?? 'no message';
    // eslint-disable-next-line no-control-regex
    return message.replace(/\u001b\[[0-9;]*m/gu, '').split('\n')[0].trim();
}

/** Text for one Markdown table cell. */
const cell = text => text.replace(/[\\|]/gu, '\\$&').replace(/</gu, '&lt;');

export default class PlaywrightFlakyReporter {
    constructor(options = {}) {
        this.list = options.list ?? FLAKY_LIST;
    }

    onBegin(_config, suite) {
        this.suite = suite;
    }

    onEnd() {
        const listed = new Map(JSON.parse(readFileSync(this.list, 'utf8')).flaky.map(entry => [entry.test, entry.issue]));
        const flaky = (this.suite?.allTests() ?? []).filter(test => test.outcome() === 'flaky')
            .map(test => ({ test: testId(test), reason: firstFailure(test) }));
        if (!flaky.length) {
            return undefined;
        }
        for (const { test, reason } of flaky) {
            console.log(`second try: ${test} (${reason})`);
        }
        const summary = process.env.GITHUB_STEP_SUMMARY;
        if (summary) {
            appendFileSync(summary, ['### Passed only on the second try', '', '| Test | First try | Known |', '|---|---|---|',
                ...flaky.map(({ test, reason }) => `| ${cell(test)} | ${cell(reason)} | ${listed.get(test) ?? '**new**'} |`), '', ''].join('\n'));
        }
        const unlisted = flaky.filter(({ test }) => !listed.has(test));
        if (process.env.CI !== 'true' || !unlisted.length) {
            return undefined;
        }
        for (const { test } of unlisted) {
            console.error(`second try: ${test} passed only on the second try. Rule: a test that does so is not a pass (AGENTS.md section 3). `
                + 'Fix: find why its first try failed (in the summary and the playwright-report) and fix the test or the app; if this change cannot be the cause, open an issue with that reason and re-run the failed job.');
        }
        return { status: 'failed' };
    }

    printsToStdio() {
        return false;
    }
}
