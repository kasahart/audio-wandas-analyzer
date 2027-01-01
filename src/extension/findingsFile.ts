import { promises as fs } from 'node:fs';
import path from 'node:path';
import { FINDINGS_MOST_BYTES, FINDINGS_NAME } from '../shared/findings/findings';
import type { FindingsPorts } from '../shared/findings/findingsMessages';

/** The findings file beside the recordings of the folder a panel has open; `opened`: that folder (no other is read or written). */
export function findingsFile(opened: () => string | undefined): FindingsPorts {
    const fileOf = (rootPath: string): string | null => (rootPath && rootPath === opened() ? path.join(rootPath, FINDINGS_NAME) : null);
    return {
        verdictsGo: 'file',
        async read(rootPath) {
            const file = fileOf(rootPath);
            if (!file) return null;
            try {
                const { size } = await fs.stat(file);
                if (size > FINDINGS_MOST_BYTES) throw new Error(`${FINDINGS_NAME}: ${size} bytes`);
                return await fs.readFile(file, 'utf8');
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
                throw error;
            }
        },
        async write(rootPath, text) {
            const file = fileOf(rootPath);
            if (!file) throw new Error(`${FINDINGS_NAME}: ${rootPath}`);
            // Written whole or not at all; a link to a file elsewhere stays a link.
            // (None yet: the first finding written on the page makes it.)
            const target = await fs.realpath(file).catch((error: unknown) => { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return file; throw error; }), temporary = `${target}.${process.pid}.tmp`;
            try {
                await fs.writeFile(temporary, text);
                await fs.rename(temporary, target);
            } catch (error) {
                await fs.rm(temporary, { force: true });
                throw error;
            }
        },
    };
}
