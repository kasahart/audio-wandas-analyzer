#!/usr/bin/env node
// Keeps values that must live in several files in step with their single source:
//   - Python runtime dependencies: pyproject.toml [project].dependencies
//   - The dev tools' versions: python-backend/constraints.txt (every documented setup command installs with it)
//   - Browser session limits: python-backend/browser_service.py (README tables, browserAbout*Limits, and the copy
//     the browser page reads, src/shared/protocol/generated/browserLimits.ts)
// `--write` regenerates the README limit tables and browserLimits.ts; without it the script only checks (used by verify).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(join(root, relative), 'utf8');
const write = process.argv.includes('--write');
const problems = [];

// --- Python dependencies -------------------------------------------------------------------
const pyproject = read('pyproject.toml');
const dependencyBlock = /^dependencies = \[([\s\S]*?)^\]/m.exec(pyproject);
if (!dependencyBlock) throw new Error('pyproject.toml: [project].dependencies not found');
const dependencies = [...dependencyBlock[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
const requirementName = requirement => requirement.split(/[[<>=!~ ]/)[0];
const versionTuple = text => { const parts = text.split('.').map(Number); while (parts.length < 3) parts.push(0); return parts; };

const requirementsTxt = read('python-backend/requirements.txt').split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));
if (JSON.stringify([...requirementsTxt].sort()) !== JSON.stringify([...dependencies].sort())) {
    problems.push(`python-backend/requirements.txt must list exactly the pyproject dependencies: ${dependencies.join(', ')}`);
}
for (const readme of ['README.md', 'README.ja.md']) {
    const install = read(readme).split('\n').find(line => line.startsWith('pip install "'));
    const quoted = install ? [...install.matchAll(/"([^"]+)"/g)].map(match => match[1]).sort() : [];
    if (JSON.stringify(quoted) !== JSON.stringify([...dependencies].sort())) {
        problems.push(`${readme}: the pip install line must quote exactly the pyproject dependencies`);
    }
}
const environment = read('src/extension/pythonEnvironment.ts');
const probed = [...environment.matchAll(/distribution: '([^']+)',/g)].map(match => match[1]);
const unprobed = dependencies.map(requirementName).filter(name => !probed.includes(name));
if (unprobed.length) problems.push(`pythonEnvironment.ts: REQUIRED_PACKAGES has no record for ${unprobed.join(', ')}`);
for (const block of environment.matchAll(/distribution: '([^']+)',\s*requirement: '([^']+)',\s*minimum: \[([^\]]*)\],(?:\s*maximum: \[([^\]]*)\],)?/g)) {
    const [, distribution, requirement, minimum, maximum] = block;
    const declared = dependencies.find(dependency => requirementName(dependency) === distribution);
    if (declared !== requirement) {
        problems.push(`pythonEnvironment.ts: ${distribution} requirement '${requirement}' differs from pyproject '${declared}'`);
        continue;
    }
    const lower = /(?:^|,)\s*>=\s*([\d.]+)/.exec(requirement.replace(/^[^<>=!~]*/, ''));
    const upper = /(?:^|,)\s*<\s*([\d.]+)/.exec(requirement.replace(/^[^<>=!~]*/, ''));
    const tuple = text => text.split(',').map(value => Number(value.trim()));
    if (!lower || JSON.stringify(tuple(minimum)) !== JSON.stringify(versionTuple(lower[1]))) {
        problems.push(`pythonEnvironment.ts: ${distribution} minimum [${minimum}] does not match '${requirement}'`);
    }
    if (JSON.stringify(maximum ? tuple(maximum) : null) !== JSON.stringify(upper ? versionTuple(upper[1]) : null)) {
        problems.push(`pythonEnvironment.ts: ${distribution} maximum [${maximum ?? ''}] does not match '${requirement}'`);
    }
}

// --- Documented setup installs what CI installs ------------------------------------------
// pyproject.toml gives only lower bounds for the dev tools (ruff, pyright, pytest); CI pins them with
// python-backend/constraints.txt. Every setup command we document must use the same pins, or a fresh checkout can
// get a newer tool whose results differ from CI's.
const CONSTRAINTS = '-c python-backend/constraints.txt';
for (const file of ['AGENTS.md', 'CONTRIBUTING.md', 'docs/developer-guide.md', 'docs/developer-guide.ja.md', 'scripts/verify.mjs', '.devcontainer/devcontainer.json',
    '.github/workflows/claude-code-review.yml', '.github/workflows/claude.yml', '.github/workflows/copilot-setup-steps.yml', '.claude/hooks/session-start.sh', 'python-backend/requirements.txt']) {
    read(file).split('\n').forEach((line, index) => {
        for (const command of line.matchAll(/pip install[^|;&`]*\[dev\]/g)) {
            if (!command[0].includes(CONSTRAINTS)) problems.push(`${file}:${index + 1}: "${command[0]}" installs the dev tools without CI's pins; write it as: pip install ${CONSTRAINTS} -e ".[dev]"`);
        }
    });
}

// --- Browser limits ------------------------------------------------------------------------
const browserService = read('python-backend/browser_service.py');
const constants = { MIB: 1024 * 1024 };
for (const [, name, expression] of browserService.matchAll(/^([A-Z_]+) = ([\d *A-Z_]+)$/gm)) {
    constants[name] = expression.split('*').map(term => term.trim()).reduce((product, term) => product * (/^\d+$/.test(term) ? Number(term) : constants[term]), 1);
    if (!Number.isFinite(constants[name])) throw new Error(`browser_service.py: cannot evaluate ${name}`);
}
const mib = bytes => bytes / constants.MIB;
const khz = hz => hz / 1000;
// Decoded audio is cached as float32 (analysis_engine.AUDIO_CACHE_DTYPE); the budget reads as minutes of 48 kHz stereo.
const stereoMinutes = Math.floor(constants.MAX_TOTAL_DECODED_BYTES / (48000 * 2 * 4) / 60);
const limitRows = {
    'README.md': [
        '| Limit | Browser version |',
        '| --- | --- |',
        '| Formats | WAV, FLAC, OGG, OGA, Opus, MP3, AIFF, AU, SND, CAF, W64, RF64, CSV |',
        `| Per file | Up to ${mib(constants.MAX_INPUT_BYTES)} MiB; tried with mono and stereo files |`,
        `| Sample rate | ${khz(constants.MIN_SAMPLE_RATE_HZ)}–${khz(constants.MAX_SAMPLE_RATE_HZ)} kHz |`,
        `| Comparison | Up to ${constants.MAX_SOURCES} tracks, ${mib(constants.MAX_TOTAL_INPUT_BYTES)} MiB of input files and about ${stereoMinutes} minutes of 48 kHz stereo audio in total |`,
        `| WAV export | Uncalibrated audio, 16-bit PCM of a file of 16 bits or less, else 32-bit float; up to ${mib(constants.MAX_EXPORT_BYTES)} MiB in total |`,
    ],
    'README.ja.md': [
        '| 制限 | ブラウザー版 |',
        '| --- | --- |',
        '| 形式 | WAV、FLAC、OGG、OGA、Opus、MP3、AIFF、AU、SND、CAF、W64、RF64、CSV |',
        `| 1 ファイル | ${mib(constants.MAX_INPUT_BYTES)} MiB まで（動作を確かめたのはモノラルとステレオ） |`,
        `| サンプリング周波数 | ${khz(constants.MIN_SAMPLE_RATE_HZ)}–${khz(constants.MAX_SAMPLE_RATE_HZ)} kHz |`,
        `| 比較 | 最大 ${constants.MAX_SOURCES} トラック、入力ファイルの合計 ${mib(constants.MAX_TOTAL_INPUT_BYTES)} MiB・48 kHz ステレオで合計約 ${stereoMinutes} 分まで |`,
        `| WAV 出力 | 校正を適用しない音声（16 bit のファイルは 16 bit PCM、ほかは 32 bit float）、合計 ${mib(constants.MAX_EXPORT_BYTES)} MiB まで |`,
    ],
};
// The browser page's About panel repeats the same limits in both languages.
const strings = read('src/shared/i18n/strings.ts');
const aboutLimits = {
    browserAboutFileLimits: {
        en: `Each file: up to ${mib(constants.MAX_INPUT_BYTES)} MiB.`,
        ja: `1ファイル: ${mib(constants.MAX_INPUT_BYTES)} MiBまで`,
    },
    browserAboutSessionLimits: {
        en: `Comparison: up to ${constants.MAX_SOURCES} tracks, ${mib(constants.MAX_TOTAL_INPUT_BYTES)} MiB of input and about ${stereoMinutes} min of 48 kHz stereo in total.`,
        ja: `比較: 最大${constants.MAX_SOURCES}トラック・入力合計${mib(constants.MAX_TOTAL_INPUT_BYTES)} MiB・48 kHzステレオで合計約${stereoMinutes}分まで`,
    },
};
for (const [key, fragments] of Object.entries(aboutLimits)) {
    const hints = [...strings.matchAll(new RegExp(`${key}: '([^']*)'`, 'g'))].map(match => match[1]);
    for (const [language, fragment] of Object.entries(fragments)) {
        if (!hints.includes(fragment)) problems.push(`strings.ts: the ${language} ${key} must say "${fragment}"`);
    }
}
const START = '<!-- browser-limits:start (generated by scripts/check-single-sources.mjs --write) -->';
const END = '<!-- browser-limits:end -->';
for (const [readme, rows] of Object.entries(limitRows)) {
    const text = read(readme);
    const start = text.indexOf(START), end = text.indexOf(END);
    if (start < 0 || end < start) { problems.push(`${readme}: browser limit markers are missing`); continue; }
    const expected = `${START}\n${rows.join('\n')}\n${END}`;
    if (text.slice(start, end + END.length) === expected) continue;
    if (write) writeFileSync(join(root, readme), text.slice(0, start) + expected + text.slice(end + END.length));
    else problems.push(`${readme}: browser limit table is out of date; run node scripts/check-single-sources.mjs --write`);
}

// The page's own copy (#884): its pre-checks and a recording's budget must not wait for Python to start, so the
// values browser_limits() publishes are written into the bundle. Each key is read from that function's body.
const published = /^def browser_limits\(\)[^\n]*\n\s+return \{\n([\s\S]*?)^\s+\}/m.exec(browserService);
if (!published) throw new Error('browser_service.py: browser_limits() must return one dict literal of "key": CONSTANT lines');
const limitLines = published[1].split('\n').filter(line => line.trim()).map(line => {
    const entry = /^\s+"(\w+)": ([A-Z_]+),$/.exec(line);
    if (!entry || !Number.isSafeInteger(constants[entry[2]])) throw new Error(`browser_service.py: cannot read the browser_limits() line "${line.trim()}"`);
    return `    ${entry[1]}: ${constants[entry[2]]},`;
});
const LIMITS_TS = 'src/shared/protocol/generated/browserLimits.ts';
const limitsTs = [
    '// Generated by scripts/check-single-sources.mjs from browser_limits() in python-backend/browser_service.py.',
    '// Do not edit; change the Python constants and run `node scripts/check-single-sources.mjs --write`.',
    "import type { BrowserLimits } from './backendProtocolSchema';",
    '',
    '/** The browser session limits, known to the page before Python starts (the Worker enforces the same constants). */',
    'export const BROWSER_LIMITS: BrowserLimits = {',
    ...limitLines,
    '};',
    '',
].join('\n');
let currentLimitsTs = '';
try { currentLimitsTs = read(LIMITS_TS); } catch { /* not written yet */ }
if (currentLimitsTs !== limitsTs) {
    if (write) writeFileSync(join(root, LIMITS_TS), limitsTs);
    else problems.push(`${LIMITS_TS}: the page's copy of the browser limits is out of date; run node scripts/check-single-sources.mjs --write`);
}

if (problems.length) {
    console.error(problems.map(problem => `✗ ${problem}`).join('\n'));
    console.error('\nRule: these values have one source each (the top of scripts/check-single-sources.mjs names them). Fix: change the source, then make each copy above match it; never change only a copy.');
    process.exit(1);
}
console.log('Dependency pins and browser limits match their single sources');
