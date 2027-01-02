import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { linkedSample, sampleLinkNames } from '../shared/samples/sampleLink';
import { sampleSetsFor } from '../shared/samples/sampleSet';

/** Published: these stand in articles. Add to the list, take nothing off. */
const PUBLISHED = ['inspect', 'start', 'designs', 'run-up', 'shaker'];

test('a published link to a sample keeps opening one (#1490)', () => {
    const offered = sampleSetsFor('browser').map(set => set.id);
    for (const name of PUBLISHED) {
        const linked = linkedSample(`?sample=${name}`);
        assert.ok(linked && 'set' in linked && offered.includes(linked.set),
            `?sample=${name} opens no sample of the browser version. Rule: a published link keeps working (see README.md, "Pick a sample and try"). Fix: src/shared/samples/sampleLink.ts SAMPLE_LINKS: keep the old name beside the new one`);
    }
    assert.deepEqual(sampleLinkNames().filter(name => !PUBLISHED.includes(name)), [], 'Rule: a link once published is never lost (see README.md, "Pick a sample and try"). Fix: add the new name to PUBLISHED here');
});

test('every sample of the browser version has a link, and both READMEs list it (#1490)', () => {
    for (const { id } of sampleSetsFor('browser')) {
        const names = sampleLinkNames().filter(name => { const linked = linkedSample(`?sample=${name}`); return linked && 'set' in linked && linked.set === id; });
        assert.ok(names.length, `No link opens ${id}. Rule: every sample can be linked to (see README.md, "Pick a sample and try"). Fix: src/shared/samples/sampleLink.ts`);
        for (const readme of ['README.md', 'README.ja.md']) {
            const text = readFileSync(join(process.cwd(), readme), 'utf8');
            assert.ok(names.some(name => text.includes(`https://kasahart.github.io/audio-wandas-analyzer/?sample=${name})`)), `${readme} does not link ${id}. Rule: every sample's link is listed (see README.md, "Pick a sample and try"). Fix: its table of samples`);
        }
    }
});

test('a link without a sample asks for nothing; an unknown name is given back, cut short', () => {
    for (const search of ['', '?', '?sample=', '?sample=%20', '?utm_source=x']) assert.equal(linkedSample(search), undefined);
    assert.deepEqual(linkedSample('?utm_source=x&sample=designs'), { set: 'designs' });
    // VS Code's own set, an object's own name, and one that is only nearly right.
    for (const name of ['monitor', 'constructor', 'Designs']) assert.deepEqual(linkedSample(`?sample=${name}`), { unknown: name });
    assert.deepEqual(linkedSample(`?sample=${'x'.repeat(500)}`), { unknown: `${'x'.repeat(40)}…` });
});
