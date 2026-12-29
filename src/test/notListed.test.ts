import assert from 'node:assert/strict';
import test from 'node:test';
import { readDatasetCsv } from '../shared/dataset/datasetTable';
import { notListed } from '../webview/runtime/entry/notListed';

test('the attached CSV is left out of the tables not listed only where its name says which one it is', () => {
    const csv = readDatasetCsv(new TextEncoder().encode('filename,score\na.wav,1\n'), 'scores.csv');
    const tables = (listing: string[], attached: typeof csv | null, fromBefore = false): string[] => notListed(listing, { errors: new Map(), isTable: path => path.endsWith('.csv') }, { csv: attached, match: null, fromBefore }).tables;
    const FIX = 'Fix: src/webview/runtime/entry/notListed.ts notListed';
    assert.deepEqual(tables(['/d/a.wav', '/d/scores.csv', '/d/rpm.csv'], null), ['/d/scores.csv', '/d/rpm.csv'], FIX);
    assert.deepEqual(tables(['/d/a.wav', '/d/scores.csv', '/d/rpm.csv'], csv), ['/d/rpm.csv'], FIX);
    assert.deepEqual(tables(['/d/a/scores.csv', '/d/b/scores.csv'], csv), ['/d/a/scores.csv', '/d/b/scores.csv'], `Two of that name: neither goes unsaid. ${FIX}`);
    assert.deepEqual(tables(['/d/a.wav', '/d/scores.csv'], csv, true), ['/d/scores.csv'], `Picked for another folder: this folder's own is not in the table. ${FIX}`);
});
