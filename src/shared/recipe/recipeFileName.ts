/**
 * A recipe's name as the page says it, as a name files and folders can have: no character a disk refuses, no dot or
 * space at its ends, and short enough to stand before a time and an extension.
 */
/** In UTF-8 bytes, of the 255 a disk gives a name: the rest is for what is written after it (`_batch_<time>.zip`, `.ch12.from0.recipe.json`, a browser's ` (2)`). */
const LONGEST_BYTES = 180;
const KEPT_END = 16;
/** What a recipe file saved here ends with: the channel it is of, and that it runs from before 0 s. */
const FILE_END = /(?:\.ch\d+)?(?:\.from0)?(?:\.recipe)?\.json$/iu;
/** Names Windows keeps for its devices, whatever the extension. */
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/iu;

/** What a recipe opened from a file is called in the files made of it: the file's name without its ending, which would be written twice. */
export const withoutRecipeEnding = (file: string): string => file.replace(FILE_END, '');

export function recipeFileName(name: string): string {
    const plain = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, '_');
    return shortened(plain).replace(/^[. ]+|[. ]+$/gu, '').replace(DEVICE, '$&_') || 'recipe';
}

/** A name too long is cut in its middle: its end says what is its own (a run's number, or that the recipe was edited). */
function shortened(name: string): string {
    const bytes = (text: string): number => new TextEncoder().encode(text).length;
    if (bytes(name) <= LONGEST_BYTES) return name;
    const letters = [...name], end = letters.splice(-KEPT_END).join('');
    while (bytes(`${letters.join('')}…${end}`) > LONGEST_BYTES) letters.pop();
    return `${letters.join('')}…${end}`;
}
