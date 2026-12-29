/**
 * 「レシピをまとめて書き出す」: the chain found on a few recordings, taken out to run over many outside the app.
 * A folder bundle: the Recipe (one per channel when the targets are channels of recordings, starting with
 * get_channel, as the report's), targets.csv (each recording's path below the folder, its channel and Recipe,
 * calibration, and the CSV's sample id), run_recipe.py (the wandas public API only) and a README. Nothing runs in the app.
 */
import type { AppliedCalibration } from '../analysis/calibrationModel';
import type { RecipeDocument } from '../recipe/recipeSelection';
import { withChannel } from '../recipe/channelSelection';
import { SKIPPED_ENDS_S } from '../recipe/eventExclusion';
import { recipeNodes } from '../recipe/recipeSteps';
import { SETTLING_S, settles, withSettledStart } from '../recipe/settledStart';
import { recordingKey, type DatasetRow } from '../dataset/datasetTable';
import { CSV_SOURCE_PY, RUN_RECIPE_PY } from './runRecipeScript';
import { csvFile, csvList } from '../utils/csv';

export interface BatchFile { name: string; text: string }

export interface BatchInput {
    /** The Recipe as it runs (bypassed steps left out). */
    recipe: RecipeDocument;
    recipeName: string;
    /** The rows to run on (the table's filtered rows, or all), and every row, to tell a whole recording from one of its channels. */
    rows: readonly DatasetRow[];
    allRows: readonly DatasetRow[];
    rootPath: string;
    /** The folder as the user's machine names it, for the README's command; empty when unknown (the Web's picked folder). */
    runRoot?: string;
    /** The CSV's sample id column, copied into targets.csv when the CSV has one. */
    idColumn?: string;
    /** The calibrations that apply to a file's channels (undefined: not known, its header is not in yet). */
    calibrations(filePath: string): readonly AppliedCalibration[] | undefined;
    now: Date;
}

/** How many recordings and channels a target set is ("絞り込んだ n 本 (m ch)"). */
export function batchCount(rows: readonly DatasetRow[]): { recordings: number; channels: number } {
    return { recordings: new Set(rows.map(row => row.filePath)).size, channels: rows.length };
}

export interface BatchTarget { filePath: string; path: string; channel: number | null; recipe: string; id: string }

/**
 * One target per recording whose channels are all among the rows (or that has one channel): its channels
 * together, with the Recipe as it is. A recording only some of whose channels are there: one target per
 * channel, with that channel's Recipe.
 */
export function batchTargets(input: Pick<BatchInput, 'rows' | 'allRows' | 'rootPath' | 'idColumn' | 'recipeName'> & Partial<Pick<BatchInput, 'recipe'>>): BatchTarget[] {
    // A Recipe that compares two channels of a recording names its own (withChannel leaves it): whole recordings.
    const ownPair = !!input.recipe && withChannel(input.recipe, 1) === input.recipe;
    const chosen = new Set(input.rows.map(row => row.key));
    const whole = new Map<string, boolean>();
    for (const row of input.allRows) whole.set(row.filePath, (whole.get(row.filePath) ?? true) && chosen.has(row.key));
    const targets: BatchTarget[] = [];
    const seen = new Set<string>();
    for (const row of input.rows) {
        const all = whole.get(row.filePath) ?? true;
        const channel = ownPair || all || (row.channels ?? 1) <= 1 ? null : row.ch;
        const key = `${row.filePath}#${channel ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        targets.push({
            filePath: row.filePath,
            path: recordingKey(row.filePath, input.rootPath), channel, recipe: recipeFile(input.recipeName, channel),
            id: input.idColumn ? row.attributes?.[input.idColumn] ?? '' : '',
        });
    }
    return targets;
}

const TARGET_COLUMNS = ['path', 'channel', 'recipe', 'factor', 'unit', 'reference', 'content_id'];
/** The CSV's id column as targets.csv names it: one called path, channel or the like would hide the column run_recipe.py reads. */
const idHeader = (column: string): string => (TARGET_COLUMNS.includes(column.trim().toLowerCase()) ? `id_${column}` : column);
const recipeFile = (name: string, channel: number | null): string => `${name}${channel ? `.ch${channel}` : ''}.recipe.json`;

/**
 * A target's calibration as targets.csv holds it: factor, unit, reference (0 dB) and the content of the file it was
 * entered for, one each, or for a recording of several channels one a channel joined with ';' (quoted as in a CSV
 * where a unit has one in it). Blank: uncalibrated, or the file holds its own (a .wdf), which the
 * script gets by loading it. `without`: the target's channels (from 1) with no calibration, null for all of them.
 */
function calibrationCells(target: BatchTarget, channels: number, calibrations: readonly AppliedCalibration[]): { cells: string[]; without: number[] | null } {
    const wanted = target.channel ? [target.channel - 1] : Array.from({ length: Math.max(channels, 1, ...calibrations.map(item => item.channelIndex + 1)) }, (_, index) => index);
    const found = wanted.map(index => calibrations.find(item => item.channelIndex === index));
    const entered = found.map(item => (item && item.source !== 'embedded' ? item : undefined));
    const column = (cell: (item: AppliedCalibration) => string): string => {
        const values = entered.map(item => (item ? cell(item) : ''));
        return !entered.some(Boolean) ? '' : values.length > 1 ? csvList(values) : values[0];
    };
    const without = wanted.filter((_, at) => !found[at]).map(index => index + 1);
    return { cells: [column(item => String(item.factor)), column(item => item.unit), column(item => String(item.referenceValue)), column(item => item.sourceContentId ?? '')], without: found.some(Boolean) ? without : null };
}

export function batchFolderName(recipeName: string, now: Date): string {
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${recipeName}_batch_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export function batchBundle(input: BatchInput): { folder: string; files: BatchFile[] } {
    const targets = batchTargets(input);
    const channels = [...new Set(targets.map(target => target.channel))];
    const recipes = channels.map(channel => ({
        name: recipeFile(input.recipeName, channel),
        text: JSON.stringify(withSettledStart(channel ? withChannel(input.recipe, channel) : input.recipe), null, 2) + '\n',
    }));
    const channelsOf = new Map(input.allRows.map(row => [row.filePath, row.channels ?? 1]));
    const calibrated = targets.map(target => ({ target, ...calibrationCells(target, channelsOf.get(target.filePath) ?? 1, input.calibrations(target.filePath) ?? []) }));
    const header = [...TARGET_COLUMNS, ...(input.idColumn ? [idHeader(input.idColumn)] : [])];
    const targetsCsv = csvFile(header, calibrated.map(({ target, cells }) => [target.path, target.channel ? String(target.channel) : '', target.recipe, ...cells, ...(input.idColumn ? [target.id] : [])]));
    const files = [...recipes, { name: 'targets.csv', text: targetsCsv }, { name: 'run_recipe.py', text: RUN_RECIPE_PY }, { name: 'csv_source.py', text: CSV_SOURCE_PY }, { name: 'README.txt', text: readme(input, targets.length, channels, uncalibratedOf(input, calibrated)) }];
    return { folder: batchFolderName(input.recipeName, input.now), files };
}

/**
 * The wandas versions run_recipe.py accepts, read from the script itself (REQUIRES_WANDAS ≤ version < BEFORE_WANDAS),
 * so the README's install line cannot name another range than the script checks (#854: a README that said only
 * ">=" installed a newer wandas, which the script then refused).
 */
export function scriptWandasRange(script: string = RUN_RECIPE_PY): { from: string; before: string } {
    const read = (name: string): string => {
        const found = new RegExp(`(?:^|\\n)${name} = \\((\\d+), (\\d+), (\\d+)\\)\\r?\\n`).exec(script);
        if (!found) throw new Error(`run_recipe.py has no ${name} = (x, y, z): the README needs it for its install line.`);
        return found.slice(1).join('.');
    };
    return { from: read('REQUIRES_WANDAS'), before: read('BEFORE_WANDAS') };
}

/** The extras of wandas the Recipe's operations need, by the script's own table (EXTRAS), so the README's install line has what the script asks for. */
export function scriptExtras(recipe: RecipeDocument, script: string = RUN_RECIPE_PY): string[] {
    const table = [...script.matchAll(/^ {4}\("(\w+)", "\w+", "([\w ]+)"\),\r?$/gmu)];
    if (!table.length) throw new Error('run_recipe.py has no EXTRAS = (("extra", "module", "operations"), …): the README needs it for its install line.');
    const names = recipeNodes(recipe).map(node => node.operation.split('.').at(-1) ?? '');
    return table.filter(([, , starts]) => starts.split(' ').some(start => names.some(name => name.startsWith(start)))).map(([, extra]) => extra);
}

/** At most this many recordings are named in the README; targets.csv has them all. */
const NAMED = 20;

/** The targets that run uncalibrated, by name ("two.wav ch2"), and those whose calibration the app had not read yet. A .wdf with nothing entered is neither: the file says it. */
function uncalibratedOf(input: BatchInput, targets: ReadonlyArray<{ target: BatchTarget; without: number[] | null }>): { without: string[]; unread: string[] } {
    const name = ({ target, without }: typeof targets[number]): string => target.path + (target.channel ? ` ch${target.channel}` : without ? ` ${without.map(channel => `ch${channel}`).join(', ')}` : '');
    const said = targets.filter(({ target, without }) => (!without || without.length) && !target.path.toLowerCase().endsWith('.wdf'));
    const read = ({ target }: typeof targets[number]): boolean => input.calibrations(target.filePath) !== undefined;
    return { without: said.filter(read).map(name), unread: said.filter(item => !read(item)).map(name) };
}

function readme(input: BatchInput, count: number, channels: ReadonlyArray<number | null>, uncalibrated: { without: readonly string[]; unread: readonly string[] }): string {
    const recipes = channels.map(channel => recipeFile(input.recipeName, channel)).join(', ');
    const known = input.runRoot ?? input.rootPath;
    const root = known || '<録音のフォルダ>';
    const wandas = scriptWandasRange();
    const settling = recipeNodes(input.recipe).some(node => settles(node.operation));
    const extras = ['io', ...scriptExtras(input.recipe)].join(',');
    const named = (paths: readonly string[], more: (n: number) => string): string => paths.slice(0, NAMED).map(path => `\n    ${path}`).join('') + (paths.length > NAMED ? `\n    ${more(paths.length - NAMED)}` : '');
    const ja = (n: number): string => `ほか ${n} 件`, en = (n: number): string => `and ${n} more`;
    const install = `pip install -U "wandas[${extras}]>=${wandas.from},<${wandas.before}"`;
    return `レシピをまとめて実行する（WaveGaze Audio Analyzer で書き出し）
==============================================================

中身
- ${recipes}: wandas の Recipe。チャンネルごとのものは get_channel から始まります。
- targets.csv: 実行する ${count} 件。録音の相対パス、チャンネル（空欄は全チャンネル）、使う Recipe、校正（係数 factor、単位 unit、0 dB の基準値 reference、校正したときのファイルの中身 content_id。チャンネルごとの値は ; で区切り）${input.idColumn ? `、${idHeader(input.idColumn)}` : ''}。
- run_recipe.py: wandas の公開 API だけで、targets.csv の録音を校正し、Recipe を順に掛けます。csv_source.py は、CSV の録音の文字コード、区切り、見出しの行を見分けます。
- アプリの中では何も実行していません。

実行（wandas ${wandas.from} 以上 ${wandas.before} 未満。[${extras}] は WDF の保存と、この Recipe に要る追加の部品）
  ${install}
  python run_recipe.py --root "${root}" --out outputs --jobs 4

校正
- 校正した録音は、アプリと同じ係数、単位、基準値を with_calibration で与えてから計算します。.wdf が自分で持つ校正は、読み込むとそのまま効きます。校正したときと中身の違うファイルは、計算せずにエラーにします。${uncalibrated.without.length ? `\n- 次の ${uncalibrated.without.length} 件は、校正していません。値は録音の数値のまま（フルスケール基準）で、音圧などの物理量ではありません。${named(uncalibrated.without, ja)}` : ''}${uncalibrated.unread.length ? `\n- 次の ${uncalibrated.unread.length} 件は、書き出したときに校正をまだ読めていませんでした。校正していないものとして計算します。${named(uncalibrated.unread, ja)}` : ''}

結果
- outputs/ に録音ごとの出力（WDF。wandas.load で読み戻せます）。
- outputs/results_index.csv に、録音ごとの成否と、失敗の原因。失敗があっても残りは続けます。
- 録音の始めから終わりまでを計算した値です。アプリの図は始めと終わりの ${SKIPPED_ENDS_S} 秒を使わないので、値が少し違います。${settling ? `\n- シャープネスは、アプリの図と同じく、計算が立ち上がる始めの ${SETTLING_S} 秒を Recipe の trim で除きます。それより短い録音は値が残らず、エラーになります。` : ''}

------------------------------------------------------------------

Running the Recipe over many recordings (exported by WaveGaze Audio Analyzer)

Contents
- ${recipes}: the wandas Recipe; a channel's starts with get_channel.
- targets.csv: the ${count} targets: each recording's path relative to the folder, its channel (blank: all channels), the Recipe to use, its calibration (factor, unit, reference for 0 dB, and content_id, the content of the file it was entered for; one a channel, joined with ;)${input.idColumn ? `, and ${idHeader(input.idColumn)}` : ''}.
- run_recipe.py: calibrates every recording in targets.csv and applies the Recipe to it, with the wandas public API only. csv_source.py tells it a CSV recording's encoding, delimiter and row of names.
- Nothing was run in the app.

Run (wandas ${wandas.from} or later, before ${wandas.before}, with [${extras}]: what saving WDF and this Recipe need)
  ${install}
  python run_recipe.py --root "${known || '<the recordings folder>'}" --out outputs --jobs 4

Calibration
- A calibrated recording is given the app's factor, unit and reference with with_calibration before the Recipe runs. A calibration a .wdf holds itself comes with the file. A file with other content than it was calibrated with is an error, not computed.${uncalibrated.without.length ? `\n- Uncalibrated (${uncalibrated.without.length}): the values are of the numbers in the file (relative to full scale), not of a physical quantity such as sound pressure.${named(uncalibrated.without, en)}` : ''}${uncalibrated.unread.length ? `\n- Calibration not read yet when this was exported (${uncalibrated.unread.length}): computed as uncalibrated.${named(uncalibrated.unread, en)}` : ''}

Results
- outputs/: one output per recording (WDF; read it back with wandas.load).
- outputs/results_index.csv: per recording, whether it ran and what made it fail if not. A failure does not stop the rest.
- The values are of each recording whole. The app's plots leave out the first and last ${SKIPPED_ENDS_S} s, so theirs differ a little.${settling ? `\n- A sharpness leaves out its first ${SETTLING_S} s, where the calculation is still settling, by the Recipe's trim, as the app's plots do. A recording no longer than that has no value left and is an error.` : ''}
`;
}
