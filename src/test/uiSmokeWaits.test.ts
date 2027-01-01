/**
 * The ui-smoke tests wait for what the page does, never for a fixed time (canvasAudit.ts settled(), expect.poll,
 * Playwright's own retrying expects): a fixed wait passes on a fast machine and fails on a loaded one, which reads the
 * page before it has answered. A fixed wait is kept only where the time itself is what is tested (a key held longer
 * than a tap, a pause that ends a swipe, playback counted over a span); each is listed in TIMED with why. The list
 * only shrinks: an entry that no longer matches a wait fails too.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = path.resolve(__dirname, '..', '..');
const UI_SMOKE = 'src/test/uiSmoke';

/** Fixed waits that test a time, by file and the line's text (trimmed). */
const TIMED: ReadonlyArray<{ file: string; line: string; why: string }> = [
    { file: 'arrangeTravel.spec.ts', line: 'await page.waitForTimeout(400);', why: 'the switch\'s plate held still half-way over a span: the sheets stand' },
    { file: 'arrangeTravel.spec.ts', line: 'await page.waitForTimeout(600);', why: 'past the time a stop pressed before takes to open (LEAVE_MS): it does not' },
    { file: 'comparePress.spec.ts', line: 'await page.waitForTimeout(300);', why: 'past the time the keys rest before they compare (KEY_SETTLE_MS): a row taken off is not compared again' },
    { file: 'compareConditions.spec.ts', line: 'await page.waitForTimeout(800);', why: 'past the time a press takes to fold the list (FOLD_MS): it stays while it asks for the base, and after ＋' },
    { file: 'compareConditions.spec.ts', line: 'await page.waitForTimeout(350);', why: 'the time between the two clicks of a slow double click' },
    { file: 'compareConditions.spec.ts', line: 'await page.waitForTimeout(200);', why: 'its second click held past the time the first would have folded the list (FOLD_MS)' },
    { file: 'laneCulling.spec.ts', line: 'await page.waitForTimeout(5600);', why: 'past the answer store\'s 5 s pause, after which a passing failure would be asked again' },
    { file: 'liveSpectrumExtensionHost.spec.ts', line: 'if (holdRate) await page.waitForTimeout(3000);', why: 'AWA_PERF=1: the response rate is measured over 3 s of playback' },
    { file: 'playbackCursor.spec.ts', line: 'await page.waitForTimeout(400);', why: 'draws counted over a span of playback' },
    { file: 'realBackend.ts', line: 'await new Promise(resolve => setTimeout(resolve, 30));', why: 'the interval at which the bridge to the real backend looks for requests the page posted (settled() waits for their answers)' },
    { file: 'rowThumbs.spec.ts', line: 'await page.waitForTimeout(600);', why: 'past the table\'s rest (250 ms), after which a row\'s picture would have been asked for: none is' },
    { file: 'trackCompare.spec.ts', line: 'await page.waitForTimeout(300);', why: 'a slot key held longer than a tap' },
    { file: 'trackRowFigures.spec.ts', line: 'await new Promise(resolve => setTimeout(resolve, 60));', why: 'a scroll held on: one move every 60 ms, faster than a picture comes back' },
    { file: 'trackSwipe.spec.ts', line: 'await page.waitForTimeout(300);', why: 'a pause between swipes, which starts a new one' },
    { file: 'analysisWindow.spec.ts', line: 'host.__uiSmokeFigure = async request => { const reply = await answer(request); await new Promise(resolve => { setTimeout(resolve, 150); }); return reply; };', why: 'a figure service slower than the cursor steps is what is tested: every picture takes 150 ms more' },
];

/** Every fixed wait in the ui-smoke sources: Playwright's waitForTimeout, or a promise resolved by a timer. */
function fixedWaits(): Array<{ file: string; line: string }> {
    const found: Array<{ file: string; line: string }> = [];
    for (const file of readdirSync(path.join(repoRoot, UI_SMOKE)).sort()) {
        if (!file.endsWith('.ts')) continue;
        for (const line of readFileSync(path.join(repoRoot, UI_SMOKE, file), 'utf8').split('\n')) {
            if (/\bwaitForTimeout\(|new Promise\([^)]*\)?\s*=>\s*\{?\s*setTimeout\(\s*resolve\b/u.test(line)) found.push({ file, line: line.trim() });
        }
    }
    return found;
}

test('ui-smoke tests wait for the page, not for a fixed time, but where the time is what they test', () => {
    const waits = fixedWaits();
    const listed = (wait: { file: string; line: string }): boolean => TIMED.some(entry => entry.file === wait.file && entry.line === wait.line);
    assert.deepEqual(waits.filter(wait => !listed(wait)).map(wait => `${wait.file}: ${wait.line}`), [],
        'wait for what the page does instead (settled(page) from canvasAudit.ts, expect.poll, a retrying expect), or list a wait that tests a time in TIMED with why');
    assert.deepEqual(TIMED.filter(entry => !waits.some(wait => wait.file === entry.file && wait.line === entry.line)).map(entry => `${entry.file}: ${entry.line}`), [],
        'no longer a fixed wait: take it off TIMED');
});
