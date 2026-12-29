/** A step's settings, and the flash of a refused key or a new card. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function stepFormStyles(): string {
    return `
        /* Step bar: the scan Recipe's chips; red = a step left out for invalid settings. */
        .step-bar { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px 10px; border-bottom: 1px solid var(--line); background: var(--panel); font-size: 12px; }
        .step-field.is-invalid input, .step-field.is-invalid select { border-color: var(--entry-flag) !important; color: var(--entry-flag); }
        /* A condition column that groups the rows reads as checked. */
        .step-form { position: absolute; top: 100%; left: 10px; z-index: 3; display: grid; gap: 6px; padding: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px rgba(0,0,0,0.35); }
        .step-field.is-invalid { color: var(--entry-flag); }
        .step-form [data-action="step-apply"]:disabled { opacity: 0.4; cursor: not-allowed; }
        .step-field input, .step-field select { box-sizing: border-box; min-height: 28px; width: 90px; font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--edge); border-radius: 3px; }
        .step-field input[type="checkbox"] { width: auto; min-height: 0; }
        .step-field { display: flex; align-items: center; gap: 8px; min-height: 28px; }
        .step-field > :is(input, select) { margin-left: auto; }
        .step-form summary { min-height: 28px; line-height: 28px; cursor: pointer; }
        .step-menu [data-step-menu-filter] { box-sizing: border-box; min-height: 28px; }
        .step-field input::placeholder { color: var(--muted); }
        /* A value other than wandas' default: its name in bold (colour is the recordings' roles). */
        .step-field.is-changed { font-weight: 600; }
        .step-field-name { font: 12px var(--font-mono); color: var(--muted); }
        .step-more { display: grid; gap: 6px; }
        .step-more > summary { cursor: pointer; color: var(--muted); max-width: 340px; }
        /* A refused key or a new card lights up once. */
        @keyframes awa-flash { 0%, 60% { box-shadow: 0 0 0 2px var(--entry-flag); } 100% { box-shadow: none; } }
        /* 0.9 s: entryRuntime's FLASH_MS, which lights a row's button again where it was when the rows are drawn again. */
        .is-flash { animation: awa-flash 0.9s ease-out; }
`;
}
