import test from 'node:test';
import assert from 'node:assert/strict';
import { wavLoopName, reportArtifact } from '../shared/utils/exportArtifact';
import { savedSpectrogramSettings } from '../shared/analysis/savedSpectrogramSettings';

test('both hosts share flat Unicode output names with the region, collision suffixes and report bytes', async () => {
    const used = new Set<string>();
    const region = { startSeconds: 5.7, durationSeconds: 1 };
    assert.equal(await wavLoopName('C:\\音声\\測定.wav', region, used), '測定_loop_5.700-6.700s.wav');
    assert.equal(await wavLoopName('/another/測定.wav', region, used), '測定_loop_5.700-6.700s_2.wav');
    assert.equal(await wavLoopName('/another/測定.wav', { startSeconds: 0, durationSeconds: 1.25 }, used), '測定_loop_0.000-1.250s.wav');
    assert.equal(await wavLoopName('/a/Fan.wav', region, used), 'Fan_loop_5.700-6.700s.wav');
    assert.equal(await wavLoopName('/b/FAN.wav', region, used), 'FAN_loop_5.700-6.700s_2.wav', 'names differing only in case are one file on Windows');
    const folder = ['fan2_loop_5.700-6.700s.wav', 'fan2_loop_5.700-6.700s_2.wav'];
    assert.equal(await wavLoopName('/a/fan2.wav', region, used, async name => folder.includes(name)), 'fan2_loop_5.700-6.700s_3.wav');
    const message = { type: 'export-report-options' as const, defaultName: '測定', markdownContent: '# 音声\n', notebookContent: '{"nbformat":4}' };
    assert.deepEqual(reportArtifact(message, 'markdown'), { name: '測定.md', content: '# 音声\n', type: 'text/markdown;charset=utf-8' });
    assert.equal(JSON.parse(reportArtifact(message, 'notebook').content).nbformat, 4);
});

test('a recording with a long name still gets a file name the disk takes: the name is cut at a whole character, never the region or the number', async () => {
    const used = new Set<string>(), region = { startSeconds: 3600.5, durationSeconds: 0.7 };
    for (const [character, room] of [['測', 3], ['🔊', 4], ['a', 1]] as const) {
        const long = `/a/${character.repeat(Math.floor(251 / room))}.wav`;
        const first = await wavLoopName(long, region, used), second = await wavLoopName(long, region, used);
        assert.match(first, new RegExp(`^(?:${character})+_loop_3600\\.500-3601\\.200s\\.wav$`, 'u'));
        assert.match(second, new RegExp(`^(?:${character})+_loop_3600\\.500-3601\\.200s_2\\.wav$`, 'u'));
        for (const name of [first, second]) {
            const bytes = Buffer.byteLength(name);
            assert.ok(bytes <= 255 && bytes > 255 - 2 * room - 2, `${bytes} bytes`);
        }
    }
});

test('corrupt persisted settings fall back without accepting expensive invalid STFT allocations', () => {
    assert.equal(savedSpectrogramSettings({ auto: false, stft: { nFft: 1e9 }, display: {} }).auto, true);
    const settings = savedSpectrogramSettings(undefined);
    settings.stft.nFft = 64;
    assert.equal(savedSpectrogramSettings(undefined).stft.nFft, 1024);
});
