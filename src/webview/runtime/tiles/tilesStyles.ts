import { LIGHT_THEME_BODY_SELECTORS } from '../../../shared/gui/roleColors';
import { DARK_LEVEL_COLORS, LIGHT_LEVEL_COLORS, levelGradient } from '../../shell/levelColours';

/** Tiles, their larger view and the line over them. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function tilesStyles(): string {
    return `
        /* [Table | Tiles]: two presentations of the same rows, switched right above them. */
        .entry-view-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 2px 10px 0; }
        /* The line over the tiles: what the colours mean and the readout. The table has no such line. */
        .entry-screen:not(.is-tiles) .entry-view-row { display: none; }
        /* Beside the tracks the readout has a line of its own under the key: no more room than its line. */
        .entry-screen.is-tiles:not(.is-max) .entry-view-row { row-gap: 0; padding-bottom: 2px; }
        /* A narrow side panel never breaks a switch's words letter by letter: the row wraps instead. */
        .entry-view-switch { display: inline-flex; flex: none; }
        .entry-view-switch > button { white-space: nowrap; }
        /* The tiles' readout keeps its room while the pointer is off the tiles: the row wraps once, not at each hover. */
        .is-tiles .entry-tiles-readout[hidden] { display: flex; visibility: hidden; }
        /* The range buttons hold room for their numbers, so the conditions after them stay where they are when the numbers come (#1039). */
        button.entry-tiles-range[data-axis="x"] { min-width: 8em; }
        button.entry-tiles-range[data-axis="y"] { min-width: 12em; }
        .entry-tiles-key { display: inline-flex; flex-wrap: wrap; gap: 2px 14px; font-size: 12px; color: var(--muted); }
        .entry-tiles-key[hidden], .entry-tiles-ranges[hidden] { display: none; }
        button.entry-tiles-key-item, button.entry-tiles-range { background: none; border: 1px solid var(--ctl-line); border-radius: 3px; padding: 1px 4px; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
        button.entry-tiles-key-item:hover, button.entry-tiles-range:hover, button.entry-tiles-key-item:focus-visible, button.entry-tiles-range:focus-visible { border-color: var(--edge); color: var(--text); }
        .entry-tiles-ranges { display: inline-flex; gap: 4px; }
        .entry-tiles-key-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
        /* Waiting, as tall as the key's buttons that take its place. */
        .entry-tiles-key-item[data-tiles-key-waiting] { min-height: 28px; padding: 0 5px; }
        .entry-tiles-key-end { font-variant-numeric: tabular-nums; }
        /* The tiles' palette (shell/levelColours.ts: the theme's level colours), low to high. */
        .entry-tiles-key-bar { width: 72px; height: 8px; border-radius: 2px; border: 1px solid var(--line); background: ${levelGradient(DARK_LEVEL_COLORS)}; }
        ${LIGHT_THEME_BODY_SELECTORS.map(function (selector) { return 'body' + selector + ' .entry-tiles-key-bar'; }).join(', ')} { background: ${levelGradient(LIGHT_LEVEL_COLORS)}; }
        .entry-screen .entry-view-switch button { border-radius: 0; }
        .entry-screen .entry-view-switch button:first-child { border-radius: 4px 0 0 4px; }
        .entry-screen .entry-view-switch button:last-child { border-radius: 0 4px 4px 0; border-left: 0; }
        .entry-screen .entry-view-switch button[aria-pressed="true"] { background: var(--ctl-hover); box-shadow: var(--on-line); }
        .entry-screen.is-tiles .entry-table-wrap { display: none; }
        /* The tiles are as wide as their room and as high as that makes them: the scroll bar has its room always, or its coming would make the tiles lower and take it away again. */
        .entry-tiles { flex: 1 1 0; min-height: 120px; overflow: auto; position: relative; padding: 4px 10px 8px; scrollbar-gutter: stable; }
        .entry-tiles[hidden] { display: none; }
        .entry-tiles-inner { position: relative; }
        .entry-screen.is-max .entry-list-width { display: none; }
        .entry-none { flex: none; display: flex; align-items: center; justify-content: center; gap: 12px; padding: 16px; color: var(--text); font-size: 13px; }
        .entry-none[hidden] { display: none; }
        .entry-tiles-empty { color: var(--muted); padding: 24px 0; text-align: center; }
        .entry-tiles-empty[hidden] { display: none; }
        .entry-tiles-make { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 2px 10px; font-size: 12px; color: var(--muted); }
        .entry-tiles-make[hidden], .entry-tiles-make [hidden] { display: none; }
        .entry-tiles-make-state { min-width: 0; overflow-wrap: anywhere; }
        /* Before the count is known the line keeps its height ("…"), so the tiles do not move down when it comes (#1039). */
        .entry-tiles-make-state:empty::before { content: "…"; }
        .entry-tiles-large { flex: none; border-top: 1px solid var(--line); padding: 4px 10px 8px; max-height: 60%; overflow-y: auto; }
        .entry-tiles-large[hidden] { display: none; }
        .entry-tiles-large-head { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; }
        .entry-tiles-large-title { flex: 1 1 auto; min-width: 0; }
        button.entry-tiles-large-close { flex: none; }
        button.entry-tiles-large-close { background: none; border: 1px solid var(--ctl-line); border-radius: 3px; color: var(--muted); font: inherit; font-size: 14px; line-height: 1; padding: 1px 6px; cursor: pointer; }
        button.entry-tiles-large-close:hover, button.entry-tiles-large-close:focus-visible { border-color: var(--edge); color: var(--text); }
        .entry-tiles-large-figures { display: flex; gap: 16px; align-items: flex-start; }
        .entry-tiles-large-figures.is-stacked { flex-direction: column; gap: 8px; }
        [data-large-figure] { position: relative; }
        .entry-tiles-large-part { flex: 1 1 0; min-width: 0; }
        .entry-tiles-large-caption { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 2px 0 2px 56px; }
        /* The base's name in the text colour (the base blue on the dark ground read poorly), its role a blue mark before it. */
        .entry-tiles-large-part.slot-0 .entry-tiles-large-caption::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 2px; background: var(--entry-base); vertical-align: 0; }
        .entry-tiles-large-note { color: var(--muted); font-size: 12px; padding: 24px 0 24px 56px; }
        .entry-tiles-sizes[hidden], .entry-tiles-groups[hidden] { display: none; }
        .entry-tiles-groups { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; white-space: nowrap; }
        .entry-tile-head { position: absolute; left: 0; right: 0; box-sizing: border-box; line-height: 24px; font-size: 12px; font-weight: 600; color: var(--muted); border-bottom: 1px solid var(--line); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .entry-tile { position: absolute; box-sizing: border-box; cursor: pointer; }
        /* Its tools, its name and its value: one line where the tile has the room, two in a small one (tileLayout.ts). */
        .entry-tile.is-one-line { display: flex; flex-wrap: wrap; }
        .entry-tile.is-one-line > .entry-tile-figure { flex: 0 0 100%; }
        .entry-tile.is-one-line > .entry-tile-caption { order: 1; flex: 1 1 0; min-width: 0; margin-left: 0 !important; height: 28px; line-height: 28px; border-bottom: 0; }
        .entry-tile.is-one-line > .entry-tile-tools { flex: none; padding-right: 8px; }
        /* (The line is a shadow: a border would take its height from the tools and cut their frames.) */
        .entry-tile.is-one-line.is-picked > :is(.entry-tile-tools, .entry-tile-caption) { background: var(--ctl); box-shadow: inset 0 -2px 0 var(--text); }
        .entry-tile-figure { position: relative; transform-origin: 0 0; }
        .entry-tile-note { position: absolute; top: 0; right: 0; display: flex; align-items: center; justify-content: center; text-align: center; padding: 0 6px; color: var(--muted); font-size: 12px; border: 1px dashed var(--line); box-sizing: border-box; }
        .entry-tile-note[hidden] { display: none; }
        .entry-tile-caption { display: flex; gap: 6px; height: 20px; line-height: 20px; font-size: 12px; white-space: nowrap; border-bottom: 2px solid transparent; }
        .entry-tile-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .entry-tile-name.is-split { display: flex; }
        .entry-tile-name-begun { flex: 0 1000 auto; min-width: 1em; overflow: hidden; text-overflow: ellipsis; }
        .entry-tile-name-head { min-width: 1.5em; overflow: hidden; text-overflow: ellipsis; }
        .entry-tile-name-tail { flex: none; }
        .entry-tile-value { color: var(--muted); }
        .entry-tile-memo { color: var(--muted); cursor: help; }
        .entry-tile-playing { color: var(--text); font-weight: 600; flex: none; }
        .entry-tile-playing::before { content: '▶ '; }
        /* ＋ or ×, the number's cells and ▶ under every tile's name; what is used less on the picked one, as far as there is room. */
        .entry-tile.is-compact .entry-tile-tools { column-gap: 0; }
        .entry-tile.is-compact .role-cells > .role-cell { min-width: 20px; padding: 0 1px; }
        .entry-tile-tools { display: flex; flex-wrap: wrap; gap: 0 2px; height: 28px; overflow: hidden; align-items: center; white-space: nowrap; }
        .entry-tile-tools > .entry-lead { margin-left: 0; }
        .entry-screen .entry-tile-tools > .entry-rbtn-mark { margin-left: -7px; font-size: 16px; }
        .entry-tile:not(.is-picked) .entry-tile-tools > :is([data-action="entry-row-slotmenu"], [data-action="entry-row-memo"].is-hover, [data-action="entry-row-exclude"]) { display: none; }
        .entry-tiles:focus { outline: none; }
        .entry-tiles:focus-visible .entry-tile.is-picked .entry-tile-figure { outline: 2px solid var(--text); outline-offset: 1px; }
        .entry-tile.is-playing .entry-tile-figure { outline: 3px solid var(--accent); outline-offset: 0; }
        /* Picked with the keys on the tiles and playing: both are seen, the picked tile's outline around the playing one's. */
        .entry-tiles:focus-visible .entry-tile.is-picked.is-playing .entry-tile-figure { outline: 3px solid var(--accent); outline-offset: 0; box-shadow: 0 0 0 5px var(--text); }
        .entry-tile.is-picked .entry-tile-caption { border-bottom-color: var(--text); font-weight: 600; }
`;
}
