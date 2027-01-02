export interface SampleNote {
    /** The words of the line; null takes it off. `tour`: they say the next thing to do, under the step's own label, with or without the way to the finished comparison. */
    show(this: void, text: string | null, tour?: { label: string; answer: boolean }): void;
    /** The line above it, on files that were asked for and are no tracks; null takes it off. */
    leftOut(this: void, text: string | null): void;
}

/** The one line on a sample set just opened, what it shows or what to do next: until its ✕, another set or folder, or a reload. `label`: the one it has where it says what the set shows. */
export function createSampleNote(document: Document, label = ''): SampleNote {
    let token = 0;
    const view = document.defaultView;
    const observed = new Set<HTMLElement>();
    /** The table over the window starts under the line (--sample-note-height), as it starts under the row at the top. */
    function measure(): void {
        const boxes = ['left-out-note', 'sample-note'].map(id => document.getElementById(id)).filter(box => box !== null);
        // (The lines are written into the page after this is made.)
        for (const box of boxes) if (!observed.has(box) && view && typeof view.ResizeObserver === 'function') { new view.ResizeObserver(measure).observe(box); observed.add(box); }
        if (boxes.length) document.documentElement.style.setProperty('--sample-note-height', `${boxes.reduce((sum, box) => sum + (box.hidden ? 0 : box.getBoundingClientRect().height), 0)}px`);
    }
    /** What goes was pressed from the keyboard: the focus goes to the row at the top, not lost with it. */
    function handFocus(goes: HTMLElement | null): void {
        if (!goes?.contains(document.activeElement)) return;
        Array.from(document.querySelectorAll<HTMLButtonElement>('#selection-toolbar button:not(:disabled), #toolbar button:not(:disabled)')).find(item => item.offsetParent !== null)?.focus();
    }
    function leftOut(text: string | null): void {
        const note = document.getElementById('left-out-note'), line = note?.firstElementChild;
        if (!note || !line) return;
        if (text === null) handFocus(note);
        note.hidden = text === null;
        line.textContent = text ?? '';
        measure();
    }
    function show(text: string | null, tour?: { label: string; answer: boolean }): void {
        const note = document.getElementById('sample-note');
        const line = note?.querySelector('.sample-note-text');
        if (!note || !line) return;
        const answer = note.querySelector<HTMLElement>('[data-action="sample-answer"]'), head = note.querySelector('.sample-note-label');
        const goes = text === null ? note : tour?.answer ? null : answer;
        handFocus(goes);
        if (text === null) {
            token += 1;
            note.hidden = true;
            line.textContent = '';
            measure();
            return;
        }
        if (answer) answer.hidden = !tour?.answer;
        if (head) head.textContent = tour?.label ?? label;
        note.classList.toggle('is-tour', !!tour);
        const mine = ++token;
        // (The next step's words take the place of the last one's: a screen reader announces the change.)
        if (!note.hidden && line.textContent) { line.textContent = text; measure(); return; }
        // Shown first and filled on the next frame, so a screen reader announces the line as it changes.
        // Two frames: the first lets the line be in the page (no longer hidden), the second gives it its words; a newer
        // call in between wins.
        note.hidden = false;
        line.textContent = '';
        measure();
        requestAnimationFrame(() => requestAnimationFrame(() => { if (mine === token && !note.hidden) { line.textContent = text; measure(); } }));
    }
    return { show, leftOut };
}
