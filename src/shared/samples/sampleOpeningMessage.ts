import { SAMPLE_SET_IDS, type SampleOpening, type SampleSet, type SampleSetId } from './sampleSet';

/**
 * What a host tells the page once the user opened a sample set from the samples' choice: the tracks to show and what
 * the set shows as it opens (sampleSet.ts SampleOpening), with every recording named by its path on that host.
 * Sent once for that opening; never for a folder opened again, reloaded or restored.
 */
export interface SampleOpeningMessage {
    type: 'sample-opening';
    /** The set opened: the page says in one line what it shows (sampleSetText look). */
    set: SampleSetId;
    tracks: string[];
    spectrum?: true;
    cursorSeconds?: number;
    harmonics?: { filePath: string; nearHz: number };
    reference?: string;
    sortByValue?: 'descending';
    compare?: { basePath: string; comparedPath: string; operation: string };
    /** Groups by the beginning of the recordings' names: names, not paths. */
    groups?: { base: string; compared: string[]; operation: string };
    /** The set opens on its pictures and leads from there (SampleTour): the base, the recordings a sound was added to, the one of them whose sound is low, and the opening "Show the answer" asks for. */
    tour?: { basePath: string; addedPaths: string[]; lowPath?: string; answer: SampleOpeningMessage };
}

/** The message for `set`, its files' names turned into paths by `pathOf` (every set has one: its note at least). */
export function sampleOpeningMessage(set: SampleSet, pathOf: (file: string) => string): SampleOpeningMessage {
    const { tour } = set;
    return {
        ...openingMessage(set.id, set.firstTracks, set.opening, pathOf),
        ...(tour ? { tour: { basePath: pathOf(tour.base), addedPaths: tour.added.map(pathOf), ...(tour.low ? { lowPath: pathOf(tour.low) } : {}), answer: openingMessage(set.id, tour.answer.tracks, tour.answer.opening, pathOf) } } : {}),
    };
}

function openingMessage(set: SampleSetId, tracks: readonly string[], opening: SampleOpening | undefined, pathOf: (file: string) => string): SampleOpeningMessage {
    return {
        type: 'sample-opening',
        set,
        tracks: tracks.map(pathOf),
        ...(opening?.spectrum ? { spectrum: true as const } : {}),
        ...(opening?.cursorSeconds !== undefined ? { cursorSeconds: opening.cursorSeconds } : {}),
        ...(opening?.harmonics ? { harmonics: { filePath: pathOf(opening.harmonics.file), nearHz: opening.harmonics.nearHz } } : {}),
        ...(opening?.reference ? { reference: pathOf(opening.reference) } : {}),
        ...(opening?.sortByValue ? { sortByValue: opening.sortByValue } : {}),
        ...(opening?.compare ? { compare: { basePath: pathOf(opening.compare.base), comparedPath: pathOf(opening.compare.compared), operation: opening.compare.operation } } : {}),
        ...(opening?.groups ? { groups: { ...opening.groups, compared: [...opening.groups.compared] } } : {}),
    };
}

/** Whether `value` is a well-formed SampleOpeningMessage (as a page checks what its host sends). */
export function isSampleOpeningMessage(value: unknown): value is SampleOpeningMessage {
    if (!value || typeof value !== 'object') return false;
    const message = value as Record<string, unknown>;
    const harmonics = message.harmonics as Record<string, unknown> | undefined;
    const compare = message.compare as Record<string, unknown> | undefined;
    const groups = message.groups as Record<string, unknown> | undefined;
    const tour = message.tour as Record<string, unknown> | undefined;
    const finite = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x);
    return message.type === 'sample-opening'
        && (SAMPLE_SET_IDS as readonly unknown[]).includes(message.set)
        && Array.isArray(message.tracks) && message.tracks.every(track => typeof track === 'string')
        && (message.spectrum === undefined || message.spectrum === true)
        && (message.cursorSeconds === undefined || finite(message.cursorSeconds))
        && (harmonics === undefined || (typeof harmonics === 'object' && harmonics !== null && typeof harmonics.filePath === 'string' && finite(harmonics.nearHz)))
        && (message.reference === undefined || typeof message.reference === 'string')
        && (message.sortByValue === undefined || message.sortByValue === 'descending')
        && (compare === undefined || (typeof compare === 'object' && compare !== null
            && typeof compare.basePath === 'string' && typeof compare.comparedPath === 'string' && typeof compare.operation === 'string'))
        && (groups === undefined || (typeof groups === 'object' && groups !== null && typeof groups.base === 'string'
            && Array.isArray(groups.compared) && groups.compared.every(name => typeof name === 'string') && typeof groups.operation === 'string'))
        && (tour === undefined || (typeof tour === 'object' && tour !== null && typeof tour.basePath === 'string'
            && Array.isArray(tour.addedPaths) && tour.addedPaths.every(path => typeof path === 'string') && (tour.lowPath === undefined || typeof tour.lowPath === 'string') && isSampleOpeningMessage(tour.answer)));
}
