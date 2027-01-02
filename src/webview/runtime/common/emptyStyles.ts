import { findingsStyles } from './findingsStyles';
/** The page before anything is open, and the line about a sample set. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function emptyStyles(narrow: number): string {
    return `
        /* ── Empty state ── */
        #empty-state {
            display: none; flex: 1; align-items: center; justify-content: center;
            flex-direction: column; gap: 12px; color: var(--muted); font-size: 14px;
        }
        #empty-state.is-visible { display: flex; }
        /* (Conditions compared have no tracks: the figure is what there is.) */
        body.is-stage-view #empty-state { display: none; }
        /* The samples are the way to start for a visitor with no audio: a button of the prompt's size, not a toolbar one. */
        #empty-state .sample-sets { width: min(820px, 92%); margin: 6px auto 4px; }
        #empty-state #sample-sets-heading { margin: 0 0 8px; }
        #empty-state .sample-set-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; text-align: left; }
        #empty-state .sample-set { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; border: 1px solid var(--ctl-line); border-radius: 6px; background: var(--ctl); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
        #empty-state .sample-set:hover { background: var(--ctl-hover); }
        #empty-state button:focus-visible, #app .sample-note-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
        #empty-state .sample-set.is-start { box-shadow: inset 3px 0 0 var(--accent); }
        #empty-state .sample-set-tag { font-size: 12px; color: var(--muted); }
        #empty-state .sample-set.is-start .sample-set-tag { color: var(--accent-text); }
        #empty-state .sample-set-title { font-size: 13px; font-weight: 600; }
        #empty-state .sample-set-text { font-size: 12px; color: var(--muted); line-height: 1.45; }
        /* Once something is listed, the empty view no longer offers them; nor has a page without a list of its own the button. */
        #empty-state > p { font-size: 20px; color: var(--text); }
        #empty-state .empty-add { display: none; }
        #directory-selection-layout.is-empty #empty-state .empty-add { display: block; padding: 0 20px; height: 36px; font-size: 13px; font-weight: 600; background: var(--accent); color: var(--accent-ink); }
        #empty-state .empty-facts { padding: 0 12px; font-size: 13px; line-height: 1.5; text-align: center; }
        #empty-state .empty-facts div:first-child { color: var(--text); }
        #directory-selection-layout:not(.is-empty) #empty-state .empty-facts, #directory-selection-layout:not(.is-empty) #empty-state .sample-sets, #directory-selection-layout:not(.is-empty) #empty-state .own-data-guide { display: none; }
        #empty-state .own-data-guide { font-size: 12px; color: var(--muted); }
        /* A sample set just opened says in one line what it shows (sampleSetText look) or what to do next (sampleTour.ts), until its ✕ or another set or folder. */
        #sample-note, #left-out-note { background: var(--track-bg); flex: none; display: flex; align-items: flex-start; gap: 8px; padding: 5px 10px; padding-inline: var(--page-side); color: var(--text); font-size: 12px; line-height: 1.45; }
        #sample-note[hidden], #sample-note [hidden], #left-out-note[hidden], #left-out-note [hidden] { display: none; }
        #left-out-note > .tb-btn { flex: 0 1 auto; margin: -5px 0; overflow: hidden; text-overflow: ellipsis; }
        #sample-note > [role="status"], #left-out-note > div { flex: 1; min-width: 0; }
        #sample-note.is-tour { min-height: 40px; box-sizing: border-box; border-bottom: 1px solid var(--line); align-items: center; font-size: 13px; }
        #sample-note .sample-note-label { font-weight: 600; color: var(--accent-text); margin-inline-end: 4px; }
        /* The control the next step is done with: a still outline and the word. */
        [data-next] { outline: 2px solid var(--accent-text) !important; outline-offset: 1px; }
        /* (The pictures reach the window's edges: the outline goes inside them.) */
        .entry-tiles[data-next] { outline-offset: -2px; }
        [data-next]:focus-visible { outline: 3px solid var(--focus) !important; }
        [data-next]::before { content: attr(data-next); flex: none; margin-inline-end: 5px; padding: 1px 5px; border-radius: 3px; background: var(--accent-text); color: var(--surface); font: 600 12px/1.3 var(--font-ui); }
        /* (In a row of conditions it takes no room, the outline alone marks it: wider by the word, the control would go into the row's "…", lose the mark there, and come back.) */
        [data-entry-cond-items] [data-next]::before, [data-entry-more] > summary[data-next]::before { display: none; }
        /* (Among the pictures it takes no height, or they would lie lower than the window of tiles is reckoned from; it stays as they scroll, beside the axis' numbers.) */
        .entry-tiles[data-next]::before { display: block; position: sticky; top: 0; z-index: 3; box-sizing: border-box; width: max-content; height: 18px; margin: 0 0 -18px -8px; padding: 1px 3px; pointer-events: none; }
        #app .sample-note-close { flex: none; min-width: 28px; min-height: 28px; margin: -5px -6px -5px 0; padding: 0 4px; border: 1px solid var(--ctl-line); border-radius: 6px; background: none; color: var(--muted); font: inherit; cursor: pointer; }
        #app .sample-note-close:hover, #app .sample-note-close:focus-visible { color: var(--text); }
        #audio-host { display: none; }

${findingsStyles(narrow)}`;
}
