import type { DirectoryTreeNode } from '../analysis/analysisTypes';

/** The place in `paths` behind the last of `after`; 0 where none of them is there. */
export const placeAfter = (paths: readonly string[], after: readonly string[]): number => paths.reduce((place, path, at) => (after.includes(path) ? at + 1 : place), 0);

export class OrderedSelection {
    readonly paths: string[] = [];
    private readonly members = new Set<string>();

    has(path: string): boolean { return this.members.has(path); }
    /** Adds `path` at the end, or, with `after`, behind the last of those that is there (first, where none is). */
    add(path: string, after?: readonly string[]): void {
        if (this.members.has(path)) return;
        this.paths.splice(after ? placeAfter(this.paths, after) : this.paths.length, 0, path); this.members.add(path);
    }
    remove(path: string): void {
        const index = this.paths.indexOf(path);
        if (index !== -1) this.paths.splice(index, 1);
        this.members.delete(path);
    }
    clear(): void { this.paths.length = 0; this.members.clear(); }
}

export interface SelectedAudioFilePathDelta {
    addedFilePaths: string[];
    removedFilePaths: string[];
}

export function collectAudioFilePaths(tree: DirectoryTreeNode[]): string[] {
    const filePaths: string[] = [];

    for (const node of tree) {
        if (node.type === 'file' && node.filePath) {
            filePaths.push(node.filePath);
            continue;
        }

        if (node.type === 'directory' && node.children) {
            filePaths.push(...collectAudioFilePaths(node.children));
        }
    }

    return filePaths;
}

/** The selected files the session lists: the folder's, and files added from outside it. */
export function sanitizeSelectedAudioFilePaths(tree: DirectoryTreeNode[], selectedFilePaths: string[], extraFilePaths: readonly string[] = []): string[] {
    const allowed = new Set([...collectAudioFilePaths(tree), ...extraFilePaths]);
    const selection = new OrderedSelection();

    for (const filePath of selectedFilePaths) {
        if (!allowed.has(filePath) || selection.has(filePath)) {
            continue;
        }
        selection.add(filePath);
    }

    return selection.paths;
}

export function diffSelectedAudioFilePaths(
    previousSelectedFilePaths: string[],
    nextSelectedFilePaths: string[],
): SelectedAudioFilePathDelta {
    const previous = new Set(previousSelectedFilePaths);
    const next = new Set(nextSelectedFilePaths);

    return {
        addedFilePaths: nextSelectedFilePaths.filter((filePath) => !previous.has(filePath)),
        removedFilePaths: previousSelectedFilePaths.filter((filePath) => !next.has(filePath)),
    };
}
