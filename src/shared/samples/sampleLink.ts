import type { SampleSetId } from './sampleSet';

/**
 * The names a link to the browser version opens a sample set by (`?sample=inspect`, #1490). Articles and papers carry
 * these links, so a name stays once it is here: a set that gets another id keeps its old name beside the new one.
 */
const SAMPLE_LINKS: ReadonlyArray<readonly [name: string, set: SampleSetId]> = [
    ['inspect', 'inspect'],
    ['start', 'start'],
    ['designs', 'designs'],
    ['run-up', 'run-up'],
    ['shaker', 'shaker'],
];

export const sampleLinkNames = (): string[] => SAMPLE_LINKS.map(([name]) => name);

/** The longest name repeated to the user when no sample has it. */
const NAME_SHOWN = 40;

/** What the query of the page's address asks for: a sample set, a name no set has, or nothing. */
export function linkedSample(search: string): { set: SampleSetId } | { unknown: string } | undefined {
    const name = new URLSearchParams(search).get('sample')?.trim();
    if (!name) return undefined;
    const set = SAMPLE_LINKS.find(link => link[0] === name)?.[1];
    return set ? { set } : { unknown: name.length > NAME_SHOWN ? `${name.slice(0, NAME_SHOWN)}…` : name };
}
