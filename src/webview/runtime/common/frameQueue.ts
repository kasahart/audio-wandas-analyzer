/**
 * What the next frame draws: everything, or only what follows the cursor (a playback frame where nothing else moved).
 * Repainting every axis, the ruler and the rest each playback frame kept the main thread busy.
 */
export interface FrameQueue {
    all(this: void): void;
    cursor(this: void): void;
    ask(this: void, kind: 'all' | 'cursor'): void;
}

export function createFrameQueue(request: (run: () => void) => unknown, draw: { all(): void; cursor(): void }): FrameQueue {
    let next: 'all' | 'cursor' | null = null;
    function ask(kind: 'all' | 'cursor'): void {
        const queued = next !== null;
        if (next !== 'all') next = kind;
        if (queued) return;
        request(() => {
            const due = next;
            next = null;
            if (due === 'cursor') draw.cursor(); else draw.all();
        });
    }
    return { ask, all: () => ask('all'), cursor: () => ask('cursor') };
}
