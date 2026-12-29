/** The length (s) a sound says it has, for a recording whose header and picture have not said it; `unknown`: the words of the failure. */
export const soundLength = (document: Document, source: string, unknown: string): Promise<number> => new Promise((resolve, reject) => {
    const probe = document.createElement('audio');
    const said = (): void => {
        const found = probe.duration;
        if (Number.isFinite(found) && found > 0) resolve(found); else reject(new Error(unknown));
        probe.removeAttribute('src');
    };
    probe.addEventListener('loadedmetadata', said, { once: true });
    probe.addEventListener('error', said, { once: true });
    probe.preload = 'metadata';
    probe.src = source;
});
