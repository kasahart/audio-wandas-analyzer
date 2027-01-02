import { ENTRY_HEAD_LINE_PX, ENTRY_HEAD_LINES, ENTRY_ROW_HEIGHT } from '../common/listSizes';

/** The folder's table: its columns, rows, tools, filters and pop-ups. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
import { roleCellStyles } from '../common/roleCells';

export function entryTableStyles(): string {
    return `
        .entry-table { border-collapse: collapse; width: 100%; outline: 1px solid transparent; outline-offset: -1px; }
        .entry-table th { position: sticky; top: 0; background: var(--panel); text-align: left; font-weight: 600; padding: 4px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
        .entry-table td { padding: 3px 8px; border-bottom: 1px solid color-mix(in srgb, var(--line) 45%, transparent); white-space: nowrap; }
        .entry-table .entry-num { text-align: right; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
        .entry-row { cursor: pointer; }
        /* Focus is not a role, so it is drawn without a role's colour. */
        .entry-row.is-focused { background: color-mix(in srgb, var(--text) 10%, transparent); box-shadow: inset 2px 0 0 var(--text); }
        .entry-badge { display: inline-block; min-width: 16px; border: 1px solid var(--muted); border-radius: 3px; font-size: 12px; text-align: center; }
        /* The role's colour is the badge's ground, its number black on it (white on the light theme's deep purple: roleColors.ts inkOnRole), as on the role's chip beside a track. */
        .entry-badge.entry-slot-0 { border-color: transparent; background: var(--entry-base); color: #000; font-weight: 700; }
        /* The dataset table: four fixed columns (nothing scrolls sideways); a row's tools right after its name. */
        .entry-table { table-layout: fixed; }
        /* The name takes the width the other columns leave (the filler at the right end then takes none). */
        .entry-table col.entry-col-name-w { width: auto; }
        .entry-table col.entry-col-fill-w { width: 0; }
        .entry-row > td:last-child:empty, .entry-table thead th:last-child:empty { padding: 0; }
        .entry-table col.entry-col-ch-w { width: 5.2em; }
        .entry-table col.entry-col-group-w { width: 8em; }
        /* Wide enough that the usual value names ("Leq A-weighted, uncalibrated [dB SPL re 20 µPa]", "1 kHz 帯 未校正 [dB SPL re 20 µPa]") take at most the head's ENTRY_HEAD_LINES lines. */
        .entry-table col.entry-col-duration-w { width: 9.7em; }
        .entry-table col.entry-col-fs-w { width: 7.6em; }
        .entry-table col.entry-col-calibration-w { width: 8.4em; }
        .entry-col-info { color: var(--muted); white-space: nowrap; }
        .entry-table col.entry-col-value-w { width: 11.5em; }
        .entry-table col.entry-col-reason-w { width: 7em; }
        /* Beside the tracks the table is for finding a file: its name and the value picked (a CSV's score); the file's own numbers show over the whole window. */
        .entry-screen:not(.is-max) .entry-table :is(col.entry-col-info-w, .entry-col-info) { display: none; }
        /* A narrow window shows the same columns: with the file's own numbers beside a value and a group, its name had no width left. */
        @media (max-width: 760px) {
            .entry-screen.is-max .entry-table :is(col.entry-col-info-w, .entry-col-info) { display: none; }
            .entry-screen.is-max .entry-table col.entry-col-value-w { width: 6.5em; }
            .entry-screen.is-max .entry-table col.entry-col-group-w { width: 5.2em; }
            .entry-screen.is-max .entry-table td.entry-name { padding-right: 2px; }
            .entry-screen.is-max .entry-ncell { gap: 0; }
            .entry-screen.is-max .role-cells > .role-cell { min-width: 20px; padding: 0 1px; }
            .entry-screen.is-max .entry-table col.entry-col-ch-w { width: 2.8em; }
            .entry-screen.is-max th[data-column="ch"] .entry-fbtn:not(.is-on) { display: none; }
        }
        /* Narrower than that the group, which the rows can be listed by, has no column of its own. */
        @media (max-width: 560px) {
            .entry-screen.is-max :is(col.entry-col-group-w, .entry-col-group) { display: none; }
            .entry-screen.is-max .entry-table col.entry-col-value-w { width: 5em; }
            .entry-screen.is-max .entry-table col.entry-col-ch-w { width: 2.2em; }
        }
        /* The name's column has what the others leave, so they give way by the width of the table's own box, not of the window: beside
           the distribution a window of 970–1150 px left it nothing. First the wide columns narrow, then the file's own numbers go. */
        @container entry-table (max-width: 1100px) {
            .entry-screen.is-max .entry-table col.entry-col-value-w { width: 6.5em; }
            .entry-screen.is-max .entry-table col.entry-col-group-w { width: 5.2em; }
        }
        @container entry-table (max-width: 980px) {
            .entry-screen.is-max .entry-table:has(:is(col.entry-col-value-w, col.entry-col-group-w)) :is(col.entry-col-info-w, .entry-col-info) { display: none; }
        }
        @container entry-table (max-width: 780px) {
            .entry-screen.is-max .entry-table :is(col.entry-col-info-w, .entry-col-info) { display: none; }
        }
        /* The name keeps the room of a short file name beside ▶ and the role of the row under the mouse. */
        .entry-screen:not(.is-max) .entry-table col.entry-col-value-w { width: 5.8em; }
        .entry-screen:not(.is-max) .entry-table td.entry-name { padding-right: 2px; }
        /* Beside the tracks the name has what the number's cells leave: a folder of one-channel files shows no column of 1s, and the narrowest list its value neither. */
        .entry-screen.is-one-channel:not(.is-max) :is(col.entry-col-ch-w, .entry-col-ch, th[data-column="ch"]),
        .entry-screen[data-cols="1"] :is(col.entry-col-value-w, .entry-col-value) { display: none; }
        .entry-screen[data-cols="1"] .role-cells > .role-cell, .entry-screen:not(.is-max, .is-one-channel) .role-cells > .role-cell { min-width: 20px; padding: 0 1px; }
        /* A file's channels each have a line: their numbers' column is no wider than one, and the value's gives way too. */
        .entry-screen:not(.is-max, .is-one-channel) .entry-table col.entry-col-ch-w { width: 2.2em; }
        .entry-screen:not(.is-max, .is-one-channel) .entry-table col.entry-col-value-w { width: 4.8em; }
        .entry-screen:not(.is-max) .entry-ncell { gap: 0; }
        /* The channel is a digit or two there, and the value's name needs the width of its numbers: a ▾ would take the room of either (＋ in the conditions filters by them). */
        .entry-screen:not(.is-max) .entry-table col.entry-col-ch-w { width: 2.8em; }
        .entry-screen:not(.is-max) th.entry-num .entry-fbtn:not(.is-on), .entry-screen:not(.is-max) th[data-column="ch"] .entry-fbtn:not(.is-on) { display: none; }
        .entry-screen:not(.is-max) th.entry-num .entry-th-label { display: block; white-space: nowrap; }
        .entry-screen:not(.is-max) .entry-table col.entry-col-group-w { width: 5.2em; }
        /* A row's height and the head's are set before any value arrives and never change (#781, ENTRY_ROW_HEIGHT and
           ENTRY_HEAD_LINES in listSizes.ts): nothing in a row is taller than it, so the rows under the pointer stay put. */
        .entry-table tr.entry-row { height: ${ENTRY_ROW_HEIGHT}px; }
        /* Its head's lines plus its padding and half its collapsed border; beside the tracks the value column is not shown and the head is one row. */
        .entry-screen.is-max .entry-table thead tr { height: ${ENTRY_HEAD_LINES * ENTRY_HEAD_LINE_PX + 5}px; }
        .entry-screen:not(.is-max) .entry-table thead tr { height: ${ENTRY_ROW_HEIGHT}px; }
        .entry-table td { padding: 0 8px; overflow: hidden; text-overflow: ellipsis; }
        .entry-table th { padding: 0 4px 0 8px; line-height: ${ENTRY_HEAD_LINE_PX}px; vertical-align: bottom; }
        .entry-th { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; }
        th.entry-num .entry-th { justify-content: flex-end; width: 100%; }
        .entry-th-label { overflow: hidden; text-overflow: ellipsis; }
        .entry-screen .entry-table button.entry-th-label { min-height: 28px; min-width: 28px; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: inherit; line-height: inherit; cursor: pointer; }
        .entry-screen .entry-table button.entry-th-label:hover { text-decoration: underline; }
        /* The value's name and unit wrap between words rather than being cut: "A特性" stays whole; only a word wider than the column breaks, at its edge.
           It has the head's ENTRY_HEAD_LINES lines; a longer name is clamped there, and its hint is the whole name. */
        .entry-table th.entry-num { white-space: normal; }
        th.entry-num .entry-th-label { min-width: 0; word-break: keep-all; overflow-wrap: break-word; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: ${ENTRY_HEAD_LINES}; overflow: hidden; }
        /* The ▾ is no wider than its glyph, so a short head ("ch" in its narrow column) has room in every font. */
        .entry-screen .entry-table .entry-fbtn { flex: none; box-sizing: border-box; min-width: 28px; min-height: 0; height: 28px; padding: 0 3px; border: 0; font-size: 12px; line-height: 28px; }
        .entry-th-count { color: var(--muted); font-weight: normal; }
        /* A narrow window: under the name, whole, not cut beside it. */
        @media (max-width: 480px) { .entry-th-count { display: block; } }
        .entry-screen .entry-fbtn { border: 0; padding: 0 3px; color: var(--muted); }
        .entry-screen .entry-fbtn:hover:not(:disabled) { color: var(--text); background: var(--rest); }
        .entry-screen .entry-fbtn.is-on { color: var(--panel); background: var(--text); }
        .entry-screen .entry-fbtn:disabled { opacity: 0.4; cursor: default; }
        .entry-ncell { display: flex; align-items: center; gap: 6px; min-width: 0; }
        .entry-nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
        /* The name gives way in its middle: the head takes the ellipsis, the end (…run009.wav) stays in sight. */
        .entry-nm.is-split { display: inline-flex; }
        /* What names with the same end begin with alike goes before the head does (listedNames, nameTail.ts). */
        .entry-nm-begun { flex: 0 1000 auto; overflow: hidden; text-overflow: ellipsis; min-width: 1em; }
        .entry-nm-head { overflow: hidden; text-overflow: ellipsis; min-width: 1.5em; }
        .entry-nm-tail { flex: none; }
        .entry-nm-full { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
        /* The tools follow the name; 除外 stands apart at the cell's right end, so a press meant for the row does not take it out. */
        .entry-rowtools { display: inline-flex; gap: 1px; flex: 1 0 auto; }
        .entry-rbtn-exclude { margin-left: auto; }
        .entry-undo { position: absolute; left: 8px; right: 8px; bottom: 8px; z-index: 5; width: fit-content; max-width: calc(100% - 16px); margin: 0 auto; display: flex; align-items: center; gap: 10px; padding: 4px 6px 4px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.4); }
        .entry-undo[hidden] { display: none; }
        .entry-undo-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .entry-undo > button { flex: none; }
        .entry-screen .entry-rbtn { min-width: 28px; min-height: 0; height: 28px; padding: 0 4px; border-color: var(--ctl-line); font-family: var(--font-mono); font-size: 12px; line-height: 1; }
        .entry-screen .entry-rbtn-exclude { font-family: var(--font-ui); }
        /* Beside the tracks the tools stand close, so the name of the row under the mouse can still be read. */
        .entry-screen:not(.is-max) .entry-rowtools { gap: 0; }
        .entry-screen:not(.is-max) .entry-rbtn { padding: 0 1px; }
        /* Its memo (until there is one) and taking it out are in the ⋯ menu there (slotMenuHtml). */
        .entry-screen:not(.is-max) .entry-rowtools > :is([data-action="entry-row-memo"].is-hover, [data-action="entry-row-exclude"]) { display: none !important; }
        /* With the other two beside it, the menu holds no more than a file's two channels side by side. */
        @media (min-width: 761px) { .entry-screen.is-max [data-entry-rows] .entry-rbtn-menu:not(.has-pair) { display: none; } }
        .entry-screen .entry-rbtn:hover { background: var(--ctl-hover); }
        /* A row's hidden tools take no room at any width, so its name has it: they left "fan-01.wav" to "fan-12.wav" all reading "f…". */
        .entry-screen .entry-row:not(:hover):not(.is-focused) .entry-rbtn.is-hover { display: none; }
        /* The selected row looks like the others: its tools come under the mouse, yet stay in Tab's reach and show while one has the keyboard. */
        .entry-screen .entry-row.is-focused:not(:hover) .entry-rowtools:not(:focus-within) .entry-rbtn.is-hover { position: absolute; width: 1px; min-width: 0; height: 1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); }
        /* Over a narrow window the row under the mouse keeps its name too: the memo and Exclude are in the ⋯ menu. */
        @media (max-width: 760px) {
            .entry-screen .entry-rowtools { gap: 0; }
            .entry-screen .entry-rbtn { padding: 0 1px; }
            .entry-screen .entry-rowtools > :is([data-action="entry-row-memo"].is-hover, [data-action="entry-row-exclude"]) { display: none !important; }
        }
        /* What leads a name (its role and ▶) is always there, quiet where it says nothing yet: a role nobody gave, a ▶ not playing. */
        .entry-lead { display: inline-flex; flex: none; margin-left: -8px; }
        .entry-screen .entry-rbtn-play, .entry-screen .entry-rbtn-mark { padding: 0; color: var(--muted); }
        .entry-screen .entry-rbtn-play.is-on, .entry-screen .entry-rbtn-mark.is-on, .entry-row:is(:hover, .is-focused) .entry-lead > .entry-rbtn, .entry-tile:is(:hover, .is-picked) .entry-lead > .entry-rbtn { color: var(--text); }
        .entry-col-ch.is-single { color: var(--muted); }
        .entry-row.is-stale td:not(.entry-name) { color: var(--muted); }
        .entry-condition-n { flex: none; margin-inline-start: 4px; color: var(--muted); font-weight: normal; }
        .entry-row.is-condition .entry-nm { font-weight: 600; }
        /* (Two values are wider than the column of one: they go on over the empty cells before it.) */
        .entry-row.is-condition .entry-col-value { overflow: visible; direction: rtl; text-align: start; white-space: nowrap; }
        .entry-row.is-excluded .entry-nm { color: var(--muted); }
        .entry-why { color: var(--entry-flag); }
        .entry-why-detail { color: var(--muted); }
        .entry-spacer-row, .entry-spacer-row td { border: 0; padding: 0; }
        .entry-pick { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); }
        .entry-pick[hidden] { display: none; }
        .entry-pick select { color: var(--text); max-width: 14em; }
        /* Reading the headers says so over the foot of the list, so nothing moves as it comes and goes (#781); above Undo while that is there. */
        .entry-probe { position: absolute; left: 8px; bottom: 8px; z-index: 5; display: flex; align-items: center; gap: 6px; padding: 4px 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; }
        .entry-probe:empty { display: none; }
        .entry-main:has(.entry-undo:not([hidden])) ~ .entry-probe { bottom: 48px; }
        /* The last rows can be scrolled out from under it. */
        .entry-main:has(~ .entry-probe:not(:empty)) :is(.entry-table-wrap, .entry-tiles) { padding-bottom: 48px; }
        /* In the row the filters are the row's own items (each chip wraps as one); in the menu they are a block. */
        .entry-cond-items > .entry-chips { display: contents; }
        .entry-chips:empty { display: none; }
        .entry-fchip { display: inline-flex; align-items: center; gap: 2px; border: 1px solid var(--ctl-line); background: var(--ctl); border-radius: 12px; padding: 0 2px 0 8px; font-family: var(--font-mono); }
        .entry-screen .entry-fchip button { border: 0; padding: 0 4px; max-width: 26em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .entry-screen .entry-fadd { color: var(--muted); }
        .entry-screen .entry-ftracks { color: var(--muted); }
        .entry-screen .entry-ftracks.is-on { background: var(--ctl-hover); box-shadow: var(--on-line); color: var(--text); }
        .entry-table .entry-mark-all { min-height: 28px; font: inherit; color: inherit; background: none; border: 0; padding: 0; width: 100%; cursor: pointer; }
        .entry-table th.entry-mark.is-some, .entry-table th.entry-mark.is-all, .entry-table .entry-mark-all:hover { color: var(--text); }
        .entry-screen .entry-tracks-confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
        .entry-screen .entry-tracks-confirm .is-primary { border-color: var(--text); font-weight: 600; }
        .entry-pop { position: absolute; z-index: 30; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); padding: 8px; }
        .entry-fpop, .entry-slotmenu, .entry-memo { display: grid; gap: 4px; width: 280px; }
        .entry-slotmenu { width: 190px; }
        .entry-screen .entry-mi { display: flex; align-items: center; gap: 8px; border: 1px solid var(--ctl-line); text-align: left; padding: 2px 5px; }
        .entry-screen .entry-mi:hover:not(:disabled) { background: var(--surface); }
        .entry-screen .entry-mi:disabled { color: var(--muted); cursor: default; }
        .entry-mi-ic { width: 18px; font-family: var(--font-mono); font-size: 12px; color: var(--muted); }
        .entry-mi kbd { margin-left: auto; }
        /* Another thing than the role: a line between them. */
        .entry-screen .entry-mi-apart { border-top: 1px solid var(--line); border-radius: 0; margin-top: 4px; padding-top: 7px; }
        .entry-pop hr { border: 0; border-top: 1px solid var(--line); margin: 2px 0; width: 100%; }
        .entry-pop input[type=search], .entry-pop input[type=number], .entry-pop textarea { font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--edge); border-radius: 4px; padding: 2px 6px; }
        .entry-pop textarea { min-height: 64px; resize: vertical; }
        .entry-frange { display: flex; align-items: center; gap: 6px; }
        .entry-frange input { width: 7em; }
        .entry-fpop-label { color: var(--muted); }
        .entry-flist { height: 170px; overflow-y: auto; border: 1px solid var(--line); border-radius: 4px; padding: 4px; }
        .entry-ck { display: flex; align-items: center; gap: 6px; height: 28px; white-space: nowrap; cursor: pointer; }
        .entry-ck-v { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
        .entry-ck-n { margin-left: auto; color: var(--muted); font-family: var(--font-mono); font-size: 12px; }
        .entry-ck-more { color: var(--muted); font-size: 12px; padding: 4px 2px; }
        .entry-fpop-set > button { width: 100%; background: var(--ctl); }
        .entry-fpop-bar { display: flex; justify-content: flex-end; gap: 6px; margin-top: 4px; }
${roleCellStyles()}
`;
}
