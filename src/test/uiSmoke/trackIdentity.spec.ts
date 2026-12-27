import { expect, settled, test, type Page } from './canvasAudit';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { buildUiSmokeHtml, buildUiSmokeSelectionHtml } from './buildHtml';
import { drawnRow, pointOnLane, rowFigure, ROW_WAVE } from './tracksFigures';


function dispatchAnalysisUpdate(input: string[] | { paths: string[]; durations: number[] }): void {
    const paths = Array.isArray(input) ? input : input.paths;
    const results = paths.map((filePath, index) => ({
        filePath,
        fileName: filePath.split('/').at(-1) ?? filePath,
        audioSource: (window as unknown as { __retentionAudioSource?: string }).__retentionAudioSource ?? '',
        sampleRateHz: 8000,
        durationSeconds: Array.isArray(input) ? 2 : input.durations[index],
        channelCount: 1,
        sampleCount: (Array.isArray(input) ? 2 : input.durations[index]) * 8000,
        channels: [{
            label: 'L',
            peakAbsolute: 0.8 + index * 0.01, fullScale: true,
            waveform: {
                min: [-0.2, -0.4],
                max: [0.2, 0.4],
                minT: [0.1, 0.6],
                maxT: [0.4, 0.9],
                absolutePeak: 0.8,
            },
        }],
    }));
    window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'analysis-update', results },
    }));
}

async function trackIdsInDom(page: import('@playwright/test').Page): Promise<string[]> {
    return page.locator('.track-row').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-track-id') ?? ''));
}

test('track identity survives add, reorder, remove, and analysis replacement', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });

    await page.evaluate(dispatchAnalysisUpdate, ['/preview/demo-tone.wav', '/preview/second.wav']);
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect.poll(() => trackIdsInDom(page)).toEqual(['track-1', 'track-2']);

    await page.locator('[data-track-id="track-2"].track-drag-handle')
        .dragTo(page.locator('[data-track-id="track-1"].track-row'));
    await expect.poll(() => trackIdsInDom(page)).toEqual(['track-2', 'track-1']);

    await page.locator('[data-action="remove-track"][data-track-id="track-1"]').click();
    await expect.poll(() => trackIdsInDom(page)).toEqual(['track-2']);

    await page.evaluate(dispatchAnalysisUpdate, ['/preview/second.wav', '/preview/third.wav']);
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect.poll(() => trackIdsInDom(page)).toEqual(['track-2', 'track-3']);
    await expect(page.locator('.track-row[data-track-id="track-2"] .track-name')).toHaveText('second.wav');
    await expect(page.locator('.track-row[data-track-id="track-3"] .track-name')).toHaveText('third.wav');
    await expect(page.locator('[data-track-index]')).toHaveCount(0);
});

/** Shows a listed file as a track or takes it off, as the entry table's ＋ and × do (the e2e's test action). */
async function showFiles(page: Page, filePaths: readonly string[], selected: boolean) {
    await page.evaluate(({ filePaths, selected }) => window.dispatchEvent(new MessageEvent('message', { data: {
        type: 'comparison-panel-test-action', actions: filePaths.map(filePath => ({ action: 'set-file-selected', payload: { filePath, selected } })),
    } })), { filePaths, selected });
}

test('directory file remove/re-add keeps surviving offset, cursor and document', async ({ page }) => {
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    const audioSource = 'data:audio/wav;base64,' + readFileSync(path.join(__dirname, '../fixtures/short-stereo.wav')).toString('base64');
    await page.evaluate(source => {
        (window as unknown as { __retentionAudioSource: string }).__retentionAudioSource = source;
    }, audioSource);
    const paths = ['/tmp/session/a.wav', '/tmp/session/sub/b.flac'];
    await showFiles(page, paths, true);
    await page.evaluate(dispatchAnalysisUpdate, paths);
    await expect(page.locator('.track-row')).toHaveCount(2);
    const tree = page.locator('#selection-toolbar');
    await tree.evaluate(node => node.setAttribute('data-retention-sentinel', 'same-document'));
    // The offset's steps are in the track's time offset menu.
    await page.locator('.track-row[data-track-id="track-1"] details.track-more summary').click();
    await page.locator('[data-action="offset-up"][data-track-id="track-1"]').click();
    await page.locator(rowFigure(0)).scrollIntoViewIfNeeded();
    await drawnRow(page, 0, 0, true);
    const at = await pointOnLane(page, rowFigure(0), ROW_WAVE, .437);
    await page.mouse.click(at.x, at.y);
    // The click moves the cursor at once (plotInteraction.ts, R13), then the zoom is about it.
    await settled(page);
    await page.locator('#toolbar [data-action="zoom-in"]').click();
    const viewState = () => page.evaluate(() => {
        window.dispatchEvent(new MessageEvent('message', { data: {
            type: 'comparison-panel-test-action', actionId: 'retention-snapshot', actions: [],
        } }));
        const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { cursorNorm: number; zoomStart: number; zoomEnd: number } }> }).__uiSmokePostedMessages;
        return messages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi;
    });
    const configured = await viewState();
    expect(configured.cursorNorm).toBeGreaterThan(.3);
    const checkbox = { setChecked: (selected: boolean) => showFiles(page, ['/tmp/session/sub/b.flac'], selected) };
    for (const selected of [false, true]) {
        await checkbox.setChecked(selected);
        await page.evaluate(dispatchAnalysisUpdate, selected ? paths : [paths[0]]);
        await expect(page.locator('.track-row')).toHaveCount(selected ? 2 : 1);
        await expect(tree).toHaveAttribute('data-retention-sentinel', 'same-document');
        await expect(page.locator('#track-row-0')).toHaveAttribute('data-track-id', 'track-1');
        await expect(page.locator('#track-row-0 .track-offset-val')).toContainText('0.010');
        const current = await viewState();
        expect(current.cursorNorm).toBe(configured.cursorNorm);
        expect(current.zoomStart).toBe(configured.zoomStart);
        expect(current.zoomEnd).toBe(configured.zoomEnd);
        expect(await page.locator('audio').evaluateAll(nodes => nodes.every(node => (node as HTMLAudioElement).paused))).toBe(true);
        expect(await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; filePaths: string[] }> }).__uiSmokePostedMessages
            .filter(message => message.type === 'analyze-selected-files').at(-1)!.filePaths.includes('/tmp/session/sub/b.flac'))).toBe(selected);
    }
});


test('span-changing selection keeps the region\'s seconds, and refreshes cursor labels while retaining normalized cursor and zoom', async ({ page }) => {
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    const paths = ['/tmp/session/a.wav', '/tmp/session/sub/b.flac'];
    await showFiles(page, paths, true);
    await page.evaluate(dispatchAnalysisUpdate, { paths, durations: [1, 2] });
    const checkbox = { setChecked: (selected: boolean) => showFiles(page, ['/tmp/session/sub/b.flac'], selected) };
    const snapshot = () => page.evaluate(() => {
        window.dispatchEvent(new MessageEvent('message', { data: {
            type: 'comparison-panel-test-action', actions: [], actionId: 'span-cursor-snapshot',
        } }));
        const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { cursorNorm: number; zoomStart: number; zoomEnd: number } }> }).__uiSmokePostedMessages;
        return messages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi;
    });
    for (const mode of ['waveform']) {
        await page.evaluate(mode => window.dispatchEvent(new MessageEvent('message', { data: {
            type: 'comparison-panel-test-action', actions: [
                'content-' + mode,
                { action: 'set-cursor', payload: { cursorNorm: .23 } },
                { action: 'set-loop-region', payload: { start: .25, end: .75 } },
            ],
        } })), mode);
        await page.locator('#toolbar [data-action="zoom-in"]').click();
        const before = await snapshot();
        await expect(page.locator('#loop-time-display')).toHaveText('0:00.50 – 0:01.50');
        const longLabel = '0:00.46';
        await expect(page.locator('#cursor-display')).toHaveText(longLabel);
        await expect(page.locator('#spectrum-cursor-time')).toHaveText('@ ' + longLabel);
        await checkbox.setChecked(false);
        await page.evaluate(dispatchAnalysisUpdate, { paths: [paths[0]], durations: [1] });
        await expect(page.locator('.track-row')).toHaveCount(1);
        // The region is 0.5–1.5 s still, and said so: a recording of the folder is heard through all of it, whatever the tracks left have.
        await expect(page.locator('#loop-time-display')).toHaveText('0:00.50 – 0:01.50');
        const shortLabel = '0:00.23';
        await expect(page.locator('#spectrum-cursor-time')).toHaveText('@ ' + shortLabel);
        await expect(page.locator('#cursor-display')).toHaveText(shortLabel);
        await expect(page.locator('#spectrum-cursor-time')).toHaveText('@ ' + shortLabel);
        expect(await snapshot()).toMatchObject({ cursorNorm: before.cursorNorm, zoomStart: before.zoomStart, zoomEnd: before.zoomEnd });
        await checkbox.setChecked(true);
        await page.evaluate(dispatchAnalysisUpdate, { paths, durations: [1, 2] });
        await expect(page.locator('#loop-time-display')).toHaveText('0:00.50 – 0:01.50');
        await expect(page.locator('#cursor-display')).toHaveText(longLabel);
        await expect(page.locator('#spectrum-cursor-time')).toHaveText('@ ' + longLabel);
        expect(await snapshot()).toMatchObject({ cursorNorm: before.cursorNorm, zoomStart: before.zoomStart, zoomEnd: before.zoomEnd });
        await page.evaluate(dispatchAnalysisUpdate, { paths, durations: [1, 1] });
        // The region is 0.5–1.5 s still, and said so: a recording of the folder is heard through all of it, whatever the tracks left have.
        await expect(page.locator('#loop-time-display')).toHaveText('0:00.50 – 0:01.50');
        await page.evaluate(dispatchAnalysisUpdate, { paths, durations: [1, 2] });
        await expect(page.locator('#loop-time-display')).toHaveText('0:00.50 – 0:01.50');
    }
});


test('directory re-selection restores a removed track while ordinary refresh keeps it removed', async ({ page }) => {
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    const paths = ['/tmp/session/a.wav', '/tmp/session/sub/b.flac'];
    await showFiles(page, paths, true);
    await page.evaluate(dispatchAnalysisUpdate, paths);
    await page.locator('.track-row[data-track-id="track-2"] details.track-more summary').click();
    await page.locator('[data-action="offset-up"][data-track-id="track-2"]').click();
    await page.locator('[data-action="remove-track"][data-track-id="track-1"]').click();
    await page.evaluate(dispatchAnalysisUpdate, paths);
    await expect(page.locator('.track-row')).toHaveCount(1);
    const checkbox = { setChecked: (selected: boolean) => showFiles(page, ['/tmp/session/a.wav'], selected) };
    await checkbox.setChecked(false);
    await page.evaluate(dispatchAnalysisUpdate, [paths[1]]);
    await checkbox.setChecked(true);
    await page.evaluate(dispatchAnalysisUpdate, paths);
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(page.locator('.track-row[data-track-id="track-2"] .track-offset-val')).toContainText('0.010');
    await expect(page.locator('.track-row[data-track-id="track-3"] .track-name')).toHaveText('a.wav');
});

test('recreated directory document restores host selection and audio before the next selection change', async ({ page }) => {
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    const paths = ['/tmp/session/a.wav', '/tmp/session/sub/b.flac'];
    await showFiles(page, paths, true);
    await page.evaluate(dispatchAnalysisUpdate, paths);
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    const audioSource = 'data:audio/wav;base64,' + readFileSync(path.join(__dirname, '../fixtures/short-stereo.wav')).toString('base64');
    await page.evaluate(({ paths, audioSource }) => {
        window.dispatchEvent(new MessageEvent('message', { data: {
            type: 'analysis-update', selectedFilePaths: paths,
            results: paths.map(filePath => ({ filePath, fileName: filePath.split('/').at(-1), audioSource,
                durationSeconds: 1, sampleRateHz: 8000, sampleCount: 8000, channelCount: 0, channels: [] })),
        } }));
    }, { paths, audioSource });
    await expect(page.locator('.track-row')).toHaveCount(2);
    expect(await page.locator('audio').evaluateAll(nodes => nodes.every(node => {
        const audio = node as HTMLAudioElement;
        return audio.src.startsWith('data:audio/wav;base64,') && audio.paused;
    }))).toBe(true);
    await showFiles(page, ['/tmp/session/a.wav'], false);
    const latestSelection = await page.evaluate(() => {
        const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; filePaths: string[] }> }).__uiSmokePostedMessages;
        return messages.filter(message => message.type === 'analyze-selected-files').at(-1)!.filePaths;
    });
    expect(latestSelection).toEqual([paths[1]]);
});

test('tracks of files named alike stay told apart: a long name keeps its end (run number) in the narrow header (#841)', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const names = ['L1_900rpm_microphone_front_run001.wav', 'L1_900rpm_microphone_front_run002.wav'];
    await page.evaluate(dispatchAnalysisUpdate, names.map(name => `/m/${name}`));
    await expect(page.locator('.track-row')).toHaveCount(2);
    for (const [index, name] of names.entries()) {
        const header = page.locator('.track-row').nth(index).locator('.track-name');
        // The whole name is one visually hidden copy (screen readers, the PNG export's row labels); the drawn halves are hidden from screen readers.
        await expect(header.locator('.track-name-full')).toHaveText(name);
        await expect(header.locator('[aria-hidden="true"]')).toHaveCount(3);
        await expect(header.locator('.track-name-keep')).toHaveText(name.slice(-10, -4));
        // The run number is drawn whole inside the header, not cut by a hair (it never shrinks); the start is what gives way.
        const fit = await header.evaluate(el => {
            const box = el.getBoundingClientRect(), keep = el.querySelector<HTMLElement>('.track-name-keep')!, gap = el.querySelector<HTMLElement>('.track-name-gap')!;
            const kept = keep.getBoundingClientRect();
            return { inside: kept.left >= box.left - 0.5 && kept.right <= box.right + 0.5, whole: keep.scrollWidth <= keep.clientWidth, gapCut: gap.scrollWidth > gap.clientWidth };
        });
        expect(fit).toEqual({ inside: true, whole: true, gapCut: true });
    }
});

test('tracks of recordings named alike keep in their headers every part where their names differ: dates, lines, runs (#943)', async ({ page }) => {
    // Sets of two ways of differing: each header keeps, drawn whole inside its box, every part that tells it from
    // the other tracks shown, so no two headers read alike.
    const sets = [
        ['L1_20260801_080000_ch1.wav', 'L1_20260901_080000_ch1.wav'],
        ['L1_20260901_080000.wav', 'L1_20260902_080000.wav', 'L2_20260901_080000.wav', 'L2_20260902_080000.wav'],
        ['Mic1_900rpm_microphone_front_run001.wav', 'Mic1_900rpm_microphone_front_run002.wav', 'Mic2_900rpm_microphone_front_run001.wav', 'Mic2_900rpm_microphone_front_run002.wav'],
        ['Front_20260901_080000.wav', 'Front_20260902_080000.wav', 'Rear_20260901_080000.wav', 'Rear_20260902_080000.wav'],
        ['L1_20260901_080000_run001.wav', 'L1_20260901_080000_run002.wav', 'L1_20260902_080000_run001.wav', 'L1_20260902_080000_run002.wav'],
        ['FrontMic_run001.wav', 'FrontMic_run002.wav', 'RearMic_run001.wav', 'RearMic_run002.wav'],
    ];
    // Three ways of differing (line, day, run) are too wide for the header together: the name loses its start, and the
    // last character of every kept part (where these names differ) stays in sight.
    const crowded = ['L1_20260901_080000_run001.wav', 'L1_20260901_080000_run002.wav', 'L1_20260902_080000_run001.wav', 'L2_20260901_080000_run001.wav'];
    for (const names of [...sets, crowded]) {
        await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
        await page.evaluate(dispatchAnalysisUpdate, names.map(name => `/m/${name}`));
        await expect(page.locator('.track-row')).toHaveCount(names.length);
        const headers = await page.locator('.track-row .track-title-row .track-name').evaluateAll(nodes => nodes.map(el => {
            const box = el.getBoundingClientRect();
            const kept = Array.from(el.querySelectorAll<HTMLElement>('.track-name-keep'));
            return {
                drawn: Array.from(el.querySelectorAll<HTMLElement>('.track-name-keep, .track-name-gap')).map(part => part.classList.contains('track-name-keep') ? part.textContent : '…').join(''),
                clear: kept.every(part => { const rect = part.getBoundingClientRect(); return rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5 && part.scrollWidth <= part.clientWidth; }),
                ends: kept.length > 0 && kept.every(part => {
                    const range = document.createRange(), text = part.firstChild!;
                    range.setStart(text, text.textContent!.length - 1); range.setEnd(text, text.textContent!.length);
                    const rect = range.getBoundingClientRect();
                    return rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5 && part.scrollWidth <= part.clientWidth;
                }),
                full: el.querySelector('.track-name-full')?.textContent,
            };
        }));
        expect(headers.map(header => header.full)).toEqual(names);
        expect(headers.filter(header => !(names === crowded ? header.ends : header.clear && header.ends)), JSON.stringify(headers)).toEqual([]);
        expect(new Set(headers.map(header => header.drawn)).size, JSON.stringify(headers)).toBe(names.length);
    }
    // The badges are on the meta line, which leaves the name the title row.
    const row = page.locator('.track-row').first();
    await expect(row.locator('.track-meta .calibration-badge')).toHaveCount(1);
    await expect(row.locator('.track-title-row .calibration-badge')).toHaveCount(0);
    // A track taken off: the others' headers are drawn again against the tracks left (two run numbers, one day, one line).
    for (const _ of [0, 1]) await page.locator('.track-row').nth(2).locator('[data-action="remove-track"]').click();
    await expect(page.locator('.track-row .track-name-full')).toHaveText(crowded.slice(0, 2));
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(page.locator('.track-row .track-title-row .track-name .track-name-keep')).toHaveText(['run001', 'run002']);
});
