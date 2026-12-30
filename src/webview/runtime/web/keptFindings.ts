/**
 * The findings file of the folder opened in the Web version (#1412). A browser cannot write the folder: the verdicts are
 * kept in the browser, by the folder they are of, and the file with them in it is the person's to save.
 */
import { FINDINGS_MOST_BYTES, notOvertaken, readFindings, withVerdicts, type DatedVerdict } from '../../../shared/findings/findings';
import type { FindingsPorts } from '../../../shared/findings/findingsMessages';
import { readBytes } from './staticSources';

const KEPT_KEY = 'awa.findings.v1';

interface Store { read(key: string): Promise<unknown>; write(key: string, value: unknown): Promise<void> }

const isKept = (value: unknown): value is DatedVerdict => { const item = value as Partial<DatedVerdict> | null; return typeof item?.id === 'string' && typeof item.text === 'string' && typeof item.at === 'string' && typeof item.reason === 'string'; };

export function createKeptFindings(store: Store, changed: string): { ports: FindingsPorts; /** The file the folder opened now has. */ opened(file: File | null): void } {
    let opened: File | null = null;
    const keptOf = async (rootPath: string): Promise<DatedVerdict[]> => { const kept = await store.read(`${KEPT_KEY}:${rootPath}`); return Array.isArray(kept) ? kept.filter(isKept) : []; };
    return {
        opened(file) { opened = file; },
        ports: {
            verdictsGo: 'kept',
            async read(rootPath) {
                if (!opened) return null;
                if (opened.size > FINDINGS_MOST_BYTES) throw new Error(`${opened.name}: ${opened.size} bytes`);
                const file = new TextDecoder().decode(await readBytes(opened, changed));
                return withVerdicts(file, notOvertaken(file, await keptOf(rootPath))) ?? file;
            },
            async write(rootPath, file) {
                const read = readFindings(file);
                if ('fault' in read) return;
                const before = new Map((await keptOf(rootPath)).map(item => [item.id, item])), at = new Date().toISOString();
                const kept = read.findings.flatMap(({ id, text, verdict, reason }): DatedVerdict[] => {
                    const was = before.get(id);
                    if (was && was.text === text && was.verdict === verdict && was.reason === reason) return [was];
                    return verdict || reason || was ? [{ id, text, verdict, reason, at }] : [];
                });
                await store.write(`${KEPT_KEY}:${rootPath}`, kept);
            },
        },
    };
}
