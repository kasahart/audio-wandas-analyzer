import assert from 'node:assert/strict';
import test from 'node:test';
import { inkOnRole, LIGHT_ROLE_COLORS, ROLE_COLORS, useLightRoleColors } from '../shared/gui/roleColors';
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

test('the colour difference is CIEDE2000 (two of its published pairs), and grey is grey to all eyes', () => {
    // Sharma, Wu, Dalal (2005), pairs 1 and 17, given in L*a*b*.
    assert.equal(colourDifference.ofLab([50, 2.6772, -79.7751], [50, 0, -82.7485]).toFixed(4), '2.0425');
    assert.equal(colourDifference.ofLab([50, 2.5, 0], [73, 25, -18]).toFixed(4), '27.1492');
    for (const seen of Object.values(SEEN_BY)) assert.ok(colourDifference(seen('#808080'), SEEN_BY['usual sight']('#808080')) < 0.1);
});
