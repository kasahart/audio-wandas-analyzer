/**
 * The roles' colours: the base blue, slots 1–3 yellow, purple and magenta; a difference green; a failure orange.
 * The purple is pale on dark and deep on light: one as light as the blue is the blue to those who do not tell red from
 * green (#1292; the test keeps any two roles apart).
 */
const DARK_ROLE_COLORS: Readonly<Record<number, string>> = { 0: '#3b82f6', 1: '#d4b20f', 2: '#dcc6ff', 3: '#e85aad' };
/** The same roles darkened for a light background, each at least 3:1 against it (the yellow is 1.9:1 otherwise). */
export const LIGHT_ROLE_COLORS: Readonly<Record<number, string>> = { 0: '#3b82f6', 1: '#a08300', 2: '#4c1d95', 3: '#d0428f' };
export const LIGHT_DIFF_COLOR = '#2f8f3e';
export const ROLE_COLORS: Readonly<Record<number, string>> = { ...DARK_ROLE_COLORS };
export const DIFF_COLOR = '#3fb950';
/** A role's colour by the name a figure's line carries ('base', 'compare1'…'compare3'), as painted now; none for another. */
export const roleColorOf = (role: string | undefined): string | undefined => {
    const slot = role === 'base' ? 0 : /^compare([1-3])$/u.exec(role ?? '')?.[1];
    return slot === undefined ? undefined : ROLE_COLORS[Number(slot)];
};
/** The ink of a role's number written on its colour: black, but white on the light theme's deep purple. */
export const inkOnRole = (slot: number): string => (ROLE_COLORS[slot] === LIGHT_ROLE_COLORS[2] ? '#fff' : '#000');
/** The ink of words on an own colour: black or white, the one read better on it. */
export const inkOn = (colour: string): string => {
    const [r, g, b] = [1, 3, 5].map(at => { const v = parseInt(colour.slice(at, at + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.179 ? '#fff' : '#000';
};
/** A failure and an outlier, as words too: on a light ground #e8833a is 2.7:1, so the light theme has its own (at least 4.5:1 on each of its grounds). */
export const FLAG_COLOR = '#e8833a';
export const LIGHT_FLAG_COLOR = '#a84400';
/**
 * A recording without a role: a colour of its own, none of them a role's, the difference's or the failure's. Eight, as many as
 * the browser version has tracks: any two stay as far apart as two roles do, for every kind of eyes (roleColors.test.ts; #1581).
 */
const DARK_OWN_COLORS: readonly string[] = ['#00aacc', '#996600', '#99eedd', '#ff99aa', '#668866', '#ccee99', '#886677', '#bb33aa'];
/** The same, darkened for a light background. */
export const LIGHT_OWN_COLORS: readonly string[] = ['#008899', '#770000', '#aa7777', '#556644', '#004455', '#553333', '#116666', '#0044ee'];
export const OWN_COLORS: readonly string[] = [...DARK_OWN_COLORS];
/** The colour of the recording at `index` in the track list while it has no role: it keeps it when the others' roles change. */
export const ownColor = (index: number): string => OWN_COLORS[((index % OWN_COLORS.length) + OWN_COLORS.length) % OWN_COLORS.length];
/** The body classes of a light theme, High Contrast Light included: the canvases and the stylesheet both take the light roles for these. */
export const LIGHT_THEME_BODY_SELECTORS: readonly string[] = ['.vscode-light', '.vscode-high-contrast-light', '[data-theme-kind="light"]'];

/** Switches ROLE_COLORS and OWN_COLORS in place for the theme: every painter reads them when it paints, so a repaint follows the theme. */
export function useLightRoleColors(light: boolean): void {
    Object.assign(ROLE_COLORS as Record<number, string>, light ? LIGHT_ROLE_COLORS : DARK_ROLE_COLORS);
    (OWN_COLORS as string[]).splice(0, OWN_COLORS.length, ...(light ? LIGHT_OWN_COLORS : DARK_OWN_COLORS));
}
