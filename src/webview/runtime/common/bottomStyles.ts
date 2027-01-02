import { BOTTOM_CONTROLS_HEIGHT_PX } from './bottomControls';

/** From this width of page an arrangement's name has its picture; narrower, the words beside the switch need the room (arrangeStyles.ts). */
export const PICTURED_FROM_PX = 1480;

/**
 * On a wide page the bar of controls and the footer are one bar. (Not while the button that warns of the Python
 * environment is there: it takes the middle of the top row, where the words go.) The `:where` adds no weight.
 */
const PAGE = 'body.has-bottom-controls:where(:not(:has(#selection-python-environment.is-warning)))';
const ONE_BAR = `@media (width >= 1360px) {
            ${PAGE} { --bottom-controls-height: 44px; --foot-height: 0px; --foot-room: 200px; --switch-room: 664px; --words-from: 272px; --findings-room: 0px; --kept-room: 0px; }
            ${PAGE}:has(#app-footer [data-browser-about]) { --foot-room: 320px; }
            ${PAGE} .bottom-controls { padding-right: var(--foot-room); }
            ${PAGE} #app-footer { position: fixed; right: 0; bottom: 0; z-index: 62; width: calc(var(--foot-room) - 8px); height: 43px; overflow: visible; justify-content: flex-end; border-top: 0; background: transparent; }
            ${PAGE} :is(#hint-footer, #task-status, #app-footer [data-browser-about-bar] > [role="status"]) { position: fixed; top: var(--recording-bar-height); left: calc(var(--words-from) + var(--findings-room) + var(--kept-room)); right: var(--switch-room); height: 44px; padding: 6px 0; line-height: 16px; font-size: 12px; color: var(--muted); white-space: normal; align-content: safe center; overflow: clip; overflow-clip-margin: content-box; pointer-events: none; }
            /* (With the list closed, its button leads the row.) */
            ${PAGE}:has(#directory-selection-layout.sidebar-collapsed):not(:has(.entry-screen.is-max:not([hidden]))) { --words-from: 348px; }
            /* (A folder with findings adds its button to the row.) */
            ${PAGE}:has(.findings-button:not([hidden])) { --findings-room: 96px; }
            /* (And one listed at all, the menu of the comparisons kept.) */
            ${PAGE}:has(#kept-menu:not([hidden])) { --kept-room: 51px; }
            /* "All is ready" is seen on the page: said to a screen reader alone. */
            ${PAGE} #app-footer [data-browser-about-bar] > [role="status"][data-tone="quiet"] { clip-path: inset(50%); }
            ${PAGE} :is(#task-status[data-state="failed"], #app-footer [data-browser-about-bar] > [role="status"][data-tone="failed"]) { color: var(--entry-flag); }
            /* The state of what was asked for goes before the host's own line. */
            ${PAGE} #task-status:not([hidden]) ~ [data-browser-about-bar] > [role="status"] { clip-path: inset(50%); }
            /* One of them and a hint at once: a line each, neither hides the other. */
            ${PAGE} #hint-footer:not(:empty):has(~ #task-status:not([hidden]), ~ [data-browser-about-bar] > [role="status"]:not(:empty, [data-tone="quiet"])) { height: 22px; padding: 5px 0 1px; white-space: nowrap; text-overflow: ellipsis; }
            ${PAGE} #hint-footer:not(:empty) ~ #task-status, ${PAGE} #hint-footer:not(:empty) ~ [data-browser-about-bar] > [role="status"]:not(:empty, [data-tone="quiet"]) { top: calc(var(--recording-bar-height) + 22px); height: 22px; padding: 1px 0 5px; white-space: nowrap; text-overflow: ellipsis; }
        }
        /* (From here the arrangements have their pictures too, and take more of the row.) */
        @media (width >= ${PICTURED_FROM_PX}px) { ${PAGE} { --switch-room: 784px; } }`;

/** The bar of controls and the footer. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function bottomStyles(): string {
    return `
        /* The bottom row: hints on the left, the version small at the right end. */
        /* The controls at hand (bottomControls.ts): one line over the footer, the same in every arrangement. */
        .bottom-controls { position: relative; z-index: 61; flex: none; display: flex; align-items: center; gap: 8px; height: var(--bottom-controls-height); padding: 0 10px; background: var(--panel); border-top: 1px solid var(--line); font-family: var(--font-ui); font-size: 12px; color: var(--text); }
        .bottom-controls[hidden] { display: none; }
        body.has-bottom-controls { --bottom-controls-height: ${BOTTOM_CONTROLS_HEIGHT_PX}px; }
        /* (The margin shows a focus frame whole; a second line of controls begins just past it.) */
        .bc-items { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; height: 28px; overflow: clip; overflow-clip-margin: 4px; }
        .bc-items > * { flex: none; height: 28px; }
        .bottom-controls button { box-sizing: border-box; min-width: 28px; height: 28px; padding: 0 8px; border: 1px solid var(--ctl-line); border-radius: 6px; background: transparent; color: var(--text); font: inherit; white-space: nowrap; cursor: pointer; }
        .bottom-controls button:hover:not(:disabled) { background: var(--ctl-hover); }
        .bottom-controls button:focus-visible, .bc-more > summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
        .bottom-controls button:disabled { opacity: 0.45; cursor: not-allowed; }
        .bottom-controls button[aria-disabled="true"] { opacity: 0.5; }
        .bottom-controls .bc-play { display: inline-flex; align-items: center; gap: 6px; min-width: 84px; justify-content: center; border-color: var(--accent); background: var(--accent); color: var(--accent-ink); font-weight: 700; }
        .bottom-controls .bc-play:hover:not(:disabled):not([aria-pressed="true"]) { background: var(--accent); filter: brightness(0.9); }
        .bottom-controls .bc-play[aria-pressed="true"] { background: transparent; color: var(--text); }
        .bc-play-mark { font-size: 12px; }
        .bc-modes { display: inline-flex; }
        .bottom-controls .bc-modes > button { border-radius: 0; margin-left: -1px; color: var(--muted); }
        .bottom-controls .bc-modes > button:first-child { margin-left: 0; border-radius: 6px 0 0 6px; }
        .bottom-controls .bc-modes > button:last-child { border-radius: 0 6px 6px 0; }
        /* (Not bold: a word that grows when it is on would push what stands beside it.) */
        .bottom-controls .bc-modes > button[aria-pressed="true"] { position: relative; z-index: 1; color: var(--text); background: var(--ctl); box-shadow: var(--on-line); }
        .bottom-controls .bc-touch { color: var(--muted); }
        .bottom-controls .bc-touch::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border: 1px solid currentColor; border-radius: 50%; vertical-align: -1px; }
        .bottom-controls .bc-touch[aria-pressed="true"] { color: var(--text); background: var(--ctl); box-shadow: var(--on-line); }
        .bottom-controls .bc-touch[aria-pressed="true"]::before { background: var(--accent); border-color: var(--accent); }
        /* The roles keep their numbers whatever the width, and room for the end of each filled one's name where the window has it: the playing position goes into Details before the names do. */
        .bc-roles { flex: 1 1 124px; min-width: max(124px, min(124px + 56px * var(--bc-filled, 0) + 78px * max(0, var(--bc-filled, 0) - 2), 100vw - 206px)); max-width: 760px; display: flex; gap: 4px; }
        /* A filled role takes the room before an empty one gives its word up; each chip shows its name while it has about 70 px for it (a container of its own). */
        .bottom-controls .bc-role { flex: 1 1 160px; min-width: 28px; max-width: 240px; display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 0 6px 0 6px; border-left: 4px solid var(--entry-base); background: var(--ctl); overflow: hidden; container-type: inline-size; }
        .bottom-controls .bc-role.slot-1 { border-left-color: var(--entry-compare); }
        .bottom-controls .bc-role.slot-2 { border-left-color: var(--entry-slot-2); }
        .bottom-controls .bc-role.slot-3 { border-left-color: var(--entry-slot-3); }
        .bc-role > b { flex: none; font-variant-numeric: tabular-nums; }
        .bc-role-name { flex: 1 1 auto; }
        /* A long name keeps the parts that tell it from the other names of the bar (barNameHtml): its extension goes first, then what stands between those parts. */
        .bc-name { min-width: 0; display: flex; overflow: hidden; white-space: pre; }
        .bc-name-keep { flex: none; }
        .bc-name-gap, .bc-name-ext { overflow: hidden; text-overflow: ellipsis; }
        .bc-name-keep.is-long { flex: 0 1 auto; min-width: 3ch; overflow: hidden; }
        .bc-name-gap { flex: 0 1000 auto; min-width: 1em; }
        .bc-near { margin-left: 5px; text-overflow: ellipsis; }
        /* A median and the recording heard for it: two names in one button. */
        @media (min-width: 1100px) { .bottom-controls .bc-role:has(.bc-near) { flex: 2 1 240px; max-width: 320px; } }
        .bc-name-ext { flex: 0 1000000 auto; min-width: 0; }
        /* Several such parts, and no room for them all: the last of them (the run number) stays, as in a track's header. One alone is cut at its end. */
        .bc-name:has(> .bc-name-keep ~ .bc-name-keep) { justify-content: flex-end; }
        .bc-name:has(> .bc-name-keep ~ .bc-name-keep)::after { content: ''; margin-right: auto; }
        .bottom-controls .bc-role.is-empty { flex: 0 1 100px; background: transparent; color: var(--muted); }
        .bottom-controls .bc-role[aria-pressed="true"] { background: var(--ctl-hover); box-shadow: var(--on-line); font-weight: 700; }
        @container (max-width: 130px) { .bc-name-ext { display: none; } }
        @container (max-width: 44px) { .bc-role-name { display: none; } }
        /* What ▶ is of, and where it is: as wide whatever the name is and whether its time is written, so a start or a stop never moves what stands beside it (#1556). The name stays in the row at any width (#1564). */
        .bc-at, .bc-time { box-sizing: border-box; display: inline-flex; align-items: center; font-size: 12px; white-space: nowrap; }
        .bc-at { width: clamp(60px, 20vw - 198px, 186px); }
        .bc-time { width: 62px; margin-left: -4px; }
        .bc-at-name { flex: 0 1 auto; }
        .bc-at.is-playing > .bc-at-name { font-weight: 700; }
        .bc-time > #playback-display { flex: none; font-family: var(--font-mono); color: var(--muted); }
        /* (In a narrow side panel ▶ alone: the name of what it plays needs the room, and the word is still read out.) */
        @media (width < 420px) { .bottom-controls { padding: 0 6px; gap: 6px; } .bc-items { gap: 4px 6px; } .bottom-controls .bc-play { min-width: 28px; padding: 0 6px; } .bc-items > .bc-at { width: 52px; } .bottom-controls .bc-role { padding: 0 4px; } .bottom-controls .bc-role.is-empty { flex-basis: 28px; } .bc-play-word { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } }
        /* The region and the band every ▶ plays. Quiet while none is set; set, the frame's own colour stands at its edge, as a role's does. */
        .bc-chip { box-sizing: border-box; display: inline-flex; border: 1px solid var(--ctl-line); border-radius: 6px; color: var(--muted); white-space: nowrap; }
        .bc-chip.is-set { background: var(--ctl); color: var(--text); }
        .bottom-controls .bc-chip > button { height: 28px; margin: -1px 0; border: 0; color: inherit; }
        .bottom-controls .bc-chip > .bc-chip-body { display: inline-flex; align-items: center; gap: 6px; }
        .bottom-controls .bc-chip > .bc-chip-body:hover { color: var(--text); }
        .bc-chip-name { color: var(--muted); }
        .bottom-controls .bc-chip > .bc-chip-on { width: 24px; padding: 0 0 0 7px; }
        .bc-chip-on::before { content: ''; display: block; box-sizing: border-box; width: 15px; height: 15px; border: 1.5px solid currentColor; border-radius: 3px; font-size: 11px; font-weight: 700; line-height: 12px; text-align: center; }
        .bc-chip-on[aria-checked="true"]::before { content: '✓'; }
        .bc-chip.is-off { background: transparent; color: var(--muted); }
        .bc-chip.is-off .bc-chip-said { text-decoration: line-through; }
        .bc-chip-said { font-family: var(--font-mono); }
        /* The … of a band's sound being made has its place while there is none. */
        [data-bc-band-said]:not(.is-making)::after { content: '…'; visibility: hidden; }
        /* Where the row has the room, a chip with nothing set is as wide as the longest one set ("100:00.25 – 100:05.55", "12.34–19.98 kHz"): what stands before it stays where it is (bottomControls.ts layout()). */
        .bc-items.is-roomy > .bc-chip[data-bc="region"] { min-width: 272px; }
        .bc-items.is-roomy > .bc-chip[data-bc="band"] { min-width: 322px; }
        /* (Its roles have room for their names then: the chips do not take it from them.) */
        .bc-items.is-roomy > .bc-roles { min-width: min(760px, 124px + 130px * var(--bc-filled, 0)); }
        .bc-items.is-roomy > .bc-chip[data-bc]:lang(ja) { min-width: 272px; }
        .bottom-controls .bc-items.is-roomy > .bc-chip > .bc-chip-body { flex: 1 1 auto; }
        /* An event sounding is named in the chip as wide as it was. */
        .bottom-controls .bc-chip.is-held > .bc-chip-body { flex: 1 1 auto; min-width: 0; overflow: hidden; }
        .bc-chip.is-held .bc-chip-said { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .bc-chip.is-set .bc-chip-whole, .bc-chip:not(.is-set) .bc-chip-said { display: none !important; }
        .bc-chip-heard { display: inline-flex; }
        .bc-chip-heard[hidden] { display: none; }
        .bottom-controls .bc-chip-heard > button { height: 28px; margin: -1px 0; padding: 0 7px; border-width: 0 0 0 1px; border-color: var(--line); border-radius: 0; color: var(--muted); }
        .bottom-controls .bc-chip-heard > button[aria-pressed="true"] { color: var(--text); box-shadow: var(--on-line); }
        .bc-chip.is-off .bc-chip-heard > button[aria-pressed="true"] { color: inherit; box-shadow: none; }
        .bottom-controls .bc-chip > .bc-chip-x { padding: 0; border-left: 1px solid var(--line); border-radius: 0 5px 5px 0; }
        .bottom-controls [hidden] { display: none; }
        .bc-more { position: relative; flex: none; }
        .bc-more > summary { list-style: none; display: inline-flex; align-items: center; box-sizing: border-box; height: 28px; padding: 0 10px; border: 1px solid var(--ctl-line); border-radius: 6px; color: var(--muted); white-space: nowrap; cursor: pointer; }
        .bc-more > summary::-webkit-details-marker { display: none; }
        .bc-more > summary:hover, .bc-more[open] > summary { color: var(--text); background: var(--ctl-hover); }
        .bc-more > summary.is-holding { color: var(--text); }
        .bc-more > summary.is-limiting::after { content: ''; width: 7px; height: 7px; margin-left: 6px; border-radius: 50%; background: var(--accent); }
        .bc-pop { position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 62; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 220px; max-width: min(360px, calc(100vw - 16px)); max-height: calc(100vh - 36px - var(--bottom-controls-height)); overflow-y: auto; padding: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.35); }
        .bc-over { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
        .bc-over:empty { display: none; }
        .bc-chain { display: inline-flex; align-items: center; gap: 6px; }
        .bc-chain[hidden] { display: none; }
        .bc-stretch { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
        .bc-stretch-name { flex: 1 0 100%; color: var(--muted); }
        .bc-stretch-ends { display: inline-flex; align-items: center; gap: 4px; }
        .bc-stretch input { box-sizing: border-box; width: 64px; height: 28px; padding: 0 6px; border: 1px solid var(--edge); border-radius: 4px; background: var(--surface); color: var(--text); font: 12px var(--font-mono); text-align: right; }
        .bc-stretch input[aria-invalid="true"] { border-color: var(--entry-flag); }
        .bc-stretch-wrong { flex: 1 0 100%; color: var(--entry-flag); }
        .bc-stretch-wrong[hidden] { display: none; }
        .bc-loudness { margin: 0; color: var(--muted); }
        @media (max-width: 520px) { .bottom-controls { gap: 6px; padding: 0 6px; } .bottom-controls .bc-play { min-width: 28px; } .bc-play-word { display: none; } }

        /* (Over the panel beside the tracks, whose parts can reach under it for the frame in which it takes its place.) */
        #app-footer {
            position: relative; z-index: 1; display: flex; align-items: center; flex-shrink: 0; height: 28px; overflow: hidden;
            font-size: 12px; color: var(--muted); background: var(--panel); border-top: 1px solid var(--line);
        }
        #hint-footer {
            flex: 1; align-self: stretch; min-width: 0; line-height: 27px; padding: 0 10px;
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        /* The whole of a hint the line has no room for, while the pointer rests (wholeHint.ts). */
        #hint-whole { position: fixed; z-index: 90; box-sizing: border-box; padding: 6px; font-size: 12px; line-height: 16px; color: var(--text); background: var(--panel); border: 1px solid var(--line); border-radius: 4px; overflow-wrap: anywhere; pointer-events: none; }
        #hint-whole[hidden] { display: none; }
        #task-status { flex: 0 1 auto; min-width: 0; padding: 0 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text); }
        #task-status[hidden] { display: none; }
        #task-status[data-state="busy"]::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border: 1.5px solid var(--muted); border-top-color: transparent; border-radius: 50%; vertical-align: -1px; animation: awa-spin 0.8s linear infinite; }
        #task-status[data-state="failed"] { color: var(--entry-flag); }
        @keyframes awa-spin { to { transform: rotate(360deg); } }
        #help-open-btn { flex: none; height: 28px; margin: 0 4px; padding: 0 8px; font: inherit; color: var(--text); background: transparent; border: 1px solid var(--ctl-line); border-radius: 6px; cursor: pointer; white-space: nowrap; }
        #help-open-btn:hover { background: var(--rest); }
        /*
         * A page wide enough for all of both (docs/design-spec.md, D01): one bar at the bottom. The footer's buttons end the bar of controls;
         * what the pointer is on, the state of what was asked for and the host's own line are said in the empty middle of the top row.
         */
        ${ONE_BAR}
        /* On the entry table and the comparison the footer is where symbols explain themselves, so it reads as text, not as a status line. */
        body:has(#entry-screen:not([hidden])) #hint-footer { color: var(--text); font-size: 12px; }

`;
}
