import { expect, test } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { buildUiSmokeSelectionHtml } from './buildHtml';
import { openServedStaticPage, openStaticPage } from './staticPage';

// Chromium's stand-in microphone (a beep) and its permission granted without a prompt: the page records for real,
// through getUserMedia and the AudioWorklet, as it does with a person's microphone.
test.use({
    launchOptions: {
        executablePath: process.env['AWA_CHROMIUM_EXECUTABLE'] || undefined,
        args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
});

const en = getStrings('en');
const FIX = 'Fix: see src/webview/runtime/recording/recordingSession.ts (the bar and the rules of a take), browserCapture.ts (the microphone) and staticHost.ts (addRecording)';

let close: (() => Promise<void>) | undefined;
test.afterEach(async () => { await close?.(); close = undefined; });

test('static page: ● Record records the microphone, and Stop adds the take as a track and downloads it as float WAV', async ({ page }) => {
    close = await openServedStaticPage(page);
    await expect(page.locator('[data-action="record-audio"]'), `the browser version downloads the take; its hint says so. ${FIX}`).toHaveAttribute('data-hint', en.hintRecord);
    await page.locator('[data-action="record-audio"]').click();
    const bar = page.locator('[data-recording-bar]');
    await expect(bar, `the recording bar did not open. ${FIX}`).toBeVisible();
    await expect(bar.locator('[data-recording-format]'), `the bar must say the sound is taken unprocessed (echo/noise removal and automatic gain off). ${FIX}`)
        .toContainText('not processed by the app');
    // The clock runs on the samples received, so a second on it is a second of audio taken.
    await expect.poll(async () => bar.locator('[data-recording-time]').textContent(), { timeout: 10000, message: `the clock did not reach 0:01: no samples arrive from the worklet (browser/recorder.worklet.js). ${FIX}` })
        .toContain('0:01');
    await expect(bar.locator('[data-recording-peak]'), 'the meter shows the peak of the stand-in beep').toContainText('dBFS');
    const format = await bar.locator('[data-recording-format]').textContent() ?? '';
    const rate = Number(/(\d+) Hz/.exec(format)?.[1]);
    const downloaded = page.waitForEvent('download');
    await bar.locator('[data-action="recording-stop"]').click();
    const download = await downloaded;
    expect(download.suggestedFilename(), 'the take is named by the time it started').toMatch(/^rec-\d{4}-\d{2}-\d{2}-\d{6}\.wav$/);
    const bytes = await (await download.createReadStream()).toArray().then(chunks => Buffer.concat(chunks));
    expect(bytes.toString('ascii', 0, 4) + bytes.toString('ascii', 8, 12), 'a RIFF/WAVE file').toBe('RIFFWAVE');
    expect(bytes.readUInt16LE(20), 'IEEE float samples (format 3), as the browser gives them').toBe(3);
    const channels = bytes.readUInt16LE(22);
    expect([1, 2]).toContain(channels);
    expect(bytes.readUInt32LE(24), 'the file has the rate the bar showed').toBe(rate);
    const seconds = bytes.readUInt32LE(40) / (rate * channels * 4);
    expect(seconds, 'at least the second the clock showed').toBeGreaterThanOrEqual(1);
    await expect(bar).toBeHidden();
    await expect(page.locator('.track-row'), `the take must load as a track like an added file. ${FIX}`).toHaveCount(1);
    await expect(page.locator('.track-row').first()).toContainText('rec-');
    await expect(page.locator('span[role="status"]')).toContainText(download.suggestedFilename());
});

test('static page: ● Record pressed while Python is still starting records at once (#884)', async ({ page }) => {
    // The stand-in Worker answers nothing, as Pyodide does until it is up (about 9 s warm, longer on a first visit).
    close = await openServedStaticPage(page, 'window.__pythonStarting = true;');
    await page.locator('[data-action="record-audio"]').click();
    const bar = page.locator('[data-recording-bar]');
    await expect.poll(async () => bar.locator('[data-recording-time]').textContent(), { timeout: 10000,
        message: 'the clock did not run while Python starts: a take must need nothing from the Worker to begin. '
            + 'Rule: the page knows its session limits from its bundle (src/shared/protocol/generated/browserLimits.ts). Fix: staticHost.ts, the microphone\'s `budget`' })
        .toContain('0:01');
    await expect(bar.locator('[data-recording-peak]')).toContainText('dBFS');
    await bar.locator('[data-action="recording-cancel"]').click();
    await expect(bar).toBeHidden();
});

test('static page: while recording, the strip under the bar shows the take\'s newest seconds, made by the Worker from what the page sent', async ({ page }) => {
    close = await openServedStaticPage(page);
    const WEB_FIX = 'Fix: see src/webview/runtime/web/browserCapture.ts (live: the newest seconds sent), staticHost.ts (the Worker asked) and browser_service.keep_live_json';
    await page.locator('[data-action="record-audio"]').click();
    const bar = page.locator('[data-recording-bar]');
    await expect.poll(async () => bar.locator('[data-recording-time]').textContent(), { timeout: 10000 }).toContain('0:01');
    await expect(page.locator('[data-recording-live]'), `the strip under the bar did not show on the Web. ${WEB_FIX}`).toBeVisible();
    type Ask = { cmd: string; owner?: string; startFrame?: number; channels?: number; rate?: number; bytes?: number; keys: string[] };
    const asks = async (): Promise<Ask[]> => page.evaluate(() => (window as unknown as { __stripAsks?: Ask[] }).__stripAsks ?? []);
    await expect.poll(async () => (await asks()).some(ask => ask.cmd === 'figure-draw' && ask.keys.includes('live-signal-0')),
        { message: `the strip asks the figure service for the take's waveform. ${WEB_FIX}` }).toBe(true);
    const sent = (await asks()).filter(ask => ask.cmd === 'live');
    const last = sent.at(-1)!;
    const channels = last.channels ?? 0;
    await expect(page.locator('[data-recording-live-row]')).toHaveCount(channels);
    expect(last.bytes, 'the page sends its samples as 32-bit floats, channel after channel').toBe(4 * channels * Math.floor((last.bytes ?? 0) / 4 / channels));
    expect((last.bytes ?? 0) / 4 / channels / (last.rate ?? 1), 'no more than the newest 12 s are sent').toBeLessThanOrEqual(12);
    expect(new Set(sent.map(ask => ask.owner)).size, 'one take, one owner').toBe(1);
    await bar.locator('[data-action="recording-cancel"]').click();
    await expect(bar).toBeHidden();
    await expect.poll(async () => (await asks()).filter(ask => ask.cmd === 'live-end').map(ask => ask.owner),
        { message: `the Worker lets the take's answers go when it ends. ${WEB_FIX}` }).toEqual([last.owner]);
});

test('static page: changing the input keeps the take so far (added and downloaded) and records on as a new take', async ({ page }) => {
    close = await openServedStaticPage(page);
    await page.locator('[data-action="record-audio"]').click();
    const bar = page.locator('[data-recording-bar]');
    await expect.poll(async () => bar.locator('[data-recording-time]').textContent(), { timeout: 10000 }).toContain('0:01');
    const downloaded = page.waitForEvent('download');
    // The stand-in device may be the only input: a change event on the select is what choosing another one sends.
    await bar.locator('[data-recording-input]').dispatchEvent('change');
    await downloaded;
    await expect(page.locator('.track-row'), `the take recorded before the input changed must be kept, not dropped. ${FIX}`).toHaveCount(1);
    await expect(bar, 'recording goes on from the input chosen').toBeVisible();
    await expect.poll(async () => bar.locator('[data-recording-format]').textContent(), { timeout: 10000 }).toContain('Hz');
    await bar.locator('[data-action="recording-cancel"]').click();
    await expect(bar).toBeHidden();
    await expect(page.locator('.track-row')).toHaveCount(1);
});

test('static page: Cancel closes the bar and keeps nothing', async ({ page }) => {
    close = await openServedStaticPage(page);
    await page.locator('[data-action="record-audio"]').click();
    const bar = page.locator('[data-recording-bar]');
    await expect.poll(async () => bar.locator('[data-recording-format]').textContent(), { timeout: 10000 }).toContain('Hz');
    await bar.locator('[data-action="recording-cancel"]').click();
    await expect(bar).toBeHidden();
    await expect(page.locator('span[role="status"]')).toHaveText(en.recordingCancelled);
    await expect(page.locator('.track-row')).toHaveCount(0);
});

test('static page: a microphone the browser refuses is said in the refusal\'s own sentence, not as a failure (#885)', async ({ page }) => {
    await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    });
    close = await openServedStaticPage(page);
    await page.locator('[data-action="record-audio"]').click();
    await expect(page.locator('span[role="status"]'),
        `the port (staticHost.js) and the session (comparisonRuntime.js) are two bundles: a refusal must be told without instanceof. ${FIX}`)
        .toHaveText(en.recordingDenied);
    await expect(page.locator('[data-recording-bar]')).toBeHidden();
});

test('static page: on a page that is not a secure context the button says why it cannot record', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('[data-action="record-audio"]').click();
    await expect(page.locator('span[role="status"]'), `the browser offers no microphone over plain http: the page must say so. ${FIX}`).toHaveText(en.recordingInsecure);
    await expect(page.locator('[data-recording-bar]')).toBeHidden();
});

test('VS Code panel: ● Record opens the same bar, and Stop asks the extension to keep the take (it records through Python)', async ({ page }) => {
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    // A stand-in extension: answers each recording step the way recordingHost.ts does, from the messages the page posts.
    await page.evaluate(() => {
        const w = window as unknown as { __uiSmokePostedMessages: Array<Record<string, unknown>>; __recordingSteps: string[] };
        w.__recordingSteps = [];
        let seen = 0;
        let frames = 0;
        window.setInterval(() => {
            const posted = w.__uiSmokePostedMessages;
            for (; seen < posted.length; seen++) {
                const message = posted[seen];
                if (message['type'] !== 'recording') continue;
                const op = String(message['op']);
                w.__recordingSteps.push(op);
                frames += 4800;
                const value = op === 'budget' ? { maxBytes: 0xFFFFFFFF }
                    : op === 'inputs' ? { inputs: [{ id: 'ALSA/Mic', label: 'Mic (ALSA)' }, { id: 'ALSA/USB', label: 'USB (ALSA)' }] }
                        : op === 'open' ? { rate: 48000, channels: 2, inputId: 'ALSA/Mic' }
                            : op === 'status' ? { frames, channels: 2, peakDbfs: -12 }
                                : op === 'live' ? { fromSeconds: 0, toSeconds: frames / 48000, windowSeconds: 10, channels: [{ signal: 'live-signal-0', image: 'live-image-0' }, { signal: 'live-signal-1' }] }
                                    : op === 'keep' ? { seconds: 1.5, path: '/preview/rec.wav' } : {};
                window.postMessage({ type: 'recording-result', requestId: message['requestId'], value }, '*');
            }
        }, 20);
    });
    const VS_FIX = 'Fix: see src/webview/runtime/recording/panelCapture.ts (the VS Code port) and pageRecording.ts beside it';
    await expect(page.locator('[data-action="record-audio"]'), `VS Code saves the take into the folder; its hint must not say it is downloaded (#886). ${VS_FIX}`)
        .toHaveAttribute('data-hint', en.hintRecordSaved);
    await page.locator('[data-action="record-audio"]').click();
    const bar = page.locator('[data-recording-bar]');
    await expect(bar, `the shared recording bar did not open in VS Code. ${VS_FIX}`).toBeVisible();
    await expect(page.locator('[data-recording-format]')).toHaveText(en.recordingRaw.replace('{rate}', '48000').replace('{channels}', '2'));
    await expect(page.locator('[data-recording-peak]')).toHaveText('-12.0 dBFS');
    await expect(page.locator('[data-recording-input] option')).toHaveCount(2);
    await expect.poll(() => page.locator('[data-recording-time]').textContent(), { message: `the clock follows the backend's frames. ${VS_FIX}` }).toMatch(/● .*0:0[1-9]/u);
    // The strip under the bar (#874): the take's newest seconds, one Tracks row a channel, drawn by the figure service.
    const LIVE_FIX = 'Fix: see src/webview/runtime/recording/recordingSession.ts (followLive) and src/webview/screens/recordingLiveFigure.ts';
    await expect(page.locator('[data-recording-live]'), `the strip under the bar did not show. ${LIVE_FIX}`).toBeVisible();
    await expect(page.locator('[data-recording-live-row]')).toHaveCount(2);
    // No time ruler is over the strip: its last row has room for its own time axis (R4), the others none.
    const heights = await page.locator('[data-recording-live-row]').evaluateAll(rows => rows.map(row => (row as HTMLElement).offsetHeight));
    expect(heights[1] - heights[0], `the strip's last row names the time itself. ${LIVE_FIX}`).toBe(30);
    // The page moves down under the bar and its strip: nothing of the page is covered while recording.
    await expect.poll(async () => page.evaluate(() => {
        const bar = document.querySelector<HTMLElement>('[data-recording-bar]')!;
        return Math.abs(parseFloat(document.body.style.paddingTop || '0') - bar.offsetHeight);
    }), { message: `the page is not moved down by the bar's height. ${LIVE_FIX}` }).toBeLessThan(1);
    const drawn = async (): Promise<Array<{ keys: string[]; x: unknown }>> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type?: string; command?: string; payload?: { spec?: { keys?: Array<{ key: string }> }; view?: { x?: unknown } } }> }).__uiSmokePostedMessages
        .filter(message => message.type === 'figure-request' && message.command === 'figure-draw')
        .map(message => ({ keys: (message.payload?.spec?.keys ?? []).map(key => key.key), x: message.payload?.view?.x })));
    await expect.poll(async () => (await drawn()).some(item => item.keys.includes('live-signal-0') && item.keys.includes('live-image-0')), { message: `the strip asks the figure service for the take's waveform and levels. ${LIVE_FIX}` }).toBe(true);
    expect((await drawn()).find(item => item.keys.includes('live-signal-0'))?.x, 'a take shorter than the window fills the strip from the left').toEqual([0, 10]);
    await page.locator('[data-action="recording-live-toggle"]').click();
    await expect(page.locator('[data-recording-live]'), `the fold button hides the strip. ${LIVE_FIX}`).toBeHidden();
    await page.locator('[data-action="recording-live-toggle"]').click();
    await expect(page.locator('[data-recording-live]')).toBeVisible();
    await page.locator('[data-action="recording-stop"]').click();
    await expect(bar).toBeHidden();
    expect(await page.evaluate(() => document.body.style.paddingTop), 'the page\'s own padding comes back when the bar closes').toBe('');
    const steps = await page.evaluate(() => (window as unknown as { __recordingSteps: string[] }).__recordingSteps);
    expect(steps.filter(step => step !== 'live').slice(0, 3), 'the budget is asked before the input opens').toEqual(['budget', 'open', 'inputs']);
    expect(steps.at(-1)).toBe('keep');
    const keep = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<Record<string, unknown>> }).__uiSmokePostedMessages
        .find(message => message['type'] === 'recording' && message['op'] === 'keep'));
    expect(keep?.['name']).toMatch(/^rec-\d{4}-\d{2}-\d{2}-\d{6}\.wav$/u);
    const shown = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<Record<string, unknown>> }).__uiSmokePostedMessages
        .filter(message => message['type'] === 'show-info').map(message => message['message']));
    expect(shown.at(-1), 'the saved take is shown as a notification').toBe(en.recordingSaved.replace('{name}', String(keep?.['name'])).replace('{time}', '0:01').replace('{path}', '/preview/rec.wav'));
});

test.describe('at a device pixel ratio of 1.25 (a scaled desktop, as VS Code on Linux often is)', () => {
    test.use({ deviceScaleFactor: 1.25 });
    test('VS Code panel: the strip under the bar stays as wide as the bar (a canvas laid out at its bitmap\'s size widened it 1.25× a step)', async ({ page }) => {
        await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
        // A stand-in extension, as in the test above: a 2-channel take whose strip is asked for.
        await page.evaluate(() => {
            const w = window as unknown as { __uiSmokePostedMessages: Array<Record<string, unknown>> };
            let seen = 0;
            let frames = 0;
            window.setInterval(() => {
                const posted = w.__uiSmokePostedMessages;
                for (; seen < posted.length; seen++) {
                    const message = posted[seen];
                    if (message['type'] !== 'recording') continue;
                    const op = String(message['op']);
                    frames += 4800;
                    const value = op === 'budget' ? { maxBytes: 0xFFFFFFFF }
                        : op === 'inputs' ? { inputs: [{ id: 'ALSA/Mic', label: 'Mic (ALSA)' }] }
                            : op === 'open' ? { rate: 48000, channels: 2, inputId: 'ALSA/Mic' }
                                : op === 'status' ? { frames, channels: 2, peakDbfs: -12 }
                                    : op === 'live' ? { fromSeconds: 0, toSeconds: frames / 48000, windowSeconds: 10, channels: [{ signal: 'live-signal-0' }, { signal: 'live-signal-1' }] } : {};
                    window.postMessage({ type: 'recording-result', requestId: message['requestId'], value }, '*');
                }
            }, 20);
        });
        await page.locator('[data-action="record-audio"]').click();
        await expect(page.locator('[data-recording-live-row]')).toHaveCount(2);
        // A few rounds of the strip's pictures, each laid out and measured again (the growth took one step per layout).
        await expect.poll(() => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<Record<string, unknown>> }).__uiSmokePostedMessages
            .filter(message => message['type'] === 'recording' && message['op'] === 'live').length)).toBeGreaterThanOrEqual(3);
        const widths = await page.evaluate(() => ({
            bar: document.querySelector<HTMLElement>('[data-recording-bar]')!.getBoundingClientRect().width,
            rows: [...document.querySelectorAll<HTMLElement>('[data-recording-live-row]')].map(row => row.getBoundingClientRect().width),
            canvases: [...document.querySelectorAll<HTMLCanvasElement>('[data-recording-live-row] canvas')].map(canvas => canvas.getBoundingClientRect().width),
        }));
        const FIX = 'Fix: a filling Figure sizes its canvas by CSS (figure.ts createFigure, fill), and the strip may shrink (recordingSession.ts, min-width:0)';
        for (const width of [...widths.rows, ...widths.canvases]) expect(width, `the strip grew past the bar: ${JSON.stringify(widths)}. ${FIX}`).toBeLessThanOrEqual(widths.bar);
        expect(widths.canvases.length).toBe(2);
        await page.locator('[data-action="recording-cancel"]').click();
    });
});

test('VS Code panel: an eight-input take shows a meter bar per channel (a silent one empty) and one waveform row per channel', async ({ page }) => {
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    // A stand-in extension for an eight-input interface whose fourth input is silent.
    await page.evaluate(() => {
        const w = window as unknown as { __uiSmokePostedMessages: Array<Record<string, unknown>> };
        let seen = 0;
        let frames = 0;
        const peaks = [-6, -10, -14, null, -18, -22, -26, -30];
        window.setInterval(() => {
            const posted = w.__uiSmokePostedMessages;
            for (; seen < posted.length; seen++) {
                const message = posted[seen];
                if (message['type'] !== 'recording') continue;
                const op = String(message['op']);
                frames += 4800;
                const value = op === 'budget' ? { maxBytes: 0xFFFFFFFF }
                    : op === 'inputs' ? { inputs: [{ id: 'ALSA/Interface', label: 'Interface (ALSA)' }] }
                        : op === 'open' ? { rate: 48000, channels: 8, inputId: 'ALSA/Interface' }
                            : op === 'status' ? { frames, channels: 8, peakDbfs: -6, channelPeaksDbfs: peaks }
                                : op === 'live' ? { fromSeconds: 0, toSeconds: frames / 48000, windowSeconds: 10, channels: peaks.map((_, index) => ({ signal: `live-signal-${index}` })) }
                                    : op === 'keep' ? { seconds: 1.5, path: '/preview/rec.wav' } : {};
                window.postMessage({ type: 'recording-result', requestId: message['requestId'], value }, '*');
            }
        }, 20);
    });
    const METER_FIX = 'Fix: see src/webview/runtime/recording/recordingSession.ts (showLevel, meterBars) and python-backend/services/recorder.py (status channelPeaksDbfs)';
    await page.locator('[data-action="record-audio"]').click();
    await expect(page.locator('[data-recording-format]')).toHaveText(en.recordingRaw.replace('{rate}', '48000').replace('{channels}', '8'));
    const bars = page.locator('[data-recording-meter-channel]');
    await expect(bars, `the meter has a bar per channel. ${METER_FIX}`).toHaveCount(8);
    await expect.poll(async () => bars.evaluateAll(items => items.map(item => (item.firstElementChild as HTMLElement).style.width)), { message: `each bar shows its own channel's peak; the silent fourth input is empty. ${METER_FIX}` })
        .toEqual(['90%', '83.3%', '76.7%', '0%', '70%', '63.3%', '56.7%', '50%']);
    await expect(page.locator('[data-recording-peak]'), 'the number is the loudest channel').toHaveText('-6.0 dBFS');
    // The strip: eight waveform rows, no spectrogram (live_answers.LIVE_SPECTROGRAM_CHANNELS), so they fit under the bar.
    const LIVE_FIX = 'Fix: see src/webview/screens/recordingLiveFigure.ts (LIVE_SPECTROGRAM_CHANNELS)';
    await expect(page.locator('[data-recording-live-row]'), `one row per channel. ${LIVE_FIX}`).toHaveCount(8);
    const heights = await page.locator('[data-recording-live-row]').evaluateAll(rows => rows.map(row => (row as HTMLElement).offsetHeight));
    expect(heights.slice(0, 7).every(height => height === 48), `rows above the last are a waveform lane each (48 px): ${heights.join(', ')}. ${LIVE_FIX}`).toBe(true);
    await page.locator('[data-action="recording-cancel"]').click();
    await expect(page.locator('[data-recording-bar]')).toBeHidden();
});
