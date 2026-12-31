export interface SampleNote {
    /** The words of the line; null takes it off. `tour`: they say the next thing to do, under the step's own label, with or without the way to the finished comparison. */
    show(this: void, text: string | null, tour?: { label: string; answer: boolean }): void;
}

/** The one line on a sample set just opened, what it shows or what to do next: until its ✕, another set or folder, or a reload. `label`: the one it has where it says what the set shows. */
export function createSampleNote(document: Document, label = ''): SampleNote {
    let token = 0;
    const view = document.defaultView;
    let observed: HTMLElement | null = null;
    /** The table over the window starts under the line (--sample-note-height), as it starts under the row at the top. */
    function measure(): void {
        const box = document.getElementById('sample-note');
        if (!box) return;
        // (The line is written into the page after this is made.)
        if (box !== observed && view && typeof view.ResizeObserver === 'function') { new view.ResizeObserver(measure).observe(box); observed = box; }
        document.documentElement.style.setProperty('--sample-note-height', `${box.hidden ? 0 : box.getBoundingClientRect().height}px`);
    }
    function show(text: string | null, tour?: { label: string; answer: boolean }): void {
        const note = document.getElementById('sample-note');
        const line = note?.querySelector('.sample-note-text');
        if (!note || !line) return;
        const answer = note.querySelector<HTMLElement>('[data-action="sample-answer"]'), head = note.querySelector('.sample-note-label');
        const goes = text === null ? note : tour?.answer ? null : answer;
        // Its ✕ or its button pressed from the keyboard: the focus goes to the row at the top, not lost with what goes.
        if (goes?.contains(document.activeElement)) {
            const button = Array.from(document.querySelectorAll<HTMLButtonElement>('#selection-toolbar button:not(:disabled), #toolbar button:not(:disabled)')).find(item => item.offsetParent !== null);
            button?.focus();
        }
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
    return { show };
}
