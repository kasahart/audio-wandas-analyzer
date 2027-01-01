import { fillTemplate, type UiStrings } from '../i18n/strings';
import type { Author, Verdict } from './findings';

/** A finding of the comparison on screen, for what is written out of it. */
export interface ComparedFinding { text: string; author: Author | null; writtenAt: string | null; verdict: Verdict | null; reason: string; /** The recording it is about. */ recording: string; /** That recording or the base is another than when it was written. */ changed: boolean }

/** Who wrote a finding, in words; empty where nothing is said of it. */
export function authorWords(strings: Pick<UiStrings, 'findingByPerson' | 'findingByProgram' | 'findingBy' | 'findingNoName'>, author: Author | null): string {
    if (!author) return '';
    const words = author.kind === 'person' ? strings.findingByPerson : author.kind === 'program' ? strings.findingByProgram : strings.findingBy;
    return fillTemplate(words, { name: author.name || strings.findingNoName });
}
