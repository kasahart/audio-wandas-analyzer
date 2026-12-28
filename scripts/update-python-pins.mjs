#!/usr/bin/env node
// Regenerates python-backend/constraints.txt with the uv command written at its top, and keeps the lines above the
// pins (uv writes the file anew). `--upgrade` moves every pin to its newest version; without it only what
// pyproject.toml asks for moves. .github/workflows/python-pins.yml runs it once a week. Needs uv (pip install uv).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'python-backend', 'constraints.txt');

/** The comment lines a pins file begins with, and the uv command among them, split into its arguments. */
export function headOf(text) {
    const head = text.match(/^(?:#.*\r?\n)*/)[0];
    const command = head.match(/^#\s+(uv pip compile .+)$/m)?.[1].trim().split(/\s+/);
    if (!command) throw new Error('python-backend/constraints.txt: its first lines hold no "uv pip compile …" command. Fix: write it back there.');
    return { head, command };
}

function main() {
    const { head, command: [uv, ...args] } = headOf(readFileSync(FILE, 'utf8'));
    const run = spawnSync(uv, [...args, ...process.argv.slice(2)], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
    if (run.error) throw new Error(`uv did not start (${run.error.message}). Fix: pip install uv`);
    if (run.status !== 0) { process.exitCode = 1; return; }
    writeFileSync(FILE, head + readFileSync(FILE, 'utf8'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
