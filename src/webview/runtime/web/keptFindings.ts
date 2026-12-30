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
    /** The files by the folder they lie in: a verdict still being kept goes to its own, whatever folder is opened meanwhile. */
    const files = new Map<string, File>();
    /** The folder whose findings are shown: the last opened that has some. */
    let shown = '';
    const keptOf = async (key: string): Promise<DatedVerdict[]> => { const kept = await store.read(key); return Array.isArray(kept) ? kept.filter(isKept) : []; };
    return {
        opened(file, of = '') {
            if (!of) files.clear();
            if (file) files.set(of, file); else files.delete(of);
            if (of && !file && of !== shown) return false;
            shown = file ? of : '';
            return true;
        },
        ports: {
            verdictsGo: 'kept',
            folder: () => shown || undefined,
            async read(_rootPath, folder) {
                const opened = files.get(folder);
                if (!opened) return null;
                if (opened.size > FINDINGS_MOST_BYTES) throw new Error(`${opened.name}: ${opened.size} bytes`);
                const file = new TextDecoder().decode(await readBytes(opened, changed));
                return withVerdicts(file, notOvertaken(file, await keptOf(`${KEPT_KEY}:${folder}`))) ?? file;
            },
            async write(_rootPath, file, folder) {
                const read = readFindings(file), opened = files.get(folder), key = `${KEPT_KEY}:${folder}`;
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
