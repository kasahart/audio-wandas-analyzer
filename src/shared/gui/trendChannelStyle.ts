import { OWN_COLORS, ownColor } from './roleColors';

/** How a channel's line is drawn, and its legend's mark: its colour, and how the line is broken (`dash`, lengths on and off; none is whole). */
export interface TrendChannelStyle { colour: string; line: 'solid' | 'dashed' | 'dotted'; dash: readonly number[] }

/** The ways a line is drawn, in the order they are used: a channel past the last colour starts the colours again in the next one. */
const TREND_LINES: ReadonlyArray<Pick<TrendChannelStyle, 'line' | 'dash'>> = [{ line: 'solid', dash: [] }, { line: 'dashed', dash: [6, 3] }, { line: 'dotted', dash: [2, 3] }];

/** How many channels are told apart in one lane: every own colour in every way of drawing a line. */
export const TREND_CHANNELS_APART = OWN_COLORS.length * TREND_LINES.length;

/**
 * A channel's own colour and line (R5): the own colours in order, whole; the channels past them the same colours
 * dashed, then dotted. So TREND_CHANNELS_APART channels differ in one lane; a channel past those repeats the first's.
 */
export const trendChannelStyle = (channel: number): TrendChannelStyle => {
    const at = Math.max(0, Math.floor(channel));
    return { colour: ownColor(at), ...TREND_LINES[Math.floor(at / OWN_COLORS.length) % TREND_LINES.length] };
};
