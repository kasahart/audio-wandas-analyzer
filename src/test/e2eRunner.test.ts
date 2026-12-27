import test from 'node:test';
import assert from 'node:assert/strict';
import { displayLaunchArgs, LOCALE_ENV } from '../e2e/runnerHelpers';
import { pressKeyInVsCode, type Xdotool, type XdotoolAnswer } from '../e2e/xInput';

const ok = (stdout = ''): XdotoolAnswer => ({ status: 0, stdout, stderr: '' });
const no = (stderr = ''): XdotoolAnswer => ({ status: 1, stdout: '', stderr });

/** An xdotool that answers each command by its first word, and keeps what it was asked. */
function stand(answers: Record<string, (args: readonly string[]) => XdotoolAnswer>): { run: Xdotool; asked: string[] } {
    const asked: string[] = [];
    return { asked, run: args => { asked.push(args.join(' ')); return (answers[args[0]] ?? (() => ok()))(args); } };
}

test('the key goes to this VS Code\'s own window, focused first', async () => {
    const x = stand({ search: () => ok('11\n22\n'), getwindowpid: args => ok(args[1] === '22' ? '900\n' : '800\n') });
    await pressKeyInVsCode('space', x.run, { DISPLAY: ':99', VSCODE_PID: '900' }, 0);
    assert.deepEqual(x.asked.slice(-2), ['windowfocus --sync 22', 'key space']);
});

test('a window not on the display yet is waited for; none at all says the display, and no key is pressed', async () => {
    let looks = 0;
    const late = stand({ search: () => (++looks < 3 ? no() : ok('11\n')) });
    await pressKeyInVsCode('space', late.run, { DISPLAY: ':99' }, 5000);
    assert.equal(late.asked.at(-1), 'key space');
    const none = stand({ search: () => no() });
    await assert.rejects(pressKeyInVsCode('space', none.run, { DISPLAY: ':99', WAYLAND_DISPLAY: 'wayland-0' }, 0), /no visible VS Code window.*DISPLAY=:99 WAYLAND_DISPLAY=wayland-0/u);
    assert.ok(!none.asked.some(line => line.startsWith('key')));
});

test('a window manager that refuses windowfocus is asked for windowactivate; where both fail the reasons are said', async () => {
    const managed = stand({ search: () => ok('11\n'), windowfocus: () => no('BadMatch') });
    await pressKeyInVsCode('space', managed.run, {}, 0);
    assert.deepEqual(managed.asked.slice(-2), ['windowactivate --sync 11', 'key space']);
    const refused = stand({ search: () => ok('11\n'), windowfocus: () => no('BadMatch'), windowactivate: () => no('no _NET_ACTIVE_WINDOW') });
    await assert.rejects(pressKeyInVsCode('space', refused.run, {}, 0), /cannot focus.*BadMatch.*_NET_ACTIVE_WINDOW/u);
    assert.ok(!refused.asked.some(line => line.startsWith('key')));
});

test('the VS Code under test draws where xdotool looks and keeps the runner\'s environment', () => {
    assert.deepEqual(displayLaunchArgs('linux', { DISPLAY: ':99', WAYLAND_DISPLAY: 'wayland-0' }), ['--force-disable-user-env', '--ozone-platform=x11']);
    assert.deepEqual(displayLaunchArgs('linux', { WAYLAND_DISPLAY: 'wayland-0' }), ['--force-disable-user-env']);
    assert.deepEqual(displayLaunchArgs('darwin', { DISPLAY: ':0' }), ['--force-disable-user-env']);
    // LANGUAGE is read before LC_ALL and LANG where it is set, as a Japanese desktop sets it.
    assert.deepEqual(Object.keys(LOCALE_ENV).sort(), ['LANG', 'LANGUAGE', 'LC_ALL']);
    for (const value of Object.values(LOCALE_ENV)) { assert.match(value, /^en_US/u); }
});
