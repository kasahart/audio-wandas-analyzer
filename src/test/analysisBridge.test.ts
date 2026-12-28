import assert from 'node:assert/strict';
import test from 'node:test';
import { AnalysisClient, executeLazyAnalysis, lazyAnalysisError } from '../shared/analysis/analysisClient';
import { RequestGeneration, runAnalysisBatch } from '../shared/analysis/analysisCoordinator';
import type { BackendCommand, BackendPayload, BackendResult } from '../shared/protocol/backendProtocol';
import { exportWavRegions } from '../shared/utils/exportArtifact';
import { identityCalibrationProfile } from '../shared/analysis/calibrationModel';

class RecordingClient extends AnalysisClient {
    calls: Array<{ command: BackendCommand; payload: unknown; requestId?: string }> = [];
    protected async request<K extends BackendCommand>(command: K, payload: BackendPayload<K>, requestId?: string): Promise<BackendResult<K>> {
        this.calls.push({ command, payload, requestId });
        return { channels: [], analysisRevision: 7, stftSignature: '256/64/hann', ...(command === 'cursor-answers' ? { windowStartNorm: 0.4, windowEndNorm: 0.6, window: 'hann' } : {}) } as unknown as BackendResult<K>;
    }
}

test('all analysis paths carry the same settings/calibration context', async () => {
    const client = new RecordingClient();
    const context = { stftOptions: { nFft: 256, overlapPercent: 75, window: 'hann' as const },
        calibrationProfile: identityCalibrationProfile([{ channelIndex: 0, label: 'left' }]), analysisRevision: 7 };
    const identity = { filePath: 'source', sourceVersion: 'v1', trackIndex: 3, requestId: 'ui', analysisId: 'analysis', settingsSignature: 'settings' };
    await client.analyze('source', context);
    const slice = await executeLazyAnalysis(client, { ...identity, type: 'request-spectrum-slice', cursorNorm: 0.5, answers: 'log' }, context);
    assert.equal(slice.type, 'cursor-answers-result');
    assert.equal('cursorNorm' in slice && slice.cursorNorm, 0.5);
    assert.equal('stftSignature' in slice && slice.stftSignature, '256/64/hann');
    assert.deepEqual('windowStartNorm' in slice && [slice.windowStartNorm, slice.windowEndNorm, slice.window], [0.4, 0.6, 'hann']);
    // A row's kept answers (the figure service's): the same request, asked with how the frequency axis is drawn.
    const kept = await executeLazyAnalysis(client, { ...identity, type: 'request-track-detail', answers: 'linear', startNorm: 0.2, endNorm: 0.7 }, context);
    assert.equal(kept.type, 'track-answers-result');
    assert.deepEqual('scale' in kept && [kept.scale, kept.startNorm, kept.endNorm, kept.stftSignature], ['linear', 0.2, 0.7, '256/64/hann']);
    assert.deepEqual(client.calls.at(-1)?.command, 'track-answers');
    assert.deepEqual((({ scale, startNorm, endNorm, spectrogram }) => ({ scale, startNorm, endNorm, spectrogram }))(client.calls.at(-1)?.payload as Record<string, unknown>), { scale: 'linear', startNorm: 0.2, endNorm: 0.7, spectrogram: undefined });
    await executeLazyAnalysis(client, { ...identity, type: 'request-track-detail', answers: 'linear', spectrogram: false }, context);
    assert.equal((client.calls.at(-1)?.payload as Record<string, unknown>).spectrogram, false, 'a row with no spectrogram asks for the samples alone');
    for (const call of client.calls) {
        const payload = call.payload as Record<string, unknown>;
        assert.deepEqual(payload.calibrationProfile, context.calibrationProfile);
        assert.equal(payload.analysisRevision, 7);
        assert.equal(payload.filePath, 'source');
        if (call.command !== 'analyze') assert.equal(payload.sourceVersion, 'v1', `${call.command} names the version of the file its track shows`);
        assert.deepEqual(payload.stftOptions, context.stftOptions);
    }
    assert.equal(lazyAnalysisError({ ...identity, type: 'request-spectrum-slice', cursorNorm: 0.5, answers: 'log' }, 'failed').type, 'spectrum-slice-error');
});

test('batch ignores removed sources and late results after a newer request', async () => {
    const generation = new RequestGeneration();
    const ticket = generation.advance();
    const selected = new Set(['a', 'b']);
    const committed: string[] = [];
    let complete!: (value: string) => void;
    const running = runAnalysisBatch(['a', 'b'], {
        isCurrent: () => generation.isCurrent(ticket), isSelected: source => selected.has(source),
        analyze: () => new Promise<string>(resolve => { complete = resolve; }),
        commit: (_source, result) => { committed.push(result); },
    });
    selected.delete('a'); generation.advance(); complete('late'); await running;
    assert.deepEqual(committed, []);
});

test('export has one offset-region plan and preserves continue-versus-abort sink policy', async () => {
    const message = { type: 'export-wav-loop' as const, filePaths: ['a', 'b'], startNorm: 0, endNorm: 1,
        fileRegions: [{ filePath: 'b', startNorm: 0.25, endNorm: 0.5 }] };
    const sources = message.filePaths.map(filePath => ({ filePath, fileName: 'same.wav' }));
    const calls: unknown[] = [], names: string[] = [];
    await exportWavRegions(message, sources, {
        isCurrent: () => true,
        exportWavLoop: async (...args) => { calls.push(args); return { wavBase64: '', sampleRate: 8000, startSeconds: 1, durationSeconds: 2 }; },
        write: async (_source, name) => { names.push(name); if (names.length === 1) throw new Error('write failed'); },
        failed: () => true,
    });
    assert.deepEqual(calls, [['a', 0, 1], ['b', 0.25, 0.5]]);
    assert.deepEqual(names, ['same_loop_1.000-3.000s.wav', 'same_loop_1.000-3.000s_2.wav']);
    let exports = 0;
    await assert.rejects(exportWavRegions(message, sources, {
        isCurrent: () => true,
        exportWavLoop: async () => { exports++; throw new Error('abort'); }, write: async () => undefined,
    }), /abort/);
    assert.equal(exports, 1);
});

test('injected context resolves defaults but preserves explicit displayed revision, including zero', async () => {
    const profile = identityCalibrationProfile([{ channelIndex: 0, label: 'left' }]);
    const client = new class extends RecordingClient {
        constructor() { super({ current: () => ({ calibrationProfile: profile, analysisRevision: 9 }) }); }
    }();
    assert.equal(client.analysisRevisionFor('source'), 9);
    await client.requestTrackAnswers('source', { scale: 'log', sourceVersion: undefined }, 'row');
    await client.requestTrackAnswers('source', { scale: 'log', sourceVersion: undefined, analysisRevision: 0 }, 'displayed');
    await client.requestCursorAnswers('source', { cursorNorm: 0.5, scale: 'log', sourceVersion: undefined, analysisRevision: 3 }, 'slice');
    const payloads = client.calls.map(call => call.payload as { calibrationProfile?: unknown; analysisRevision: number });
    assert.deepEqual(payloads.map(payload => payload.analysisRevision), [9, 0, 3]);
    assert.deepEqual(payloads.map(payload => payload.calibrationProfile), [profile, undefined, undefined]);
});

test('stale context retries once after matching discard and reads the new revision', async () => {
    const profile = identityCalibrationProfile([{ channelIndex: 0, label: 'left' }]);
    const calls: Array<{ profile?: unknown; revision?: number }> = [];
    let revision = 2, discarded = 0;
    const client = new class extends AnalysisClient {
        constructor() {
            super({
                current: () => ({ calibrationProfile: profile, analysisRevision: revision }),
                discardStale: async (_path, error, attempted) => {
                    assert.equal((error as Error).message, 'stale');
                    assert.equal(attempted.calibrationProfile, profile);
                    discarded++; revision = 3; return true;
                },
            });
        }
        protected async request<K extends BackendCommand>(_command: K, payload: BackendPayload<K>): Promise<BackendResult<K>> {
            const context = payload as { calibrationProfile?: unknown; analysisRevision?: number };
            calls.push({ profile: context.calibrationProfile, revision: context.analysisRevision });
            if (calls.length === 1) throw new Error('stale');
            return {};
        }
    }();
    await client.analyze('source', { analysisRevision: 0 });
    assert.deepEqual(calls, [{ profile, revision: 2 }, { profile: undefined, revision: 3 }]);
    assert.equal(discarded, 1);
});

test('changed profiles and cancelled analyses do not retry when the host declines discard', async () => {
    for (const reason of ['cancelled', 'profile replaced']) {
        let attempts = 0;
        const failure = new Error(reason);
        const client = new class extends AnalysisClient {
            constructor() { super({ current: () => ({ calibrationProfile: identityCalibrationProfile([]), analysisRevision: 4 }), discardStale: async () => false }); }
            protected async request<K extends BackendCommand>(_command: K, _payload: BackendPayload<K>): Promise<BackendResult<K>> {
                attempts++; throw failure;
            }
        }();
        await assert.rejects(client.analyze('source', {}), error => error === failure);
        assert.equal(attempts, 1);
    }
});

test('unconfigured browser client preserves input context without invoking host calibration storage', async () => {
    const client = new RecordingClient();
    const context = { calibrationProfile: identityCalibrationProfile([]), analysisRevision: 6 };
    await client.analyze('source', context);
    assert.deepEqual(client.calls[0].payload, { filePath: 'source', ...context });
});

test('host current context replaces analyze options; absence of a stored profile clears an older explicit profile', async () => {
    const client = new class extends RecordingClient {
        constructor() { super({ current: () => ({ analysisRevision: 8 }) }); }
    }();
    await client.analyze('source', { calibrationProfile: identityCalibrationProfile([]), analysisRevision: 1 });
    assert.deepEqual(client.calls[0].payload, { filePath: 'source', analysisRevision: 8 });
});


test('an octave-band slice request reaches the backend and the reply says the bands it is of', async () => {
    const client = new class extends AnalysisClient {
        payloads: unknown[] = [];
        protected async request<K extends BackendCommand>(_command: K, payload: BackendPayload<K>): Promise<BackendResult<K>> {
            this.payloads.push(payload);
            const asked = (payload as { bandsPerOctave?: number }).bandsPerOctave;
            return { channels: [], analysisRevision: 0, ...(asked ? { bandsPerOctave: asked } : {}),
                windowStartNorm: 0.4, windowEndNorm: 0.6, window: 'boxcar' } as unknown as BackendResult<K>;
        }
    }();
    const request = { type: 'request-spectrum-slice' as const, filePath: 'source', sourceVersion: undefined, trackIndex: 0, requestId: 'r',
        analysisId: 'a', settingsSignature: 's', cursorNorm: 0.5, bandsPerOctave: 3 as const, answers: 'log' as const };
    const slice = await executeLazyAnalysis(client, request, {});
    assert.equal((client.payloads[0] as { bandsPerOctave?: number }).bandsPerOctave, 3);
    assert.equal('bandsPerOctave' in slice && slice.bandsPerOctave, 3);
    const plain = await executeLazyAnalysis(client, { ...request, bandsPerOctave: undefined }, {});
    assert.equal('bandsPerOctave' in (client.payloads[1] as object), false);
    assert.equal('bandsPerOctave' in plain, false);
});
