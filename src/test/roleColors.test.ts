import assert from 'node:assert/strict';
import test from 'node:test';
import { DIFF_COLOR, FLAG_COLOR, inkOn, inkOnRole, LIGHT_DIFF_COLOR, LIGHT_FLAG_COLOR, LIGHT_OWN_COLORS, LIGHT_ROLE_COLORS, OWN_COLORS, ownColor, ROLE_COLORS, useLightRoleColors } from '../shared/gui/roleColors';
import { useLightLevelColors, wordsIn } from '../webview/shell/levelColours';
import { colourDifference, contrast, SEEN_BY } from './helpers/colourVision';

/** CIEDE2000. Under about 5 two thin lines are hard to tell apart; the base and Compare 2 were 0.8 (#1292). */
const LEAST_DIFFERENCE = 11;
const THEMES = { dark: { ...ROLE_COLORS }, light: LIGHT_ROLE_COLORS };

test('any two roles are told apart, also by those who do not tell red from green, in either theme (R5, #1292)', () => {
    for (const [theme, colours] of Object.entries(THEMES)) for (const [eyes, seen] of Object.entries(SEEN_BY)) for (const [a, b] of [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]) {
        const apart = colourDifference(seen(colours[a]), seen(colours[b]));
        assert.ok(apart >= LEAST_DIFFERENCE, `${theme} theme, ${eyes}: roles ${a} ${colours[a]} and ${b} ${colours[b]} are ${apart.toFixed(1)} apart. Rule: at least ${LEAST_DIFFERENCE} (R5, docs/display-rules/R05.md). Fix: src/shared/gui/roleColors.ts`);
    }
});

test('a role\'s number is read on its colour at 4.5:1 or more in either theme (R5)', () => {
    try {
        for (const light of [false, true]) {
            useLightRoleColors(light);
            for (const slot of [0, 1, 2, 3]) {
                const ratio = contrast(inkOnRole(slot), ROLE_COLORS[slot]);
                assert.ok(ratio >= 4.5, `${light ? 'light' : 'dark'} theme, role ${slot}: ${ratio.toFixed(2)}. Rule: 4.5:1 (R5, docs/display-rules/R05.md). Fix: inkOnRole in src/shared/gui/roleColors.ts`);
            }
        }
    } finally {
        useLightRoleColors(false);
    }
});

test('eight recordings without a number have eight looks: any two own colours, and each and a role, the difference and a failure, are as far apart as two roles (R5, #1581)', () => {
    const themes = [
        { theme: 'dark', own: [...OWN_COLORS], taken: [...Object.values(ROLE_COLORS), DIFF_COLOR, FLAG_COLOR], ground: '#1e1e1e' },
        { theme: 'light', own: [...LIGHT_OWN_COLORS], taken: [...Object.values(LIGHT_ROLE_COLORS), LIGHT_DIFF_COLOR, LIGHT_FLAG_COLOR], ground: '#ffffff' },
    ];
    for (const { theme, own, taken, ground } of themes) {
        assert.equal(new Set(own).size, 8);
        own.forEach((colour, at) => {
            assert.ok(contrast(colour, ground) >= 3, `${theme} theme: ${colour} is ${contrast(colour, ground).toFixed(1)}:1 on the ground. Rule: 3:1 (R5). Fix: src/shared/gui/roleColors.ts`);
            assert.ok(contrast(inkOn(colour), colour) >= 4.5, `${theme} theme: words on ${colour}. Rule: 4.5:1 (R5). Fix: inkOn in src/shared/gui/roleColors.ts`);
            for (const other of [...taken, ...own.slice(at + 1)]) for (const [eyes, seen] of Object.entries(SEEN_BY)) {
                const apart = colourDifference(seen(colour), seen(other));
                assert.ok(apart >= LEAST_DIFFERENCE, `${theme} theme, ${eyes}: ${colour} and ${other} are ${apart.toFixed(1)} apart. Rule: at least ${LEAST_DIFFERENCE} (R5, docs/display-rules/R05.md). Fix: src/shared/gui/roleColors.ts`);
            }
        });
    }
    assert.equal(new Set(Array.from({ length: 8 }, (_, index) => ownColor(index))).size, 8);
});

test('a readout in its line\'s colour is read at 4.5:1 or more on every ground of its theme, in the colour itself where it is enough (R5, #1581)', () => {
    const RULE = 'Rule: words are read at 4.5:1 (docs/display-rules/R05.md). Fix: wordsIn in src/webview/shell/levelColours.ts';
    try {
        for (const { light, grounds } of [{ light: false, grounds: ['#16181c', '#1d2025', '#1e1e1e', '#252526'] }, { light: true, grounds: ['#ffffff', '#f3f3f3', '#ebebeb'] }]) {
            useLightRoleColors(light);
            useLightLevelColors(light);
            for (const colour of [...OWN_COLORS, ...Object.values(ROLE_COLORS), light ? LIGHT_DIFF_COLOR : DIFF_COLOR]) {
                const words = wordsIn(colour), least = (of: string): number => Math.min(...grounds.map(ground => contrast(of, ground)));
                assert.ok(least(words) >= 4.5, `${colour} written as ${words} is ${least(words).toFixed(2)}:1. ${RULE}`);
                if (least(colour) >= 4.5) assert.equal(words, colour, RULE);
            }
        }
        assert.deepEqual(['', 'rgba(1, 2, 3, 0.5)'].map(wordsIn), ['', 'rgba(1, 2, 3, 0.5)']);
    } finally { useLightRoleColors(false); useLightLevelColors(false); }
});

test('the colour difference is CIEDE2000 (two of its published pairs), and grey is grey to all eyes', () => {
    // Sharma, Wu, Dalal (2005), pairs 1 and 17, given in L*a*b*.
    assert.equal(colourDifference.ofLab([50, 2.6772, -79.7751], [50, 0, -82.7485]).toFixed(4), '2.0425');
    assert.equal(colourDifference.ofLab([50, 2.5, 0], [73, 25, -18]).toFixed(4), '27.1492');
    for (const seen of Object.values(SEEN_BY)) assert.ok(colourDifference(seen('#808080'), SEEN_BY['usual sight']('#808080')) < 0.1);
});
