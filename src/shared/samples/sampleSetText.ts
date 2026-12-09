import type { SampleSetId } from './sampleSet';

/** The words a sample set is offered with. */
export interface SampleSetText { tag: string; title: string; text: string }

type Key = 'Start' | 'Inspect' | 'RunUp' | 'Shaker' | 'Monitor';
const KEY: Record<SampleSetId, Key> = { start: 'Start', inspect: 'Inspect', 'run-up': 'RunUp', shaker: 'Shaker', monitor: 'Monitor' };
export type SampleSetStrings = { [K in `sample${Key}${'Tag' | 'Title' | 'Text'}`]: string };

/** Who set `id` is for, what it is and what it holds, in the strings' language. */
export function sampleSetText(id: SampleSetId, strings: SampleSetStrings): SampleSetText {
    const key = KEY[id];
    return { tag: strings[`sample${key}Tag`], title: strings[`sample${key}Title`], text: strings[`sample${key}Text`] };
}
