import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import type { RecordCommand } from '../shared/protocol/backendProtocol';
import type { RecordInputsResult } from '../shared/protocol/generated/backendProtocolSchema';
import { recordingFileName } from '../shared/utils/recordingFile';
import { RECORDING_MAX_BYTES, RecordingClaim, RecordingHost, type RecordingHostDeps } from '../extension/recordingHost';

const strings = getStrings('en');
const FIX = 'Fix: src/extension/recordingHost.ts';

/** The extension's side of recording over a stand-in backend: what it asks Python, and where a take goes. */
function host(options: { missing?: 'sounddevice' | 'portaudio'; folder?: string; taken?: string[]; saveAs?: string; frames?: number; overflows?: number; claim?: RecordingClaim; started?: Promise<void>; remote?: string; inputs?: number; left?: RecordInputsResult['left']; dialog?: Promise<void>; unwritable?: string[]; cut?: string; drop?: boolean[] } = {}) {
    const asked: Array<{ command: RecordCommand; payload: Record<string, unknown> }> = [];
    const added: string[] = [];
    const offered: string[] = [];
    const warned: string[] = [];
    const notified: string[] = [];
    const deps: RecordingHostDeps = {
        backend: {
            record: (async (command: RecordCommand, payload: Record<string, unknown>) => {
                asked.push({ command, payload });
                switch (command) {
                    case 'record-inputs': return options.missing ? { missing: options.missing, inputs: [] } : { inputs: options.inputs === 0 ? [] : [{ id: 'ALSA/Mic', label: 'Mic (ALSA)' }], ...(options.left ? { left: options.left } : {}) };
                    case 'record-start': await options.started; return { rate: 48000, channels: 2, inputId: 'ALSA/Mic', takeId: `t${asked.length}` };
                    case 'record-status': return { frames: 4800, channels: 2, peakDbfs: -6, channelPeaksDbfs: [-6, -12] };
                    case 'record-stop': return {
                        frames: options.frames ?? 96000, overflows: options.overflows ?? 0, ...(options.cut ? { cut: options.cut } : {}),
                        ...(options.unwritable?.includes(String(payload['path'])) ? { notWritten: 'Permission denied' } : {}),
                    };
                    case 'record-cancel': return { cancelled: true };
                    case 'record-live': return { fromSeconds: 0, toSeconds: 0.1, windowSeconds: 10, channels: [{ signal: 'k' }] };
                }
            }),
        },
        strings: () => strings,
        pythonLabel: () => '.venv',
        remote: () => options.remote,
        offerInstall: async message => { offered.push(message); },
        showWarning: message => { warned.push(message); },
        folder: () => options.folder,
        saveAs: async () => { asked.push({ command: 'save-dialog' as RecordCommand, payload: {} }); await options.dialog; return options.saveAs; },
        dropUnsaved: async time => { asked.push({ command: 'drop?' as RecordCommand, payload: { time } }); return options.drop?.shift() ?? true; },
        exists: async filePath => (options.taken ?? []).includes(filePath),
        notify: message => { notified.push(message); },
        addFile: async filePath => { added.push(filePath); },
    };
    return { recording: new RecordingHost(deps, options.claim), asked, added, offered, warned, notified };
}

const keep = { type: 'recording', requestId: 'k', op: 'keep', name: 'rec-2026-12-05-120000.wav', maxFrames: 1000000, limitReached: false } as const;

test('without sounddevice the take is refused in words, and installing it is offered', async () => {
    const h = host({ missing: 'sounddevice' });
    const budget = await h.recording.handle({ type: 'recording', requestId: 'b', op: 'budget' });
    assert.deepEqual(budget, { maxBytes: RECORDING_MAX_BYTES, refused: 'Recording needs the Python package sounddevice in .venv. Analysis does not need it.' });
    assert.equal(h.offered.length, 1, `${FIX}: budget offers to install sounddevice`);
    const portaudio = host({ missing: 'portaudio' });
    const refused = await portaudio.recording.handle({ type: 'recording', requestId: 'b', op: 'budget' });
    assert.equal((refused as { refused?: string }).refused, strings.recordingNeedsPortAudio);
    assert.match(portaudio.warned[0], /libportaudio2/, 'Ubuntu is told the system package to install');
});

test('a window opened on another machine (Remote-SSH, WSL, a container) says the microphone is that machine\'s', async () => {
    const budget = { type: 'recording', requestId: 'b', op: 'budget' } as const;
    const remote = host({ remote: 'ssh-remote' });
    assert.deepEqual(await remote.recording.handle(budget), { maxBytes: RECORDING_MAX_BYTES });
    assert.match(remote.warned[0] ?? '', /ssh-remote.*that machine's microphone/u, `${FIX}: budget warns that the take comes from the connected machine`);
    const none = host({ remote: 'wsl', inputs: 0 });
    const refused = (await none.recording.handle(budget) as { refused?: string }).refused ?? '';
    assert.match(refused, /wsl.*it has none/u, `${FIX}: with no input there, the refusal says why and where to record instead`);
    const local = host();
    await local.recording.handle(budget);
    assert.deepEqual(local.warned, [], 'a local window says nothing');
});

test('a kept take is saved into the opened folder under a name not taken yet, then added like an opened file', async () => {
    const folder = path.join('/data', 'motor');
    const h = host({ folder, taken: [path.join(folder, keep.name)] });
    await h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    const kept = await h.recording.handle(keep);
    const target = path.join(folder, 'rec-2026-12-05-120000-2.wav');
    assert.deepEqual(kept, { seconds: 2, path: target });
    assert.deepEqual(h.asked.at(-1), { command: 'record-stop', payload: { takeId: 't1', path: target, maxFrames: 1000000 } }, `${FIX}: never overwrite a file`);
    assert.deepEqual(h.added, [target], `${FIX}: the take joins the panel's added files`);
});

test('with no folder open the person is asked where; cancelling that drops the take only once they agree (#1228)', async () => {
    const h = host({ drop: [false, true] });
    await h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    await assert.rejects(h.recording.handle(keep), new RegExp(strings.recordingNotSaved.replace(/[.]/g, '\\.')));
    assert.deepEqual(h.asked.slice(1).map(item => item.command), ['record-stop', 'save-dialog', 'drop?', 'save-dialog', 'drop?', 'record-cancel'],
        `${FIX}: chosenPlace asks before the only copy is dropped, and asks for a place again when it is not to be`);
    assert.equal(h.asked[3].payload['time'], '0:02');
    assert.deepEqual(h.added, []);
    const chosen = host({ saveAs: '/tmp/mine.wav' });
    await chosen.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    assert.deepEqual(await chosen.recording.handle(keep), { seconds: 2, path: '/tmp/mine.wav' });
    // The save dialog has asked the person about replacing a file there: Python may replace it (#873 review).
    assert.deepEqual(chosen.asked.at(-1), { command: 'record-stop', payload: { takeId: 't1', path: '/tmp/mine.wav', maxFrames: 1000000, overwrite: true } },
        `${FIX}: a file chosen in the save dialog is written with overwrite`);
});

test('a take the opened folder cannot hold is kept, told of and saved where the person says (#1228)', async () => {
    const inFolder = path.join('/card', keep.name);
    const h = host({ folder: '/card', unwritable: [inFolder], saveAs: '/tmp/mine.wav', cut: 'No space left on device' });
    await h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    assert.deepEqual(await h.recording.handle(keep), { seconds: 2, path: '/tmp/mine.wav', cut: 'No space left on device' });
    assert.deepEqual(h.asked.slice(1).map(item => [item.command, item.payload['path'], item.payload['overwrite']]),
        [['record-stop', undefined, undefined], ['record-stop', inFolder, undefined], ['save-dialog', undefined, undefined], ['record-stop', '/tmp/mine.wav', true]],
        `${FIX}: save asks for another place when Python says notWritten`);
    assert.ok(h.warned[0].includes(inFolder) && h.warned[0].includes('Permission denied'), h.warned[0]);
    assert.deepEqual(h.added, ['/tmp/mine.wav']);
});

test('a take none of which could be written says why, not that the microphone sent nothing (#1228)', async () => {
    const h = host({ folder: '/data', frames: 0, cut: 'No space left on device' });
    await h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    await assert.rejects(h.recording.handle(keep), /temporary file could not be written \(No space left on device\)/u, FIX);
    assert.deepEqual([h.asked.at(-1)!.command, h.added], ['record-cancel', []]);
});

test('the input stops at Stop, before the save dialog waits for the person: nothing heard then joins the take', async () => {
    const h = host({ saveAs: '/tmp/mine.wav' });
    await h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    await h.recording.handle(keep);
    assert.deepEqual(h.asked.slice(1).map(item => [item.command, item.payload['path']]),
        [['record-stop', undefined], ['save-dialog', undefined], ['record-stop', '/tmp/mine.wav']],
        `${FIX}: keep sends record-stop without a path (stops the input) before asking where`);
});

test('a take with no samples writes nothing and adds nothing; a panel closed mid-take releases the input once', async () => {
    const h = host({ folder: '/data', frames: 0 });
    await h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    assert.deepEqual(await h.recording.handle(keep), { seconds: 0 });
    assert.deepEqual(h.added, []);
    const closed = host({ folder: '/data' });
    await closed.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    await closed.recording.cancel();
    await closed.recording.cancel();
    assert.equal(closed.asked.filter(item => item.command === 'record-cancel').length, 1);
});

test('one take at a time across panels: another panel\'s Record is refused and the first take is untouched', async () => {
    const claim = new RecordingClaim();
    const a = host({ folder: '/a', claim });
    const b = host({ folder: '/b', claim });
    await a.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    await assert.rejects(b.recording.handle({ type: 'recording', requestId: 'o', op: 'open' }), new RegExp(strings.recordingElsewhere.slice(0, 20)),
        `${FIX}: RecordingClaim refuses a second panel instead of the backend dropping the first take`);
    assert.equal(b.asked.length, 0, 'the second panel sent nothing to the backend');
    await a.recording.handle({ ...keep, requestId: 'k' });
    await b.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    assert.equal(b.asked.at(-1)?.command, 'record-start', 'once the first take is kept, the other panel may record');
});

test('a panel closed while its input is still opening drops the take as soon as the backend has it', async () => {
    let opened = (): void => undefined;
    const h = host({ folder: '/a', started: new Promise<void>(resolve => { opened = resolve; }) });
    const open = h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    await h.recording.cancel();
    assert.deepEqual(h.asked.map(item => item.command), ['record-start'], 'nothing to cancel yet');
    opened();
    await assert.rejects(open);
    assert.deepEqual(h.asked.at(-1), { command: 'record-cancel', payload: { takeId: 't1' } }, `${FIX}: open drops a take whose panel closed while it opened`);
});

test('a hidden panel (VS Code discards its page) ends the take and keeps it, saying where; gaps are told', async () => {
    const h = host({ folder: '/a', overflows: 3 });
    await h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    await h.recording.endPage('hidden');
    const stop = h.asked.at(-1);
    assert.equal(stop?.command, 'record-stop', `${FIX}: endPage keeps the take`);
    const saved = String(stop?.payload['path']);
    assert.equal(path.dirname(saved), '/a'.replace(/\//gu, path.sep));
    assert.match(path.basename(saved), /^rec-\d{4}-\d{2}-\d{2}-\d{6}\.wav$/u);
    assert.equal(stop?.payload['maxFrames'], Math.floor((RECORDING_MAX_BYTES - 44) / 8));
    assert.equal(h.added.length, 1);
    assert.match(h.notified[0], /^The panel was hidden, so recording stopped\. Recorded rec-.* and saved it as .*\. The input dropped 3 block/u);
    await h.recording.endPage('hidden');
    assert.equal(h.notified.length, 1, 'nothing more once the take is kept');
});

test('the strip under the bar asks Python for the open take\'s newest seconds, by its id (#874)', async () => {
    const h = host();
    await assert.rejects(h.recording.handle({ type: 'recording', requestId: 'l', op: 'live' }), /no recording is running/u);
    await h.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    const live = await h.recording.handle({ type: 'recording', requestId: 'l', op: 'live' });
    assert.deepEqual(h.asked.at(-1), { command: 'record-live', payload: { takeId: 't1' } }, 'Fix: src/extension/recordingHost.ts handle(\'live\') names the take');
    assert.deepEqual((live as { channels: unknown[] }).channels, [{ signal: 'k' }]);
});

test('a take left unsaved by a VS Code that is gone is saved and told of before the next one begins (#1225)', async () => {
    const startedMs = Date.UTC(2026, 11, 28, 3);
    const left = [{ takeId: 'old', rate: 48000, channels: 1, startedMs }];
    const budget = { type: 'recording', requestId: 'b', op: 'budget' } as const;
    const h = host({ folder: '/data', left });
    assert.deepEqual(await h.recording.handle(budget), { maxBytes: RECORDING_MAX_BYTES });
    const target = path.join('/data', recordingFileName(new Date(startedMs)));
    assert.deepEqual(h.asked.at(-1), { command: 'record-stop', payload: { takeId: 'old', path: target, maxFrames: Math.floor((RECORDING_MAX_BYTES - 44) / 4) } },
        `${FIX}: budget saves what record-inputs says was left, under the time it began`);
    assert.deepEqual(h.added, [target]);
    assert.ok(h.notified[0].startsWith(strings.recordingLeft) && h.notified[0].includes(target), h.notified[0]);
    // While another panel records, the backend is that take's: the one left waits for the next Record.
    const claim = new RecordingClaim();
    await host({ claim }).recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    const other = host({ claim, left });
    await other.recording.handle(budget);
    assert.deepEqual(other.asked.map(item => item.command), ['record-inputs']);
    // Nor is one saved while this panel's own take is open: its claim stays held.
    const own = new RecordingClaim();
    const recording = host({ claim: own, left });
    await recording.recording.handle({ type: 'recording', requestId: 'o', op: 'open' });
    await recording.recording.handle(budget);
    assert.deepEqual(recording.asked.map(item => item.command), ['record-start', 'record-inputs']);
    await assert.rejects(host({ claim: own }).recording.handle({ type: 'recording', requestId: 'o', op: 'open' }));
});

test('while a take that was left waits in its save dialog, another panel\'s Record is refused and its own waits (#1225)', async () => {
    const claim = new RecordingClaim();
    let answer = () => {};
    const first = host({ claim, left: [{ takeId: 'old', rate: 48000, channels: 1, startedMs: 0 }], saveAs: '/kept/old.wav', dialog: new Promise(resolve => { answer = resolve; }) });
    const second = host({ claim });
    const budget = first.recording.handle({ type: 'recording', requestId: 'b', op: 'budget' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(first.asked.at(-1)?.command, 'save-dialog');
    const open = { type: 'recording', requestId: 'o', op: 'open' } as const;
    await assert.rejects(second.recording.handle(open), new RegExp(strings.recordingElsewhere.slice(0, 20)),
        `${FIX}: saveLeft holds the RecordingClaim, or the backend drops the take for the new one`);
    // Nor its own panel's, cancelled and pressed again meanwhile: it waits for the save, and never takes the claim over.
    await assert.rejects(first.recording.handle(open), new RegExp(strings.recordingElsewhere.slice(0, 20)), `${FIX}: the claim of saveLeft is its own`);
    const again = first.recording.handle({ type: 'recording', requestId: 'b2', op: 'budget' });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(first.asked.map(item => item.command), ['record-inputs', 'record-stop', 'save-dialog'], `${FIX}: budget waits for savingLeft`);
    answer();
    await budget;
    await again;
    assert.equal(first.added[0], '/kept/old.wav');
    await second.recording.handle(open);
    assert.equal(second.asked.at(-1)?.command, 'record-start');
});
