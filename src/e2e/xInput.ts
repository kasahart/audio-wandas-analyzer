import { spawnSync } from 'node:child_process';

/** What one xdotool call answered. */
export interface XdotoolAnswer { status: number | null; stdout: string; stderr: string }
export type Xdotool = (args: readonly string[]) => XdotoolAnswer;

const xdotool: Xdotool = args => {
    const done = spawnSync('xdotool', [...args], { encoding: 'utf8', timeout: 5000 });
    return { status: done.status, stdout: done.stdout ?? '', stderr: (done.stderr ?? '') + (done.error ? String(done.error) : '') };
};

const FIND_WINDOW_MS = 10000;
const DISPLAY_VARIABLES = ['DISPLAY', 'WAYLAND_DISPLAY', 'XDG_SESSION_TYPE'] as const;

/**
 * Gives the VS Code window the X focus and presses a key there, one xdotool call at a time: chained in one call, a
 * window that is not found and one that cannot take the focus both end in the same wordless "Command failed".
 * Of several VS Code windows on the display, the one of this VS Code (VSCODE_PID) is taken.
 */
export async function pressKeyInVsCode(key: string, run: Xdotool = xdotool, env: NodeJS.ProcessEnv = process.env, waitMs = FIND_WINDOW_MS): Promise<void> {
    const where = DISPLAY_VARIABLES.map(name => `${name}=${env[name] ?? ''}`).join(' ');
    const said = (answer: XdotoolAnswer): string => `exit ${answer.status}${answer.stderr.trim() ? `, ${answer.stderr.trim()}` : ''}`;
    const deadline = Date.now() + waitMs;
    let found: XdotoolAnswer, windows: string[];
    for (;;) {
        found = run(['search', '--onlyvisible', '--class', 'code']);
        windows = found.stdout.split('\n').map(line => line.trim()).filter(line => /^\d+$/u.test(line));
        if (windows.length || Date.now() >= deadline) { break; }
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (!windows.length) {
        const others = run(['search', '--onlyvisible', '--name', '.']).stdout.split('\n').filter(Boolean).length;
        throw new Error(`xdotool finds no visible VS Code window on this X display within ${waitMs} ms (${said(found)}; ${others} other named windows; ${where}). `
            + 'VS Code must draw on the display the checks run on: X11, not Wayland (runnerHelpers.ts), and the same DISPLAY.');
    }
    const own = env.VSCODE_PID ? windows.find(id => run(['getwindowpid', id]).stdout.trim() === env.VSCODE_PID) : undefined;
    const target = own ?? windows[0];
    // Without a window manager only windowfocus works; one that guards the focus answers windowactivate.
    const tried: string[] = [];
    const focused = ['windowfocus', 'windowactivate'].some(command => {
        const answer = run([command, '--sync', target]);
        if (answer.status !== 0) { tried.push(`${command}: ${said(answer)}`); }
        return answer.status === 0;
    });
    if (!focused) { throw new Error(`xdotool cannot focus the VS Code window ${target} of ${windows.join(', ')} (${tried.join('; ')}; ${where})`); }
    const pressed = run(['key', key]);
    if (pressed.status !== 0) { throw new Error(`xdotool cannot press ${key} (${said(pressed)}; ${where})`); }
}
