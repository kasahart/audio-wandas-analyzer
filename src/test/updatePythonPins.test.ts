import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(__dirname, '..', '..');
const script = pathToFileURL(path.join(repoRoot, 'scripts', 'update-python-pins.mjs')).href;

test('the command that regenerates the Python pins is read from the top of constraints.txt, with the lines to keep', () => {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `import { readFileSync } from 'node:fs';
        import { headOf } from ${JSON.stringify(script)};
        console.log(JSON.stringify(headOf(readFileSync('python-backend/constraints.txt', 'utf8'))));`], { cwd: repoRoot, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const { head, command } = JSON.parse(run.stdout) as { head: string; command: string[] };
    const fix = 'Rule: the pins are made for every Python at once, from built packages, in the file the command stands in. Fix: the "uv pip compile" line at the top of python-backend/constraints.txt';
    assert.ok(head.split('\n').slice(0, -1).every(line => line.startsWith('#')), 'Fix: headOf in scripts/update-python-pins.mjs (it keeps comment lines only)');
    assert.deepEqual(command.slice(0, 4), ['uv', 'pip', 'compile', 'pyproject.toml'], fix);
    for (const part of ['--universal', '--only-binary', 'python-backend/constraints.txt']) assert.ok(command.includes(part), `${part} is missing. ${fix}`);
});
