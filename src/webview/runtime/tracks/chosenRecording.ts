/**
 * The recording chosen: one for every arrangement. A row picked in the table (or its tile), a track pressed or focused, a
 * comparison shown by its number each choose it, and the others follow: the table's picked row, the mark on its track,
 * the comparison shown where it holds one of the roles Compare 1–3.
 */
export interface ChosenRecording {
    file(this: void): string | null;
    /** `line`: the row of the recording picked, where it is a channel of it. */
    choose(this: void, filePath: string, from: 'entry' | 'tracks' | 'compare' | 'bar', line?: string): void;
    /** Another folder, or the list cleared: what was chosen was of the recordings before. */
    forget(): void;
    /** The chosen recording's track says so (a bar at its header's edge), whenever the rows are written again. */
    mark(): void;
    /** The table's picked row changed (it says so by being drawn again): its recording is the one chosen. */
    followTable(): void;
}

export function createChosenRecording(deps: {
    document: Document;
    table: { pickedFile(): string | null; pickFile(filePath: string, line?: string): void };
    showCompared(filePath: string, line?: string): void;
    /** The table's row was picked by hand there: the trend's lists show its recording as picked. */
    pickedInTable(filePath: string): void;
    /** A recording was chosen, another or the same again. */
    chose(filePath: string): void;
    /** Another recording may be the chosen one: what names it is written again. */
    marked(): void;
}): ChosenRecording {
    let file: string | null = null, tablePick: string | null = null;
    function mark(): void {
        deps.document.querySelectorAll<HTMLElement>('.track-row[data-file-path]').forEach(row => {
            const on = row.dataset.filePath === file;
            if (row.classList.contains('is-chosen') === on) return;
            row.classList.toggle('is-chosen', on);
            if (on) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
        });
        deps.marked();
    }
    function choose(filePath: string, from: 'entry' | 'tracks' | 'compare' | 'bar', line?: string): void {
        deps.chose(filePath);
        // (Another channel of the recording already chosen: its role's chip names the row.)
        if (filePath === file) {
            if (line) { deps.showCompared(filePath, line); deps.table.pickFile(filePath, line); }
            return;
        }
        file = filePath;
        // (The one compared now first: the table is drawn as the row is picked, and marks it.)
        if (from !== 'compare') deps.showCompared(filePath, line);
        if (from !== 'entry') deps.table.pickFile(filePath, line);
        mark();
    }
    return {
        file: () => file, choose, mark,
        forget() { file = null; tablePick = null; },
        followTable() {
            const pick = deps.table.pickedFile();
            if (pick === tablePick) return;
            tablePick = pick;
            if (!pick) return;
            deps.pickedInTable(pick);
            choose(pick, 'entry');
        },
    };
}
