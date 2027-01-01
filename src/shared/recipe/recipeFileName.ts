/**
 * A recipe's name as the page says it, as a name files and folders can have: no character a disk refuses, no dot or
 * space at its ends, and short enough to stand before a time and an extension.
 */
/** In UTF-8 bytes, of the 255 a disk gives a name: the rest is for what is written after it (`_batch_<time>.zip`, `.ch12.from0.recipe.json`, a browser's ` (2)`). */
const LONGEST_BYTES = 180;
/** What a recipe file saved here ends with: the channel it is of, and that it runs from before 0 s. */
const FILE_END = /(?:\.ch\d+)?(?:\.from0)?(?:\.recipe)?\.json(?= |（|$)/iu;

export function recipeFileName(name: string): string {
    // (A recipe opened from a file is named after it: its ending is not written twice.)
    const plain = name.replace(FILE_END, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, '_');
    const bytes = new TextEncoder();
    let kept = '', room = LONGEST_BYTES;
    for (const letter of plain) {
        room -= bytes.encode(letter).length;
        if (room < 0) break;
        kept += letter;
    }
    return kept.replace(/^[. ]+|[. ]+$/gu, '') || 'recipe';
}
