export interface SampleNote {
    /** The words of the line; null takes it off. */
    show(this: void, text: string | null): void;
}

/** The one line on what a sample set just opened shows: until its ✕, another set or folder, or a reload. */
export function createSampleNote(document: Document): SampleNote {
    let token = 0;
    function show(text: string | null): void {
        const note = document.getElementById('sample-note');
        const line = note?.querySelector('.sample-note-text');
        if (!note || !line) return;
        if (text === null) {
            // Its ✕ pressed from the keyboard: the focus goes to the toolbar, not lost with the line.
            if (note.contains(document.activeElement)) {
                const button = Array.from(document.querySelectorAll<HTMLButtonElement>('#toolbar button:not(:disabled)')).find(item => item.offsetParent !== null);
                button?.focus();
            }
            token += 1;
            note.hidden = true;
            line.textContent = '';
            return;
        }
        // Shown first and filled on the next frame, so a screen reader announces the line as it changes.
        // Two frames: the first lets the line be in the page (no longer hidden), the second gives it its words; a newer
        // call in between wins.
        const mine = ++token;
        note.hidden = false;
        line.textContent = '';
        requestAnimationFrame(() => requestAnimationFrame(() => { if (mine === token && !note.hidden) line.textContent = text; }));
    }
    return { show };
}
