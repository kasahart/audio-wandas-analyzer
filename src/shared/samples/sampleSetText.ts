import type { SampleSetId } from './sampleSet';

/** The words a sample set is offered with. */
export interface SampleSetText {
    tag: string; title: string; text: string;
    /** What the set shows once opened from the samples, and which control set it (the one-line note). */
    look: string;
}

type Key = 'Start' | 'Inspect' | 'Designs' | 'RunUp' | 'Shaker' | 'Monitor';
const KEY: Record<SampleSetId, Key> = { start: 'Start', inspect: 'Inspect', designs: 'Designs', 'run-up': 'RunUp', shaker: 'Shaker', monitor: 'Monitor' };
export type SampleSetStrings = { [K in `sample${Key}${'Tag' | 'Title' | 'Text' | 'Look'}`]: string };

/** Who set `id` is for, what it is and what it holds, in the strings' language. */
export function sampleSetText(id: SampleSetId, strings: SampleSetStrings): SampleSetText {
    const key = KEY[id];
    return { tag: strings[`sample${key}Tag`], title: strings[`sample${key}Title`], text: strings[`sample${key}Text`], look: strings[`sample${key}Look`] };
}
