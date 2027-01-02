/**
 * The colours of a level picture (a spectrogram, a band-level image, a heatmap of levels): one palette a theme, the
 * same on every screen. On a light theme a small level is pale yellow and a large one dark purple; on a dark theme a
 * small level is dark purple and a large one pale yellow, so the quiet end is always the one nearest the page's ground.
 * A colour is a conversion of a level for the eye, never a value: the range it spans is the picture's.
 */
export type LevelRgb = readonly [number, number, number];
/** Where the stops are between the low end (0) and the high end (1). */
export const LEVEL_COLOR_POSITIONS: readonly number[] = [0, 0.3, 0.68, 1];
export const LIGHT_LEVEL_COLORS: readonly LevelRgb[] = [[255, 246, 196], [250, 214, 72], [226, 69, 42], [52, 12, 84]];
export const DARK_LEVEL_COLORS: readonly LevelRgb[] = [[34, 16, 62], [96, 30, 140], [228, 74, 44], [252, 244, 170]];
/**
 * What is drawn over a level picture (a cursor, a box, a dashed line, a label): the ink, and the halo that keeps it
 * readable wherever the picture is as dark or as light as the ink itself.
 */
export interface LevelInk { ink: string; halo: string; plate: string; plateText: string }
const LIGHT_LEVEL_INK: LevelInk = { ink: '#1a1023', halo: 'rgba(255, 255, 255, 0.9)', plate: 'rgba(255, 255, 255, 0.86)', plateText: '#1a1023' };
const DARK_LEVEL_INK: LevelInk = { ink: '#ffffff', halo: 'rgba(0, 0, 0, 0.75)', plate: 'rgba(0, 0, 0, 0.72)', plateText: '#ffffff' };
/** The words and numbers of a figure's axes: read at 4.5:1 or more on every ground a figure of the theme stands on. */
const LIGHT_AXIS_INK = '#595959', DARK_AXIS_INK = '#9a9a9a';

let light = false;
const listeners = new Set<() => void>();

export const levelColorsAreLight = (): boolean => light;
export const levelInk = (): LevelInk => (light ? LIGHT_LEVEL_INK : DARK_LEVEL_INK);
export const axisInk = (): string => (light ? LIGHT_AXIS_INK : DARK_AXIS_INK);

/** The ground that words are read worst on: the dark theme's lightest and the light one's darkest (baseStyles.ts). */
const LIGHT_WORST_GROUND = '#ebebeb', DARK_WORST_GROUND = '#252526';
const channels = (colour: string): number[] => [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16));
const luminance = (colour: string): number => channels(colour).reduce((sum, value, at) => {
    const part = value / 255;
    return sum + [0.2126, 0.7152, 0.0722][at] * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
}, 0);
/**
 * A line's colour (#rrggbb) as words are written in it, a plot's readout: of the same hue, mixed with white on a dark
 * theme and with black on a light one until it is read at 4.5:1 (R5); a line needs 3:1 only. Another form is as it is.
 */
export function wordsIn(colour: string): string {
    if (!/^#[0-9a-f]{6}$/iu.test(colour)) return colour;
    const ground = luminance(light ? LIGHT_WORST_GROUND : DARK_WORST_GROUND) + 0.05, towards = light ? 0 : 255;
    for (let part = 0; part < 20; part += 1) {
        const words = `#${channels(colour).map(value => Math.round(value + (towards - value) * part / 20).toString(16).padStart(2, '0')).join('')}`, own = luminance(words) + 0.05;
        if ((light ? ground / own : own / ground) >= 4.5) return words;
    }
    return light ? '#000000' : '#ffffff';
}

/** Switches the level pictures' palette for the theme; every picture on screen that listens is painted again. */
export function useLightLevelColors(next: boolean): void {
    if (next === light) return;
    light = next;
    for (const listener of [...listeners]) listener();
}

/** Calls `listener` when the palette is switched; the function returned ends it. */
export function onLevelColors(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** The stops' places as CSS writes them, one a position of LEVEL_COLOR_POSITIONS. */
const CSS_POSITIONS: readonly string[] = ['0%', '30%', '68%', '100%'];
/** The palette as a CSS gradient from the low end to the high end (a colour key written in the page's own HTML). */
export const levelGradient = (stops: readonly LevelRgb[]): string =>
    `linear-gradient(to right, ${stops.map((stop, at) => `rgb(${stop.join(', ')}) ${CSS_POSITIONS[at]}`).join(', ')})`;
