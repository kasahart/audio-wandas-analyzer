/**
 * How far apart two colours look, to usual eyes and to those who do not tell red from green, for the tests of the
 * colours that stand for something.
 */
type Triple = readonly [number, number, number];
/** A colour in linear light, sRGB's primaries. */
type Light = Triple;

const lightOf = (hex: string): Light => {
    const full = hex.length === 4 ? `#${[...hex.slice(1)].map(digit => digit + digit).join('')}` : hex;
    const part = (at: number): number => { const v = parseInt(full.slice(at, at + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return [part(1), part(3), part(5)];
};
const seenThrough = (rows: readonly Triple[]) => (hex: string): Light => {
    const light = lightOf(hex);
    return rows.map(row => Math.min(1, Math.max(0, row[0] * light[0] + row[1] * light[1] + row[2] * light[2]))) as unknown as Light;
};
/** A colour as each kind of eyes sees it: Machado, Oliveira, Fernandes (2009), at full strength. */
export const SEEN_BY: Readonly<Record<string, (hex: string) => Light>> = {
    'usual sight': lightOf,
    protanopia: seenThrough([[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]),
    deuteranopia: seenThrough([[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]]),
};

const luminance = ([r, g, b]: Light): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** The contrast of two colours as WCAG 2 counts it. */
export function contrast(a: string, b: string): number {
    const [dark, light] = [luminance(lightOf(a)), luminance(lightOf(b))].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
}

function labOf([r, g, b]: Light): Triple {
    const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047), y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIEDE2000 of two colours in L*a*b*. */
function ofLab([l1, a1, b1]: Triple, [l2, a2, b2]: Triple): number {
    const rad = Math.PI / 180, seventh = (c: number): number => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));
    const stretch = 1 + 0.5 * (1 - seventh((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2));
    const c1 = Math.hypot(stretch * a1, b1), c2 = Math.hypot(stretch * a2, b2);
    const hue = (b: number, a: number): number => (Math.atan2(b, a) / rad + 360) % 360;
    const h1 = hue(b1, stretch * a1), h2 = hue(b2, stretch * a2), grey = c1 * c2 === 0;
    const turn = grey ? 0 : ((h2 - h1 + 540) % 360) - 180;
    const dL = l2 - l1, dC = c2 - c1, dH = 2 * Math.sqrt(c1 * c2) * Math.sin(turn / 2 * rad);
    const lMean = (l1 + l2) / 2, cMean = (c1 + c2) / 2, hMean = grey ? h1 + h2 : (h1 + turn / 2 + 360) % 360;
    const t = 1 - 0.17 * Math.cos((hMean - 30) * rad) + 0.24 * Math.cos(2 * hMean * rad) + 0.32 * Math.cos((3 * hMean + 6) * rad) - 0.2 * Math.cos((4 * hMean - 63) * rad);
    const l = dL / (1 + 0.015 * (lMean - 50) ** 2 / Math.sqrt(20 + (lMean - 50) ** 2)), c = dC / (1 + 0.045 * cMean), h = dH / (1 + 0.015 * cMean * t);
    const rotation = -2 * seventh(cMean) * Math.sin(60 * rad * Math.exp(-(((hMean - 275) / 25) ** 2)));
    return Math.sqrt(l * l + c * c + h * h + rotation * c * h);
}
/** CIEDE2000 of two colours as they are seen. */
export const colourDifference = Object.assign((a: Light, b: Light): number => ofLab(labOf(a), labOf(b)), { ofLab });
