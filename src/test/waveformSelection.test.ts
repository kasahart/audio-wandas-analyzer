import test from 'node:test';
import assert from 'node:assert/strict';
import { exceedsDragThreshold } from '../webview/runtime/common/waveformInteraction';

test('exceedsDragThreshold: どちらかの軸で 3px を超えたらドラッグとみなす', () => {
    assert.equal(exceedsDragThreshold(3, -3), false);
    assert.equal(exceedsDragThreshold(-4, 0), true);
    assert.equal(exceedsDragThreshold(0, 4), true);
});

