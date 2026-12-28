import type { ExportedFile, HostMessenger } from './hostMessaging';
import type { TaskStatusState } from './hintFooter';

export interface FileSaving {
    /** Saves what an export made and says `done` of the name it was saved under ({name}). */
    readonly save: (file: ExportedFile, done: string) => void;
    /** What was saved is said once it is, by the name it was saved under; no place chosen: nothing is said. */
    readonly sayOnceSaved: (saving: Promise<string | null>, done: (saved: string) => string) => void;
}

/** The files the page writes, and what the status line says of each. */
export function createFileSaving(document: Document, messaging: Pick<HostMessenger, 'saveFile'>, taskStatus: (text: string, state: TaskStatusState) => void): FileSaving {
    function sayOnceSaved(saving: Promise<string | null>, done: (saved: string) => string): void {
        saving.then(
            saved => { if (saved === null) taskStatus('', 'none'); else taskStatus(done(saved), 'done'); },
            (error: unknown) => taskStatus(error instanceof Error ? error.message : String(error), 'failed'),
        );
    }
    return {
        save(file, done) { sayOnceSaved(messaging.saveFile(document, file), saved => done.replace('{name}', () => saved)); },
        sayOnceSaved,
    };
}
