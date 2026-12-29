import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { AUDIO_HEAD_BYTES, channelsFromHeader } from '../shared/analysis/audioHeader';

const FIX = 'Fix: src/shared/analysis/csvSignal.ts probeCsv';
const probe = (text: string) => channelsFromHeader(new TextEncoder().encode(text).subarray(0, AUDIO_HEAD_BYTES), '/d/x.csv');
const signal = (rows: number, rate: number, time = (at: number): string => String(at / rate)): string =>
    ['time,x,y', ...Array.from({ length: rows }, (_, at) => `${time(at)},${Math.sin(at).toFixed(4)},-1.5e-3`)].join('\n') + '\n';

test('a CSV of evenly spaced times and numbers is a recording: a channel a column, its rate and length where they are known', () => {
    assert.deepEqual(probe(signal(100, 1000)), { channels: 2, sampleRate: 1000, durationS: 0.1 }, FIX);
    // More than what is read: the last line is cut there, and the length is not known.
    assert.deepEqual(probe(signal(20_000, 48_000)), { channels: 2, sampleRate: 48_000 }, FIX);
    assert.deepEqual(probe('﻿"t [s]","acc"\r\n"0","1"\r\n"0.5","2"\r\n'), { channels: 1, sampleRate: 2, durationS: 1 }, 'quoted, with a BOM, as a spreadsheet writes it');
    assert.deepEqual(probe('t,a,b\n10,1,\n11,,NaN\n12,2,3\n'), { channels: 2, sampleRate: 1, durationS: 3 }, 'a sample missing here and there, times that do not start at 0');
    assert.deepEqual(probe('time,"mic, left","5"" pipe"\n0,1,2\n0.5,3,4\n'), { channels: 2, sampleRate: 2, durationS: 1 }, `a comma or a quote within a quoted name is no further channel. ${FIX}`);
    assert.deepEqual(probe('time,"mic\nleft"\r\n0,1\r\n0.5,2\r\n'), { channels: 1, sampleRate: 2, durationS: 1 }, `a line break within a quoted name begins no row. ${FIX}`);
    for (const none of ['', 'NA', 'N/A', 'null', 'NaN', '#N/A', 'inf', 'NAN', '-INF', '+Infinity', '"NA"']) assert.deepEqual(probe(`time,x\n0,1\n0.5,${none}\n1,3\n`), { channels: 1, sampleRate: 2, durationS: 1.5 }, `${none}: wandas reads it as no value. ${FIX}`);
    for (const word of ['na', 'off']) assert.deepEqual(probe(`time,x\n0,1\n0.5,${word}\n1,3\n`), { table: true }, `${word}: wandas refuses it. ${FIX}`);
});

interface CsvForm { name: string; text?: string; cp932Base64?: string; probe: unknown }

test('a CSV of a logger or of Excel is told a recording in the form the backend reads it in', () => {
    const forms = JSON.parse(readFileSync(path.join(__dirname, '../../src/test/fixtures/csvForms.json'), 'utf8')) as CsvForm[];
    for (const { name, text, cp932Base64, probe: expected } of forms) {
        const bytes = cp932Base64 === undefined ? new TextEncoder().encode(text) : new Uint8Array(Buffer.from(cp932Base64, 'base64'));
        assert.deepEqual(channelsFromHeader(bytes, '/d/x.csv'), expected, `${name}: the same as python-backend/services/csv_source.py makes of it (csvForms.json). ${FIX}`);
    }
});

test('a log slower than a row a second is a table, whichever way it writes the time', () => {
    for (const [first, second] of [['2026-01-01 00:00', '2026-01-01 00:01'], ['23:59:59', '00:00:09'], ['2026-01-01', '2026-01-02'], ['2026-01-01 09:00:00', '2026-01-02 09:00:00'], ['9:00:00 AM', '9:00:00 PM']]) {
        assert.deepEqual(probe(`time,x\n${first},1\n${second},2\n`), { table: true }, FIX);
    }
    assert.deepEqual(probe('time,x\n10:00:00,1\n10:00:01,2\n10:03:00,3\n'), { table: true }, FIX);
    assert.deepEqual(probe('rpm,price\n900,"1,200"\n1000,"1,300"\n5000,"1,400"\n5100,"1,500"\n'), { table: true }, FIX);
    assert.deepEqual(probe('time,x\n2026-01-01 23:59:59.5,1\n2026-01-02 00:00:00,2\n'), { channels: 1 }, FIX);
});

test('times rounded as they were written are still even, and name no rate', () => {
    assert.deepEqual(probe(signal(300, 48_000, at => (at / 48_000).toFixed(6))), { channels: 2 }, FIX);
    assert.deepEqual(probe(signal(300, 48_000, at => (at / 48_000).toFixed(5))), { channels: 2 }, FIX);
    assert.deepEqual(probe(signal(300, 48_000, at => (at / 48_000).toExponential(4))), { channels: 2 }, FIX);
    assert.deepEqual(probe(signal(300, 48_000, at => (at / 48_000).toExponential(18))), { channels: 2, sampleRate: 48_000, durationS: 300 / 48_000 }, `as numpy writes them. ${FIX}`);
});

test('a CSV of values is a table: names, dates, uneven or repeated numbers in the first column, or words in another', () => {
    for (const text of [
        'filename,score\na.wav,0.1\nb.wav,0.4\n',
        'score,rpm\n0.1,900\n0.9,900\n0.2,1200\n',
        'rpm,score\n900,0.1\n900,0.2\n1200,0.4\n',
        'rpm,score\n900,0.1\n1200,0.2\n3000,0.4\n3100,0.4\n',
        'eps,loss\n1e-4,0.8\n1e-3,0.4\n1e-2,0.2\n', 'eps,loss\n1e-3,1\n2e-3,2\n5e-3,3\n1e-2,4\n',
        'time,x\n0,1\n1,na\n2,off\n', 'id,file\n1,a.wav\n2,b.wav\n3,c.wav\n',
        'time\n0\n1\n2\n', 'time,x\n0,1\n', 'time,x\n0,\n1,\n', '',
    ]) assert.deepEqual(probe(text), { table: true }, `${JSON.stringify(text)}. ${FIX}`);
});

test('rows too long for two of them to be read are left for wandas to judge', () => {
    const wide = (cell: string): string => Array.from({ length: 9000 }, () => cell).join(',');
    assert.deepEqual(probe(`t,${wide('ch')}\n0,${wide('0.12345')}\n1,${wide('0.12345')}\n`), { channels: 9000 }, FIX);
});
