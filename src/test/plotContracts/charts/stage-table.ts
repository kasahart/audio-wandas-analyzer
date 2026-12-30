import { t, type ChartContract } from '../model';

const UNIT = 'src/test/conditionTable.test.ts';
const SMOKE = t('src/test/uiSmoke/compareConditions.spec.ts', 'of bands, the table under the figure has the mean level of the base and of each condition, and marks the bands whose difference has 0 outside its interval');

/** 比較台の「レベルの表」（#1397）。数は図のサービスが作り、画面は書くだけ。 */
export const stageTable: ChartContract = {
    chart: {
        id: 'stage-table', name: '比較台の、条件ごとのレベルの表（帯域の図の下）',
        paintedBy: ['src/webview/runtime/compare/stageTable.ts:stageTableHtml'],
        requires: ['summary'],
    },
    rows: [
        {
            id: 'stage-table.levels', value: 'summary', what: '基準と条件ごとの、帯の平均のレベル [dB] と、指したときの基準の平均との差とその 95 % 区間。▲▼ は区間が 0 をまたがない帯',
            computedIn: ['src/webview/runtime/compare/stageTable.ts:stageTableHtml', 'python-backend/services/combine_ops.py:mean', 'python-backend/services/combine_ops.py:level_delta', 'python-backend/services/combine_ops.py:mean_difference_interval'],
            from: 'whole', trace: '図のサービスの書き出しの列（重ね図の線と Δ の段と同じ計算、間引かない）を、0.1 dB に丸めて書くだけ。区間の端の符号だけを見て印を付ける。',
            tests: [
                t(UNIT, 'a cell is marked only where its whole interval is on one side of 0; one with no interval never is'),
                t('python-backend/test_combine_ops.py', 'test_the_interval_of_a_difference_of_means_is_welchs'),
                SMOKE,
            ],
        },
    ],
    knownGaps: {},
};
