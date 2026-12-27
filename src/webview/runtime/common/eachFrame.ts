/**
 * Something drawn once a frame of the page for as long as it moves (the line of a sound being played), and not at all
 * otherwise. Returns what starts it: a start while it already runs changes nothing.
 */
export function createEachFrame(page: Pick<Window, 'requestAnimationFrame'> | null, draw: () => boolean): () => void {
    let running = false;
    const step = (): void => {
        running = draw();
        if (running) page?.requestAnimationFrame(step);
    };
    return () => {
        if (running || !page) return;
        running = true;
        page.requestAnimationFrame(step);
    };
}
