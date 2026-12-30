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

export function createKeptFindings(store: Store, changed: string): { ports: FindingsPorts; /** The file a folder just opened has, and that folder as it is listed (one without a file leaves another folder's findings as they are); no folder: the list is cleared. Returns whether the findings are others now. */ opened(file: File | null, folder?: string): boolean } {
    let opened: File | null = null, folder = '';
    // (By the folder of the file, not the list's root: another folder opened beside it changes that.)
    const keyNow = (): string => `${KEPT_KEY}:${folder}`;
    const keptOf = async (key: string): Promise<DatedVerdict[]> => { const kept = await store.read(key); return Array.isArray(kept) ? kept.filter(isKept) : []; };
    return {
        opened(file, of = '') {
            if (of && !file && (!opened || of !== folder)) return false;
            opened = file; folder = of;
            return true;
        },
        ports: {
            verdictsGo: 'kept',
            folder: () => folder || undefined,
            async read() {
                if (!opened) return null;
                const key = keyNow();
                if (opened.size > FINDINGS_MOST_BYTES) throw new Error(`${opened.name}: ${opened.size} bytes`);
                const file = new TextDecoder().decode(await readBytes(opened, changed));
                return withVerdicts(file, notOvertaken(file, await keptOf(key))) ?? file;
            },
            async write(_rootPath, file) {
                const read = readFindings(file), key = keyNow();
                if ('fault' in read || !opened) return;
                // Kept is what the file itself does not say: a verdict of its own taken back too, and never one it gave.
                const own = readFindings(new TextDecoder().decode(await readBytes(opened, changed)));
                const inFile = new Map('fault' in own ? [] : own.findings.map(item => [item.id, item]));
                const before = new Map((await keptOf(key)).map(item => [item.id, item])), at = new Date().toISOString();
                const kept = read.findings.flatMap(({ id, text, verdict, reason }): DatedVerdict[] => {
                    const was = before.get(id);
                    if (was && was.text === text && was.verdict === verdict && was.reason === reason) return [was];
                    const said = inFile.get(id);
                    return verdict !== (said?.verdict ?? null) || reason !== (said?.reason ?? '') ? [{ id, text, verdict, reason, at }] : [];
                });
                await store.write(key, kept);
            },
        },
    };
}
