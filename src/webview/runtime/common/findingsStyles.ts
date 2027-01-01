/** The findings' strip, their numbers and the place marked on the figures. (With the sample's note in emptyStyles.ts, in the page's one style sheet.) */
export function findingsStyles(narrow: number): string {
    return `
        .findings-strip { flex: none; margin: 6px var(--page-side) 4px; border: 1px solid var(--line); border-left: 4px solid var(--accent); border-radius: 6px; background: var(--panel, var(--track-bg)); color: var(--text); font: 13px/1.5 var(--font-ui); padding: 4px 0; }
        .findings-strip [hidden], .findings-strip[hidden], .findings-button[hidden] { display: none; }
        .finding-line { display: flex; align-items: center; gap: 8px; padding: 2px 10px; }
        .finding-count { color: var(--accent-text); white-space: nowrap; }
        .finding-steps, .finding-verdicts { display: inline-flex; gap: 4px; flex: none; }
        .finding-text { flex: 1; min-width: 0; margin: 0; overflow-wrap: anywhere; }
        .finding-value { flex: 1; min-width: 0; color: var(--muted); font-variant-numeric: tabular-nums; }
        .finding-value [data-finding-mark] { color: var(--accent-text); }
        .finding-value [data-finding-mark][data-same="false"] { color: var(--warn-text, var(--text)); }
        .findings-strip [data-verdict][aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); font-weight: 600; }
        .finding-by { flex: none; color: var(--muted); }
        .finding-by:empty { display: none; }
        .findings-strip[data-writing="true"] > :not(.finding-form) { display: none; }
        .finding-form-of { margin: 0; padding: 2px 10px; color: var(--muted); overflow-wrap: anywhere; }
        .finding-form textarea { display: block; box-sizing: border-box; width: calc(100% - 20px); margin: 2px 10px; padding: 4px 8px; resize: vertical; border: 1px solid var(--ctl-line); border-radius: 5px; background: var(--surface); color: var(--text); font: inherit; }
        .finding-form label { display: flex; align-items: center; gap: 8px; color: var(--muted); white-space: nowrap; }
        .finding-form input { box-sizing: border-box; width: 14em; height: 28px; padding: 0 8px; border: 1px solid var(--ctl-line); border-radius: 5px; background: var(--surface); color: var(--text); font: inherit; }
        .finding-where { flex: 1; min-width: 0; color: var(--muted); font-size: 12px; }
        .finding-reason label { flex: 1; display: flex; align-items: center; gap: 8px; color: var(--muted); white-space: nowrap; }
        .finding-reason input { flex: 1; min-width: 0; box-sizing: border-box; height: 28px; padding: 0 8px; border: 1px solid var(--ctl-line); border-radius: 5px; background: var(--surface); color: var(--text); font: inherit; }
        .findings-list { display: flex; flex-direction: column; align-items: stretch; max-height: 40vh; overflow-y: auto; margin-top: 4px; border-top: 1px solid var(--line); }
        .findings-list > .tb-btn { align-self: flex-start; margin: 4px 10px; }
        .finding-row { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 2px 10px; border: 0; border-bottom: 1px solid var(--line); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
        .finding-row:hover, .finding-row.is-current { background: var(--ctl); }
        .finding-row:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
        .finding-row-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .finding-row-verdict { flex: none; color: var(--muted); }
        .findings-strip[data-fault="true"] :is(.finding-count, .finding-steps, .finding-line:not(:first-child), .findings-list) { display: none; }
        .finding-number { flex: none; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: var(--accent); color: var(--accent-ink); font: 700 11px/1 var(--font-ui); }
        .entry-ncell > .finding-number { margin-left: 4px; }
        .finding-marks { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; z-index: 2; }
        .finding-band { position: absolute; box-sizing: border-box; border: 0 dashed var(--accent); }
        .finding-band.is-x { border-left-width: 1.5px; border-right-width: 1.5px; }
        .finding-band.is-y { border-top-width: 1.5px; border-bottom-width: 1.5px; }
        .finding-band > .finding-number { position: absolute; }
        .finding-band.is-x > .finding-number { left: 50%; top: 4px; transform: translateX(-50%); }
        .finding-band.is-y > .finding-number { left: 4px; top: 50%; transform: translateY(-50%); }
        @media (max-width: ${narrow}px) {
            .finding-line { flex-wrap: wrap; }
            .finding-text, .finding-value, .finding-where { flex-basis: 100%; }
        }`;
}
