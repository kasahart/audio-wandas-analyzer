import { t, tt, type ChartContract } from '../model';

/**
 * レポートのフォルダ。報告.csv・定義.json は言葉だけを書く（どの録音を、どの基準と、どの区間で比べたか）。図（図.png、
 * 図.csv）は、比較台に出ている図を図のサービスが書き出したもので、このモジュールは数を作らない
 *。
 */
export const reportFiles: ChartContract = {
    chart: {
        id: 'report-files', name: 'レポートのフォルダ（報告.csv・定義.json は言葉だけ。図は比較台の図の書き出し）',
        paintedBy: ['src/webview/runtime/compare/compareReport.ts:reportCsv'],
        requires: ['export'],
    },
    rows: [
        {
            id: 'report-files.csv', value: 'export', what: '報告.csv（録音、条件、区間、基準の録音、チャンネル、表に出している値、メモ、基準の定義）',
            computedIn: ['src/webview/runtime/compare/compareReport.ts:reportCsv', 'src/webview/runtime/common/reportRow.ts:regionCells'],
            from: 'input', trace: '入口の表の言葉（録音の名前、CSV のセル、メモ、基準の定義）と利用者の区間。区間は秒で、端が同じ字にならない桁まで書く。解析の値は書かない。',
            tests: [
                t('src/test/benchReport.test.ts', '報告.csv has one row per compared slot, in words only: the recording, its conditions, the region, its base and its memo'),
                t('src/test/benchReport.test.ts', 'with no figure on show a report is of words only: its files are 報告.csv, the Recipe and 定義.json'),
                t('src/test/entryBase.test.ts', 'a region is written as two cells in seconds, finer where its ends would read alike; the whole file as two empty cells'),
            ],
        },
        {
            id: 'report-files.figure', value: 'export', what: '図.png と 図.csv（比較台に出ている図。線の段のすべての答え）と、定義.json のデータの id',
            computedIn: ['src/webview/runtime/compare/compareReport.ts:reportFiles', 'python-backend/figures/service.py:export'],
            from: 'full', trace: '図のサービスが、画面の絵と同じデータの id の答えから、間引かない表を返す。PNG は同じ図の宣言を決まった大きさで描いたもの。webview は受け取った字とバイトをファイルにするだけ。',
            tests: [
                t('src/test/benchReport.test.ts', 'the figure on show goes into the report as it was handed over: its PNG, the table of its lines, and its data id in 定義.json'),
                t('src/test/benchReport.test.ts', 'the module that writes a report makes no number: it reaches no answer, no figure and no canvas'),
                tt('python-backend/test_figures_service.py', 'test_export_has_the_draws_data_id_and_every_point_unthinned_and_refuses_another_id'),
            ],
        },
        {
            id: 'report-files.page', value: 'export', what: '0-結果.html（結論の文、図、録音と基準、区間、手順、校正、メモ、ほかのファイルの役目）',
            computedIn: ['src/webview/runtime/compare/reportPage.ts:reportPageHtml'],
            from: 'input', trace: '結論の文は「重ねる」のいちばん上の行の字をそのまま、図は図.png と同じバイト、録音と区間は報告.csv と同じ言葉。このモジュールは数を作らない。',
            tests: [
                t('src/test/benchReport.test.ts', 'the first file to open is one page: Compare\'s own sentence, the figure in it, what it is of, and which files repeat the calculation; with no words of Compare the folder is as it was (#1131)'),
            ],
        },
        {
            id: 'report-files.manifest', value: 'export', what: 'wavegaze-compare.json（プログラムが読む条件: 録音と中身のハッシュ、校正、基準、区間、手順、版、図.csv の各線がどの録音のものか、結果ページの差とほかにも違う所）',
            computedIn: ['src/webview/runtime/compare/compareManifest.ts:compareManifest'],
            from: 'input', trace: '比較台が持つ各録音の scan の答え（中身のハッシュ、長さ、校正の状態、単位と基準値）と、入口の表の言葉、利用者の区間と手順を写す。解析の値は、結果ページの文が名指す差とほかにも違う所（図のサービスの見出しの点）だけで、そのまま写す。このモジュールは数を作らない。',
            tests: [
                t('src/test/benchReport.test.ts', 'wavegaze-compare.json says the comparison for a program: the same in every language but for the other files\' names (#1396)'),
                t('src/test/benchReport.test.ts', 'wavegaze-compare.json against one recording, with nothing analysed yet: slot 0 is the base, its files say which Recipe to run, and the rest of the folder is as it was (#1396)'),
            ],
        },
        {
            id: 'report-files.recompute', value: 'export', what: 'recompute.py（録音から同じ値を wandas だけで計算し直し、合うかを言うプログラム）と、結果ページの実行のしかた 2 行',
            computedIn: ['src/webview/runtime/compare/compareReport.ts:reportFiles'],
            from: 'input', trace: 'python-backend/batch/recompute.py をそのまま写す。条件は wavegaze-compare.json から読む。アプリは実行しない。',
            tests: [
                t('src/test/benchReport.test.ts', 'the folder has the program that makes its numbers again, which lines are of which recordings, and the two lines to run it with (#1488)'),
                t('python-backend/test_recompute.py', 'test_the_folder_gives_its_numbers_again'),
            ],
        },
    ],
    knownGaps: {},
};
