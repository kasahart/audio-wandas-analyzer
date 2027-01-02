/** Help. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function helpStyles(): string {
    return `
        .screen-help { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.45); font-family: var(--font-ui); font-size: 12px; color: var(--text); }
        .screen-help[hidden] { display: none; }
        .screen-help-box { max-width: min(900px, 94vw); max-height: 88vh; overflow: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 16px 20px; box-shadow: 0 4px 24px rgba(0,0,0,0.4); }
        .screen-help-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 10px; }
        .screen-help-head > [data-screen-help-version] { margin-right: auto; color: var(--muted); font-family: var(--font-mono); font-size: 12px; }
        .screen-help-head > a { color: var(--accent-text); font-size: 12px; display: inline-flex; align-items: center; min-height: 28px; }
        .screen-help-head > button { flex: none; }
        .screen-help-flow { margin: 0 0 14px; padding-left: 20px; font-size: 13px; line-height: 1.6; }
        .screen-help-reading { margin: 0 0 14px; }
        .screen-help-reading ul { margin: 0; padding-left: 20px; line-height: 1.6; }
        .screen-help-tables { display: flex; flex-wrap: wrap; gap: 24px; }
        .screen-help table { border-collapse: collapse; }
        .screen-help th { text-align: left; padding: 2px 12px 2px 0; font-family: var(--font-mono); font-weight: normal; white-space: nowrap; color: var(--accent-text); }
        .screen-help td { padding: 2px 0; }
        .screen-help section { flex: 1 1 300px; }
        .screen-help h3 { margin: 0 0 4px; font-size: 12px; color: var(--muted); }
        .screen-help section[aria-current] h3 { color: var(--text); }
`;
}
