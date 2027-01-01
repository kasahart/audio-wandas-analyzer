/**
 * A recipe's name as the page says it, as a name files and folders can have: no character a disk refuses, no dot or
 * space at its ends, and short enough to stand before a time and an extension.
 */
const LONGEST = 80;
/** What a recipe file saved here ends with: the channel it is of, and that it runs from before 0 s. */
const FILE_END = /(?:\.ch\d+)?(?:\.from0)?(?:\.recipe)?\.json(?= |（|$)/iu;

export function recipeFileName(name: string): string {
    // (A recipe opened from a file is named after it: its ending is not written twice.)
    const plain = name.replace(FILE_END, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, '_');
    return [...plain].slice(0, LONGEST).join('').replace(/^[. ]+|[. ]+$/gu, '') || 'recipe';
}
