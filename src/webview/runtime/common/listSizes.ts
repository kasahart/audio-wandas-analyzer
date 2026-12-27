/**
 * Every row of the table is exactly this tall, whatever it holds (#781): a value that arrives, a tool that shows on
 * hover or a level's own calibration word never moves the rows under it. The CSS sets it (comparisonDocument.ts) and
 * rowWindow counts with it, so the spacers stand for exactly the rows they replace.
 */
export const ENTRY_ROW_HEIGHT = 29;
/**
 * Widened (where the value column shows), the head is this many lines tall from the start, whatever the value
 * column's name is (#781); beside the tracks it is one row (ENTRY_ROW_HEIGHT): the name grows when
 * the folder's reference is known ("Leq A-weighted" becomes "Leq A-weighted, uncalibrated [dBFS]"), and the rows
 * under the head must not move when it does. A name that needs more lines than this is clamped; its hint is whole.
 */
export const ENTRY_HEAD_LINES = 3;
/** The head's line height in px (CSS), so its height is ENTRY_HEAD_LINES of them whatever font is on screen. */
export const ENTRY_HEAD_LINE_PX = 15;
