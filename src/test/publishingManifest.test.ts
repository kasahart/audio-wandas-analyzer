import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { SAMPLE_SETS } from '../shared/samples/sampleSet';
import { sampleSetText } from '../shared/samples/sampleSetText';
import { DESKTOP_SOURCE_DIALOG_EXTENSIONS } from '../shared/utils/audioTarget';

const repoRoot = path.resolve(__dirname, '../..');

function readText(relativePath: string): string {
    return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

function readJson<T>(relativePath: string): T {
    return JSON.parse(readText(relativePath)) as T;
}

test('package.json defines publish and packaging scripts for VS Code releases', () => {
    const manifest = readJson<{ scripts?: Record<string, string> }>('package.json');

    assert.equal(manifest.scripts?.['vscode:prepublish'], 'npm run compile');
    assert.equal(manifest.scripts?.['package:vsix'], 'vsce package --no-yarn');
});

test('engines.vscode is the VS Code release E2E runs, and @types/vscode stays within it', () => {
    const manifest = readJson<{ engines?: { vscode?: string }; devDependencies?: Record<string, string> }>('package.json');
    const e2eVersion = /VSCODE_VERSION = .*'(\d+)\.(\d+)\.\d+';/u.exec(readText('src/e2e/runnerHelpers.ts'));
    assert.ok(e2eVersion, 'src/e2e/runnerHelpers.ts must name the VS Code release E2E downloads');
    const [, major, minor] = e2eVersion;

    // Only the latest VS Code is supported, so the extension claims the release E2E proves it on.
    assert.equal(manifest.engines?.vscode, `^${major}.${minor}.0`);
    const types = /^[~^]?(\d+)\.(\d+)\.\d+$/u.exec(manifest.devDependencies?.['@types/vscode'] ?? '');
    assert.ok(types, '@types/vscode must be a plain version range');
    assert.equal(types[1], major);
    assert.ok(Number(types[2]) <= Number(minor), 'vsce rejects @types/vscode newer than engines.vscode');
});

test('Marketplace icon stays within the Marketplace upload limit', () => {
    const manifest = readJson<{ icon?: string }>('package.json');
    assert.ok(manifest.icon, 'package.json must name a Marketplace icon');

    // The Marketplace rejects a publish whose icon is larger than 1024 KB.
    assert.ok(fs.statSync(path.join(repoRoot, manifest.icon)).size <= 1024 * 1024);
});

test('activity bar icon takes the theme colour', () => {
    // VS Code paints the activity bar icon in the theme's colour; a fixed colour in it would not follow the theme.
    const svg = readText('media/icon.svg');
    assert.doesNotMatch(
        svg,
        /#[0-9a-f]{3,8}\b|rgb\(/iu,
        'Rule: the activity bar icon uses only currentColor (see package.json viewsContainers). Fix: replace fixed colours in media/icon.svg with currentColor.',
    );
    assert.match(svg, /currentColor/u);
});

test('package.json and verify.mjs include the GUI triggerability audit', () => {
    const manifest = readJson<{ scripts?: Record<string, string> }>('package.json');
    const verifyScript = readText('scripts/verify.mjs');

    assert.equal(manifest.scripts?.['lint:gui-triggerability'], 'node scripts/verify-gui-triggerability.js');
    assert.match(verifyScript, /npm\(\['run', 'lint:gui-triggerability'\]\)/u);
});

test('package manifest limits untrusted workspaces to user-level executable settings', () => {
    const manifest = readJson<{
        capabilities?: {
            untrustedWorkspaces?: { supported?: unknown; restrictedConfigurations?: string[]; description?: string };
            virtualWorkspaces?: unknown;
        };
    }>('package.json');
    const untrusted = manifest.capabilities?.untrustedWorkspaces;
    assert.equal(untrusted?.supported, 'limited');
    assert.deepEqual([...(untrusted?.restrictedConfigurations ?? [])].sort(), [
        'audioWandasAnalyzer.pythonCommand',
    ]);
    assert.ok(untrusted?.description, 'limited support needs a description for the Restricted Mode view');
    assert.equal(manifest.capabilities?.virtualWorkspaces, false, 'the extension reads audio through fsPath, Node fs and a child process');
});

test('package manifest does not expose obsolete full-file spectrum settings', () => {
    const manifest = readJson<{
        contributes?: { configuration?: { properties?: Record<string, { type?: string }> } };
    }>('package.json');

    assert.equal(manifest.contributes?.configuration?.properties?.['audioWandasAnalyzer.defaultPeakCount'], undefined);
});

test('package.json contributes GUI entry points for analysis', () => {
    const manifest = readJson<{
        contributes?: {
            commands?: Array<{ command: string; title: string }>;
            menus?: { 'explorer/context'?: Array<{ command: string; when?: string }> };
            viewsContainers?: { activitybar?: Array<{ id: string; title: string; icon: string }> };
            views?: Record<string, Array<{ id: string; name: string }>>;
            viewsWelcome?: Array<{ view: string; contents: string }>;
        };
    }>('package.json');

    assert.match(
        JSON.stringify(manifest.contributes?.commands ?? []),
        /"command":"audioWandasAnalyzer\.analyzeThisTarget"/,
    );
    assert.deepEqual(
        manifest.contributes?.menus?.['explorer/context']?.map((item) => item.command),
        ['audioWandasAnalyzer.analyzeThisTarget', 'audioWandasAnalyzer.analyzeThisTarget'],
    );
    assert.equal(
        manifest.contributes?.menus?.['explorer/context']?.[0]?.when,
        `resourceExtname =~ /^\\.(${DESKTOP_SOURCE_DIALOG_EXTENSIONS.join('|')})$/i`,
    );
    assert.deepEqual(manifest.contributes?.viewsContainers?.activitybar, [
        {
            id: 'audioWandasAnalyzer',
            title: '%viewsContainer.title%',
            icon: 'media/icon.svg',
        },
    ]);
    assert.deepEqual(manifest.contributes?.views?.audioWandasAnalyzer, [
        {
            id: 'audioWandasAnalyzer.welcomeView',
            name: '%views.welcomeView.name%',
        },
    ]);
    assert.equal(manifest.contributes?.viewsWelcome?.[0]?.view, 'audioWandasAnalyzer.welcomeView');
    assert.equal(manifest.contributes?.viewsWelcome?.[0]?.contents, '%viewsWelcome.contents%');
});

test('VS Code\'s "Get started" page of the extension opens with the samples, in English and Japanese (#1093)', () => {
    const manifest = readJson<{ contributes: { walkthroughs: Array<{ steps: Array<{ id: string; description: string; media: { markdown: string } }> }> } }>('package.json');
    const [walkthrough] = manifest.contributes.walkthroughs;
    assert.deepEqual(walkthrough.steps.map(step => step.id), ['samples', 'own']);
    for (const [bundle, locale, suffix] of [['package.nls.json', 'en', '.md'], ['package.nls.ja.json', 'ja', '.nls.ja.md']] as const) {
        assert.match(readJson<Record<string, string>>(bundle)['walkthrough.samples.description'], /\]\(command:audioWandasAnalyzer\.openSamples\)/u);
        for (const step of walkthrough.steps) assert.ok(readText(step.media.markdown.replace(/\.md$/u, suffix)).length > 0);
        // The page says of each set what the question that follows it says.
        const media = readText(walkthrough.steps[0].media.markdown.replace(/\.md$/u, suffix));
        for (const set of SAMPLE_SETS) {
            const words = sampleSetText(set.id, getStrings(locale));
            assert.ok(media.includes(`- **${words.tag} · ${words.title}**<br>${words.text}\n`), `Rule: a sample set has the same words everywhere. Fix: media/walkthrough/samples${suffix}: ${words.tag} · ${words.title} · ${words.text}`);
        }
    }
});

test('NLS bundles cover all %placeholders% used in package.json', () => {
    const manifestRaw = readText('package.json');
    const placeholders = new Set<string>();
    const re = /%([\w.]+)%/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(manifestRaw)) !== null) { placeholders.add(m[1]); }
    const en = readJson<Record<string, string>>('package.nls.json');
    const ja = readJson<Record<string, string>>('package.nls.ja.json');
    for (const key of placeholders) {
        assert.ok(key in en, `package.nls.json is missing key: ${key}`);
        assert.ok(key in ja, `package.nls.ja.json is missing key: ${key}`);
    }
    // 逆方向: NLS バンドルにあるキーは package.json でも使われていることを確認
    for (const key of Object.keys(en)) {
        assert.ok(placeholders.has(key), `package.nls.json key not referenced in package.json: ${key}`);
    }
    // 英日のキー集合が一致
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ja).sort(),
        'package.nls.json and package.nls.ja.json must share the same keys');
});

test('README avoids relative markdown links that break Marketplace packaging', () => {
    const readme = readText('README.md');
    const relativeMarkdownLinks = readme.match(/\]\((?!https?:\/\/|mailto:|#)[^)]+\)/g) ?? [];

    assert.deepEqual(relativeMarkdownLinks, []);
});

test('.vscodeignore excludes development-only assets from the published VSIX', () => {
    const vscodeIgnore = readText('.vscodeignore');

    for (const entry of [
        '.pytest_cache/**',
        '.superpowers/**',
        '.venv/**',
        '.devcontainer/**',
        '.vscode/**',
        'docs/**',
        'node_modules/**',
        'plot_helper/**',
        'src/**',
        'dist/e2e/**',
        'dist/test/**',
        'dist/testing/**',
        'scripts/**',
        '.agents/**',
        'AGENTS.md',
        'media/debug.wav',
        'media/debug/**',
        '**/__pycache__/**',
        'python-backend/conftest.py',
        'python-backend/__pycache__/**',
        'python-backend/.pytest_cache/**',
        'python-backend/test_*.py',
        // The fixtures both implementations' tests read (pick_cases.json): test data, not the backend.
        'python-backend/tests/**',
    ]) {
        assert.match(vscodeIgnore, new RegExp(`(^|\\n)${entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\n|$)`));
    }
});

test('a workflow that may write runs actions pinned to commits, with their version beside them', () => {
    const folder = '.github/workflows';
    const writing = fs.readdirSync(path.join(repoRoot, folder)).map(name => `${folder}/${name}`)
        .filter(file => /^ +[\w-]+: write\b|^ *permissions:.*\bwrite/mu.test(readText(file)));
    // The ones known to hold a token that writes: the search above must keep finding them.
    for (const name of ['claude', 'claude-code-review', 'pages', 'python-pins', 'release', 'report-scheduled-ci']) assert.ok(writing.includes(`${folder}/${name}.yml`), name);
    for (const file of writing) {
        // A workflow of this repository (uses: ./…) is not another's code.
        const used = [...readText(file).matchAll(/uses: ((?!\.\/).+)/gu)].map(match => match[1]);
        assert.ok(used.length > 0, file);
        for (const action of used) assert.match(action, /^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/u, `Rule: this workflow may write to the repository or holds a token, and a tag such as v7 can be moved to other code. Fix: in ${file} write the commit, then "# v<version>".`);
    }
});
