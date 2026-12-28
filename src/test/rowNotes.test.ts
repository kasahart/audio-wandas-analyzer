import assert from 'node:assert/strict';
import test from 'node:test';
import { createRowNotes, type StoredNotes } from '../webview/runtime/entry/rowNotes';

const rule = 'Rule: a memo or a row left out is never lost because its file is not in the folder now. Fix: src/webview/runtime/entry/rowNotes.ts';
const typed = (): StoredNotes => ({ memo: [['/d/a.wav#ch2', 'loud'], ['/d/b.wav', 'x']], excluded: ['/d/b.wav', '/d/a.wav'] });

test('notes on a file that is not there are stored and not shown, and are back when the file comes', () => {
    const notes = createRowNotes();
    notes.restore(typed(), new Set(['/d/a.wav']));
    assert.deepEqual([...notes.memo], [['/d/a.wav#ch2', 'loud']], 'whichever of the file\'s channels the memo is on');
    assert.deepEqual([...notes.excluded], ['/d/a.wav']);
    assert.deepEqual(notes.stored(), { memo: [['/d/a.wav#ch2', 'loud'], ['/d/b.wav', 'x']], excluded: ['/d/a.wav', '/d/b.wav'] }, rule);
    notes.filesCame(['/d/b.wav']);
    assert.equal(notes.memo.get('/d/b.wav'), 'x', rule);
    assert.ok(notes.excluded.has('/d/b.wav'), rule);
    assert.deepEqual(notes.stored(), { memo: [['/d/a.wav#ch2', 'loud'], ['/d/b.wav', 'x']], excluded: ['/d/a.wav', '/d/b.wav'] }, 'each once');
});

test('another folder begins without the notes of the one before, those set aside among them', () => {
    const notes = createRowNotes();
    notes.restore(typed(), new Set(['/d/a.wav']));
    notes.clear();
    notes.filesCame(['/d/b.wav']);
    assert.deepEqual(notes.stored(), { memo: [], excluded: [] });
});

test('a note follows its row to its channel; a row that is no more keeps its memo alone', () => {
    const notes = createRowNotes();
    notes.restore({ memo: [['/d/a.wav', 'loud'], ['/d/b.wav#ch2', 'x']], excluded: ['/d/a.wav', '/d/b.wav#ch2'] }, new Set(['/d/a.wav', '/d/b.wav']));
    notes.settle(key => (key === '/d/a.wav' ? '/d/a.wav#ch1' : null));
    assert.deepEqual(notes.stored(), { memo: [['/d/b.wav#ch2', 'x'], ['/d/a.wav#ch1', 'loud']], excluded: ['/d/a.wav#ch1'] });
});
