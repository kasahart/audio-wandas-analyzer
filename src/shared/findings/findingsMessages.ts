import type { FindingNote, FindingVerdict } from './findings';
import { AUTHOR_MOST, isBelow, TEXT_MOST, VERDICTS, withNote, withVerdicts } from './findings';

/** Host → webview, once a folder is opened: its findings file as it is now (null: it has none), the folder that file lies in (its recordings are named below it), and where a verdict goes: into that file, or kept by the page's host and handed over by the person (`kept`: a browser cannot write a folder). */
export interface FindingsMessage { type: 'findings'; file: string | null; folder: string; verdictsGo: 'file' | 'kept' }

/** Webview → host: a verdict on one finding of the folder opened. */
export interface FindingVerdictMessage { type: 'finding-verdict'; requestId: string; rootPath: string; /** The folder its findings file lies in, as the `findings` message said it. */ folder: string; given: FindingVerdict }

/** Webview → host: a finding written, changed or taken away on the page (#1531). Answered as a verdict is. */
export interface FindingNoteMessage { type: 'finding-note'; requestId: string; rootPath: string; folder: string; note: FindingNote }

/** Host → webview: the file as it is now with the verdict or the note in it, or why it is not. */
export type FindingVerdictResultMessage = { type: 'finding-verdict-result'; requestId: string } & ({ file: string } | { error: string });

export interface FindingsPorts {
    verdictsGo: FindingsMessage['verdictsGo'];
    /** The findings file of that folder; null: it has none. One that is there and cannot be read throws. */
    read(rootPath: string, folder: string): Promise<string | null>;
    write(rootPath: string, file: string, folder: string): Promise<void>;
    /** The folder the file lies in, where a list of several folders is open; else the opened folder itself. */
    folder?(): string | undefined;
}

export function isFindingVerdictMessage(value: unknown): value is FindingVerdictMessage {
    const message = value as Partial<FindingVerdictMessage> | null, given = message?.given;
    return message?.type === 'finding-verdict' && typeof message.requestId === 'string' && typeof message.rootPath === 'string' && typeof message.folder === 'string'
        && !!given && typeof given.id === 'string' && typeof given.text === 'string' && typeof given.reason === 'string' && given.reason.length <= 2000
        && (given.verdict === null || VERDICTS.includes(given.verdict));
}

const isText = (value: unknown, most = TEXT_MOST): value is string => typeof value === 'string' && value.length <= most;
const isTextOrNone = (value: unknown): boolean => value === null || isText(value);

export function isFindingNoteMessage(value: unknown): value is FindingNoteMessage {
    const message = value as Partial<FindingNoteMessage> | null, note = message?.note;
    return message?.type === 'finding-note' && typeof message.requestId === 'string' && typeof message.rootPath === 'string' && typeof message.folder === 'string'
        && !!note && isText(note.id) && note.id !== '' && note.text !== '' && isTextOrNone(note.text) && isTextOrNone(note.was) && isText(note.author, AUTHOR_MOST)
        && isBelow(note.recording) && isBelow(note.base) && isTextOrNone(note.recordingContent) && isTextOrNone(note.baseContent)
        && (note.recipe === null || (typeof note.recipe === 'object' && !Array.isArray(note.recipe)));
}

export async function openFindings(ports: FindingsPorts, rootPath: string): Promise<FindingsMessage> {
    // (One that is there and cannot be read is no list, and the page says so: not JSON.)
    const folder = ports.folder?.() ?? rootPath;
    return { type: 'findings', file: await ports.read(rootPath, folder).catch(() => ''), folder, verdictsGo: ports.verdictsGo };
}

/** Writes verdicts and notes one after another, each into the file as it is then: a program may have added findings meanwhile. */
export function createVerdictWriter(ports: FindingsPorts, gone: () => string, now: () => string = () => new Date().toISOString()): (message: FindingVerdictMessage | FindingNoteMessage) => Promise<string> {
    let last: Promise<unknown> = Promise.resolve();
    return message => {
        const next = last.then(async () => {
            const before = await ports.read(message.rootPath, message.folder);
            const file = message.type === 'finding-note' ? withNote(before, message.note, now()) : before === null ? null : withVerdicts(before, [{ ...message.given, at: now() }]);
            if (file === null) throw new Error(gone());
            await ports.write(message.rootPath, file, message.folder);
            return file;
        });
        last = next.catch(() => undefined);
        return next;
    };
}
