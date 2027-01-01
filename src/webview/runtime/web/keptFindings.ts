/**
 * The findings file of the folder opened in the Web version (#1412). A browser cannot write the folder: the verdicts, and
 * the findings written on the page (#1531), are kept in the browser, by the folder they are of, and the file with them in
 * it is the person's to save.
 */
import { FINDINGS_MOST_BYTES, notesApart, notOvertaken, readFindings, withKeptNotes, withVerdicts, type DatedVerdict, type KeptNote } from '../../../shared/findings/findings';
import type { FindingsPorts } from '../../../shared/findings/findingsMessages';
import { readBytes } from './staticSources';

const KEPT_KEY = 'awa.findings.v1', NOTES_KEY = 'awa.findings.notes.v1';

interface Store { read(key: string): Promise<unknown>; write(key: string, value: unknown): Promise<void> }

const isKept = (value: unknown): value is DatedVerdict => { const item = value as Partial<DatedVerdict> | null; return typeof item?.id === 'string' && typeof item.text === 'string' && typeof item.at === 'string' && typeof item.reason === 'string'; };

const isKeptNote = (value: unknown): value is KeptNote => { const note = value as Partial<KeptNote> | null; return typeof note?.id === 'string' && typeof note.at === 'string' && (note.item === null || (typeof note.item === 'object' && !Array.isArray(note.item))); };

export function createKeptFindings(store: Store, changed: string): { ports: FindingsPorts; /** The file a folder just opened has, and that folder as it is listed (one without a file leaves another folder's findings as they are); no folder: the list is cleared. Returns whether the findings are others now. */ opened(file: File | null, folder?: string): boolean } {
    /** The files by the folder they lie in: a verdict still being kept goes to its own, whatever folder is opened meanwhile. */
    const files = new Map<string, File>();
    /** The folder whose findings are shown: the last opened that has some. */
    let shown = '';
    const keptOf = async (key: string): Promise<DatedVerdict[]> => { const kept = await store.read(key); return Array.isArray(kept) ? kept.filter(isKept) : []; };
    const notesOf = async (folder: string): Promise<KeptNote[]> => { const kept = await store.read(`${NOTES_KEY}:${folder}`); return Array.isArray(kept) ? kept.filter(isKeptNote) : []; };
    /** The folder's own file as it is now; null: it has none. */
    async function ownOf(folder: string): Promise<string | null> {
        const opened = files.get(folder);
        if (!opened) return null;
        if (opened.size > FINDINGS_MOST_BYTES) throw new Error(`${opened.name}: ${opened.size} bytes`);
        return new TextDecoder().decode(await readBytes(opened, changed));
    }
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
                const file = withKeptNotes(await ownOf(folder), await notesOf(folder));
                if (file === null) return null;
                return withVerdicts(file, notOvertaken(file, await keptOf(`${KEPT_KEY}:${folder}`))) ?? file;
            },
            async write(_rootPath, file, folder) {
                const read = readFindings(file), ownFile = await ownOf(folder), key = `${KEPT_KEY}:${folder}`;
                if ('fault' in read) return;
                // Kept is what the file itself does not say: a verdict of its own taken back too, and never one it gave.
                const own = readFindings(ownFile ?? '');
                const inFile = new Map('fault' in own ? [] : own.findings.map(item => [item.id, item]));
                const before = new Map((await keptOf(key)).map(item => [item.id, item])), at = new Date().toISOString();
                // (A note taken away keeps the time it was.)
                const gone = new Map((await notesOf(folder)).filter(note => !note.item).map(note => [note.id, note]));
                await store.write(`${NOTES_KEY}:${folder}`, notesApart(ownFile, file, at).map(note => (note.item ? note : gone.get(note.id) ?? note)));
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
