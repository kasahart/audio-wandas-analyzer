/**
 * The browser of one agent in the first-use check (docs/first-use-check/README.md).
 *
 * Usage: node scripts/first-use-browser.mjs URL FOLDER [PORT]
 *
 * Makes FOLDER with what the agent gets (TASK.md, recordings/), opens URL in a real Chromium and takes commands by HTTP on
 * PORT (8600). The agent sees pictures and uses a pointer and a keyboard, as a person does: no command reads the page's
 * source. Each command answers with a new picture in FOLDER/screens/; what the page downloads is in FOLDER/downloads/.
 * FOLDER.log.jsonl, beside the folder so that the agent does not have it, keeps every command with its time.
 * Ctrl+C ends it. AWA_CHROMIUM_EXECUTABLE names another Chromium.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const SIZE = { width: 1400, height: 900 };
const SETTLE_MS = 700;
const CHECK = path.join(path.dirname(fileURLToPath(import.meta.url)), '../docs/first-use-check');
const HELP = `look                  a picture of the page now
click X Y             also: doubleclick X Y, rightclick X Y
hover X Y             rest the pointer there (shows hints)
drag X1 Y1 X2 Y2      press at the first point, let go at the second
wheel DY [X Y]        scroll down by DY pixels (negative: up), at X Y if given
type TEXT             type into what has the focus
press KEY             a key or a chord: Enter, Escape, Tab, Control+z
wait SECONDS          up to 60
pick TEXT             choose an entry of the drop-down list just clicked
choose PATH [PATH]    answer the file or folder window the page opened, with paths in your folder
help                  this list`;

const [url, folderArg, portArg = '8600'] = process.argv.slice(2);
if (!url || !folderArg) {
    console.error('usage: node scripts/first-use-browser.mjs URL FOLDER [PORT]');
    process.exit(2);
}
const folder = path.resolve(folderArg), log = `${folder}.log.jsonl`;
// (On Windows the way to another drive is a whole path; `..name` is a name inside.)
const fromRoot = path.relative(path.join(CHECK, '../..'), folder);
if (!path.isAbsolute(fromRoot) && fromRoot.split(path.sep)[0] !== '..') {
    console.error(`${folder} is inside the repository, where the agent could read the answers: name a folder outside it.`);
    process.exit(2);
}
if (fs.existsSync(folder) || fs.existsSync(log)) {
    console.error(`${folder} or its log is there already: each agent gets a new folder.`);
    process.exit(2);
}
const browser = await chromium.launch({ executablePath: process.env.AWA_CHROMIUM_EXECUTABLE || undefined, args: ['--mute-audio'] });
for (const name of ['screens', 'downloads']) fs.mkdirSync(path.join(folder, name), { recursive: true });
fs.cpSync(path.join(CHECK, 'recordings'), path.join(folder, 'recordings'), { recursive: true });
fs.writeFileSync(path.join(folder, 'TASK.md'), fs.readFileSync(path.join(CHECK, 'task.md'), 'utf8').replaceAll('{port}', portArg));

const page = await browser.newPage({ viewport: SIZE, locale: 'en-US', acceptDownloads: true });
// Chromium's own folder window cannot be answered from outside; without it the page falls back to its folder input.
await page.addInitScript(() => { delete window.showDirectoryPicker; });

const { origin } = new URL(url);
let chooser = null, screen = 0, said = [];
page.on('filechooser', opened => {
    chooser = opened;
    said.push('The page opened a window to choose files or a folder. Answer it with: choose PATH');
});
page.on('download', download => {
    const name = path.basename(download.suggestedFilename());
    said.push(`The page downloaded downloads/${name}`);
    void download.saveAs(path.join(folder, 'downloads', name));
});
page.on('dialog', dialog => {
    said.push(`The page asked "${dialog.message()}"; it was answered with Cancel.`);
    void dialog.dismiss();
});
page.on('popup', popup => void popup.close());
await page.context().route(address => address.origin !== origin, route => {
    if (!route.request().isNavigationRequest()) return route.continue();
    said.push(`The page has a link to another site here, which is not part of the task and was not opened: ${route.request().url()}`);
    return route.abort();
});

const numbers = (words, least, most = least) => {
    const found = words.map(Number);
    if (found.length < least || found.length > most || !found.every(Number.isFinite)) throw new Error(`expected ${least === most ? least : `${least} to ${most}`} numbers`);
    return found;
};
const inFolder = name => {
    const target = path.resolve(folder, name);
    if (!target.startsWith(folder + path.sep) || !fs.existsSync(target)) throw new Error(`no ${name} in your folder`);
    return target;
};

const commands = {
    look: async () => undefined,
    click: async words => page.mouse.click(...numbers(words, 2)),
    doubleclick: async words => page.mouse.dblclick(...numbers(words, 2)),
    rightclick: async words => page.mouse.click(...numbers(words, 2), { button: 'right' }),
    hover: async words => page.mouse.move(...numbers(words, 2)),
    drag: async words => {
        const [x1, y1, x2, y2] = numbers(words, 4);
        await page.mouse.move(x1, y1);
        await page.mouse.down();
        await page.mouse.move(x2, y2, { steps: 12 });
        await page.mouse.up();
    },
    wheel: async words => {
        const [dy, x, y] = numbers(words, 1, 3);
        if (y !== undefined) await page.mouse.move(x, y);
        await page.mouse.wheel(0, dy);
    },
    type: async (_, text) => page.keyboard.type(text),
    press: async words => page.keyboard.press(words[0] ?? ''),
    wait: async words => page.waitForTimeout(Math.min(60, Math.max(0, numbers(words, 1)[0])) * 1000),
    pick: async (_, text) => {
        const list = page.locator('select:focus');
        if (!await list.count()) throw new Error('no drop-down list has the focus: click one first');
        await list.selectOption({ label: text }, { timeout: 2000 });
    },
    choose: async words => {
        if (!chooser) throw new Error('the page has no file window open');
        if (!words.length) throw new Error('name a path in your folder');
        await chooser.setFiles(words.map(inFolder));
        chooser = null;
    },
};

/** A drop-down list is drawn by the system, outside the page's picture: its entries are said instead. */
const openList = () => page.evaluate(() => {
    const list = document.activeElement;
    return list instanceof HTMLSelectElement ? [...list.options].filter(option => !option.disabled).map(option => option.label.trim()) : null;
});

async function run(line) {
    const [name = '', ...words] = line.trim().split(/\s+/), text = line.trim().slice(name.length).trim();
    if (name === 'help') return HELP;
    if (!Object.hasOwn(commands, name)) return `No command "${name}".\n${HELP}`;
    let failed = null;
    try { await commands[name](words, text); } catch (error) { failed = String(error?.message ?? error).split('\n')[0]; }
    await page.waitForTimeout(SETTLE_MS);
    const list = name === 'click' ? await openList() : null;
    if (list) said.push(`A drop-down list is open. Choose with: pick TEXT\n${list.map(label => `  ${label}`).join('\n')}`);
    const picture = `screens/${String(++screen).padStart(3, '0')}.png`;
    await page.screenshot({ path: path.join(folder, picture) });
    const answer = [failed === null ? '' : `Failed: ${failed}`, ...said, `Picture: ${picture}`].filter(Boolean).join('\n');
    said = [];
    fs.appendFileSync(log, `${JSON.stringify({ time: new Date().toISOString(), command: line.trim(), answer })}\n`);
    return answer;
}

// One command at a time, in the order they came.
let last = page.goto(url).then(() => run('look'));
await last;
const server = http.createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', part => { body += part; });
    request.on('end', () => {
        last = last.then(() => run(body || 'look')).catch(error => `Failed: ${error.message}`);
        void last.then(answer => response.end(`${answer}\n`));
    });
});
server.listen(Number(portArg), '127.0.0.1', () => console.log(`Ready: ${folder}\nLog: ${log}\nCommands: curl -s --data 'help' http://127.0.0.1:${portArg}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(); void browser.close().finally(() => process.exit(0)); });
