import { defineConfig } from '@playwright/test';

// Only digits become a number. Playwright refuses any other text but a percentage; a NaN it would take, and run no test.
const workersAsked = process.env['AWA_UI_WORKERS']?.trim();

export default defineConfig({
    testDir: './src/test/uiSmoke',
    fullyParallel: false,
    // One worker per CPU core (Playwright's default is half): the smoke is CPU-bound, and on a 4-core machine 4 workers
    // take ~5 min where 2 took ~6.5. AWA_PERF=1 keeps the default, whose load its wall-clock budgets assume.
    // AWA_UI_WORKERS (a count or a percentage) overrides both; so does --workers.
    workers: workersAsked ? (/^\d+$/.test(workersAsked) ? Number(workersAsked) : workersAsked) : (process.env['AWA_PERF'] === '1' ? undefined : '100%'),
    retries: process.env['CI'] ? 1 : 0,
    reporter: [
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
        // In CI a test that does not run fails the run unless scripts/test-skip-allowlist.json lists it.
        ['./scripts/playwright-skip-reporter.mjs'],
        // Nor does one that passes only on the second try pass unseen: scripts/test-flaky-list.json lists the known ones.
        ['./scripts/playwright-flaky-reporter.mjs'],
    ],
    use: {
        browserName: 'chromium',
        headless: true,
        viewport: { width: 1400, height: 900 },
        // The browser's locale, never the machine's (headless Chromium takes LANG): navigator.language and the
        // runtime's Intl (number grouping, the natural sort of names) then read alike on a Japanese desktop and in CI.
        locale: 'en-US',
        // AWA_UI_DPR=2 runs the smoke as on a screen of two device pixels a point (a Retina display): the audit of
        // canvases drawn at another size than shown (canvasAudit.ts) then finds a canvas that ignores the ratio.
        ...(process.env['AWA_UI_DPR'] ? { deviceScaleFactor: Number(process.env['AWA_UI_DPR']) } : {}),
        launchOptions: { executablePath: process.env['AWA_CHROMIUM_EXECUTABLE'] || undefined },
    },
});
