/**
 * The name every screen writes for a recording (docs/design-spec.md, D21): its file name, and, where another opened
 * recording has the same file name, its folder before it: "line-A / fan-01.wav". Folders further up are added until
 * the recordings of that name read apart. Decided over every opened recording, before any filter, so a recording's
 * name does not change while a list is narrowed.
 */

/** What stands between a folder and the name (a file's own name holds no slash). */
export const FOLDER_JOIN = ' / ';

/** The browser build lists its files under this folder, which the user never named. */
const LISTED_UNDER = /^\/sources\//;

const segments = (path: string): string[] => path.replaceAll('\\', '/').replace(LISTED_UNDER, '').split('/').filter(Boolean);

/** The names that need a folder, by path; a path not in the map is written by its file name alone. */
export function recordingTitles(filePaths: readonly string[]): ReadonlyMap<string, string> {
    const sameName = new Map<string, Map<string, string[]>>();
    for (const path of filePaths) {
        const parts = segments(path);
        const name = parts.at(-1) ?? path;
        const group = sameName.get(name) ?? new Map<string, string[]>();
        sameName.set(name, group.set(path, parts));
    }
    const titles = new Map<string, string>();
    for (const group of sameName.values()) {
        if (group.size < 2) continue;
        const deepest = Math.max(...Array.from(group.values(), parts => parts.length));
        const written = (parts: string[], folders: number): string => parts.slice(-1 - folders).join(FOLDER_JOIN);
        let folders = 1;
        while (folders < deepest - 1 && new Set(Array.from(group.values(), parts => written(parts, folders))).size < group.size) folders++;
        for (const [path, parts] of group) titles.set(path, written(parts, folders));
    }
    return titles;
}
