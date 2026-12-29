/**
 * The display rules as the tests read them: docs/display-rules.md says each in short, and docs/display-rules/R01.md and
 * the files beside it hold a rule's details, screen by screen, with every test that checks it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const docs = path.resolve(__dirname, '..', '..', '..', 'docs');

export interface DisplayRule {
    /** "R1". */
    id: string;
    /** The rule's section of docs/display-rules.md. */
    short: string;
    /** Its own file. */
    details: string;
}

export const detailsFile = (id: string): string => `docs/display-rules/R${id.slice(1).padStart(2, '0')}.md`;

export function displayRules(): DisplayRule[] {
    const sections = readFileSync(path.join(docs, 'display-rules.md'), 'utf8').split(/^(?=## R\d+ )/m).slice(1);
    return sections.map(short => {
        const id = /^## (R\d+) /.exec(short)![1];
        return { id, short, details: readFileSync(path.join(docs, '..', detailsFile(id)), 'utf8') };
    });
}
