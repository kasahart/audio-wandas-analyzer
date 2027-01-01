import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';

const RULE = 'Rule: the words say what was computed, and of what; no cause, no verdict, and no field of use taken for granted (docs/design-spec.md D18). ';

/** Words that judge a recording, or say of a level what only a listener can. */
const JUDGING: Record<'en' | 'ja', RegExp> = {
    en: /\b(?:louder|quieter|anomal(?:y|ies|ous)|abnormal|fault(?:y|s)?|defect(?:s|ive)?|odd one|normal fan|(?:than|from) (?:the )?usual)\b/iu,
    ja: /異常|異音|正常な|不具合|不良品|良品|おかしい|違うもの|ふだん/u,
};

/** Every text of a language's strings, by key (the lists of texts too). */
function texts(value: unknown, key: string): Array<[string, string]> {
    if (typeof value === 'string') return [[key, value]];
    return value && typeof value === 'object' ? Object.entries(value).flatMap(([name, item]) => texts(item, key ? `${key}.${name}` : name)) : [];
}

for (const language of ['en', 'ja'] as const) {
    test(`no text on screen judges a recording (${language}, #1404)`, () => {
        const said = texts(getStrings(language), '').filter(([, text]) => JUDGING[language].test(text));
        assert.deepEqual(said, [], `${RULE}Fix: these texts in src/shared/i18n/strings.ts: say the level, the median, the sound added.`);
    });
}

test('nor do the pages a newcomer reads first: the walkthrough, the extension\'s own words and the README (#1404)', () => {
    const root = join(__dirname, '..', '..');
    for (const [file, language] of [['README.md', 'en'], ['README.ja.md', 'ja'], ['package.nls.json', 'en'], ['package.nls.ja.json', 'ja'], ['media/walkthrough/samples.md', 'en'], ['media/walkthrough/samples.nls.ja.md', 'ja']] as const) {
        const lines = readFileSync(join(root, file), 'utf8').split('\n').filter(line => JUDGING[language].test(line));
        assert.deepEqual(lines, [], `${RULE}Fix: these lines of ${file}.`);
    }
});

/** What a guide says of something else than the user's recordings or the app's numbers, by name. */
const MEANT_OTHERWISE = [
    { file: 'docs/own-data.md', words: 'an anomaly detector', why: 'the kind of program whose scores a table can hold' },
    { file: 'docs/own-data.ja.md', words: '異常検知モデル', why: 'the kind of program whose scores a table can hold' },
];

test('nor do the guides to one\'s own data and to the controls, and the files of the display rules (#1459)', () => {
    const root = join(__dirname, '..', '..');
    const rules = readdirSync(join(root, 'docs', 'display-rules')).map(name => [`docs/display-rules/${name}`, 'ja'] as const);
    assert.ok(rules.length > 0, 'the files of the display rules are read');
    for (const [file, language] of [['docs/own-data.md', 'en'], ['docs/own-data.ja.md', 'ja'], ['docs/user-guide.md', 'en'], ['docs/user-guide.ja.md', 'ja'], ...rules] as const) {
        let text = readFileSync(join(root, file), 'utf8');
        for (const { words } of MEANT_OTHERWISE.filter(item => item.file === file)) {
            assert.ok(text.includes(words), `${RULE}Fix: ${file} no longer says "${words}": take it out of MEANT_OTHERWISE.`);
            text = text.replaceAll(words, '');
        }
        assert.deepEqual(text.split('\n').filter(line => JUDGING[language].test(line)), [], `${RULE}Fix: these lines of ${file}: say the median, or, where another thing is meant, use another word.`);
    }
});
