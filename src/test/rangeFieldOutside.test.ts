/**
 * The axis range field never draws an axis of no length (R9). An axis that ends where its data does (time,
 * frequency up an image, colour) holds a typed end to itself; a range typed wholly past one of its ends would be
 * held to that one end twice, so the field refuses it and says why. An axis that may be widened takes it as typed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { linearAxis, openAxisPart, type RangePopover, type RangePopoverRequest } from '../webview/shell/rangePopover';

const FIX = 'Rule: a typed range is drawn as typed or refused with a message, never as an axis of no length (see docs/display-rules.md, R9). Fix: openAxisPart in src/webview/shell/rangePopover.ts';

/** Types `min` / `max` into the range field of an axis drawn 0 … 10 and applies: the part set, or the message shown. */
function apply(min: number | null, max: number | null, past: boolean): { set: { start: number; end: number } | null; message: string | void } {
    let request: RangePopoverRequest | null = null;
    const popover: RangePopover = { open(next) { request = next; }, close() { /* none */ }, dispose() { /* none */ } };
    let set: { start: number; end: number } | null = null;
    openAxisPart(popover, {
        mapping: linearAxis(0, 10, 'Time [s]'), horizontal: true, current: { start: 0, end: 1 }, clientX: 0, clientY: 0,
        shown: { min: 0, max: 10 }, invalid: 'order', outside: 'outside', past, set(part) { set = part; },
    });
    assert.ok(request, 'openAxisPart opens the popover');
    const message = (request as RangePopoverRequest).apply(min, max);
    return { set, message };
}

test('a range typed wholly past one end of an axis that ends where its data does is refused with a message, not drawn as an axis of no length (R9)', () => {
    for (const [min, max] of [[20, 30], [-30, -20], [10, 30], [-30, 0]]) {
        const { set, message } = apply(min, max, false);
        assert.equal(set, null, `${min} … ${max} typed on an axis drawn 0 … 10 set the part ${JSON.stringify(set)}: both ends at one end of the axis. ${FIX}`);
        assert.equal(message, 'outside', `${min} … ${max} typed on an axis drawn 0 … 10 showed ${JSON.stringify(message)}, not the "outside the axis" message. ${FIX}`);
    }
});

test('a range that straddles an end of such an axis is held to the axis; one inside it is taken as typed; one in the wrong order is refused as before (R9)', () => {
    assert.deepEqual(apply(-5, 5, false), { set: { start: 0, end: 0.5 }, message: undefined }, `−5 … 5 on 0 … 10 is the part 0 … 0.5. ${FIX}`);
    assert.deepEqual(apply(5, 30, false), { set: { start: 0.5, end: 1 }, message: undefined }, `5 … 30 on 0 … 10 is the part 0.5 … 1. ${FIX}`);
    assert.deepEqual(apply(2, 4, false), { set: { start: 0.2, end: 0.4 }, message: undefined }, `2 … 4 on 0 … 10 is the part 0.2 … 0.4. ${FIX}`);
    assert.deepEqual(apply(4, 2, false), { set: null, message: 'order' }, `4 … 2 is refused as min not below max. ${FIX}`);
    assert.deepEqual(apply(30, 20, false), { set: null, message: 'order' }, `30 … 20 is refused as min not below max, before its place is judged. ${FIX}`);
});

test('an axis that may be widened takes a range typed wholly past its drawn ends as typed (R9)', () => {
    assert.deepEqual(apply(20, 30, true), { set: { start: 2, end: 3 }, message: undefined }, `20 … 30 on a widenable axis drawn 0 … 10 is the part 2 … 3. ${FIX}`);
    assert.deepEqual(apply(-30, -20, true), { set: { start: -3, end: -2 }, message: undefined }, `−30 … −20 on a widenable axis drawn 0 … 10 is the part −3 … −2. ${FIX}`);
});
