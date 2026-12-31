import { t, type ChartContract } from '../model';

const PANEL = 'src/test/trendPanel.test.ts';
const SPREAD = 'the band pictures switch to each recording\'s difference from the median: the median is said in words beside them, and the farthest recordings are listed, farthest first (#954)';
const PICK = 'pressing a recording of the list marks its column on the trend and draws its difference from the median band by band, 0 being the median (#954)';
const SMOKE = t('src/test/uiSmoke/trend.spec.ts', 'the trend view counts before it reads, reads on Update, and draws the levels over the time in each name');
const PY = 'python-backend/test_summary_trend.py';

/** 推移の「中央値から遠い順」の一覧（#954）。数は 1 層目（combine_ops）が作り、画面は書くだけ。 */
export const trendFar: ChartContract = {
    chart: {
        id: 'trend-far', name: '推移の「中央値から遠い順」の一覧と、中央値の説明',
        paintedBy: ['src/webview/runtime/trend/trendPanel.ts:farTable', 'src/webview/runtime/trend/trendPanel.ts:showSpread'],
        requires: ['summary', 'order', 'count', 'click'],
    },
    rows: [
        {
            id: 'trend-far.distance', value: 'summary', what: '録音の遠さ [dB]（帯ごとの中央値との差の二乗平均平方根）と、いちばん離れた帯とその差 [dB]',
            computedIn: ['src/webview/runtime/trend/trendPanel.ts:farCells', 'python-backend/services/summary_trend.py:_spread', 'python-backend/services/combine_ops.py:median_of_present', 'python-backend/services/combine_ops.py:level_delta', 'python-backend/services/combine_ops.py:delta_rms'],
            from: 'whole', trace: '要約表の 1/3 オクターブの帯域レベル（熱図と同じ値、間引かない）から、帯ごとの中央値（その帯の値がある録音だけ）を引き、帯について二乗平均平方根を取る。画面は届いた数を 0.1 dB に丸めて書くだけ。',
            tests: [
                t(PY, 'test_each_recording_is_measured_from_the_usual_band_levels_and_the_farthest_are_named'),
                t(PY, 'test_a_recording_of_a_lower_sample_rate_leaves_the_others_their_usual_in_its_missing_bands'),
                t(PANEL, SPREAD),
            ],
        },
        {
            id: 'trend-far.order', value: 'order', what: '一覧の並び（遠い順、上位 20 件）',
            computedIn: ['python-backend/services/summary_trend.py:_spread'],
            from: 'whole', trace: 'すべての録音の遠さで並べ、上から 20 件を返す。画面は並べ替えない。',
            tests: [t(PY, 'test_each_recording_is_measured_from_the_usual_band_levels_and_the_farthest_are_named'), SMOKE],
        },
        {
            id: 'trend-far.count', value: 'count', what: '中央値が何件の録音のものか（中央値の説明と一覧の見出し）',
            computedIn: ['src/webview/runtime/trend/trendPanel.ts:usualText', 'src/webview/runtime/trend/trendPanel.ts:farTable', 'python-backend/services/summary_trend.py:_spread'],
            from: 'whole', trace: '熱図の録音（表で絞り込んだ録音）の数。帯ごとの中央値はその帯の値がある録音だけから取る。',
            tests: [t(PANEL, SPREAD), SMOKE],
        },
        {
            id: 'trend-far.picked', value: 'click', what: '一覧で押した録音の列の縦線と、その録音の帯ごとの差の図 [dB]（0 = 中央値）',
            computedIn: ['src/webview/runtime/trend/trendPanel.ts:showPicked', 'src/webview/screens/trendFigure.ts:trendDiffSpec', 'python-backend/services/summary_trend.py:_spread', 'python-backend/services/combine_ops.py:level_delta'],
            from: 'whole', trace: '縦線は、処理部が返した録音の列の位置に引く。図は、残してあるその録音の帯域レベルと中央値の差（熱図のその列と同じ数）を、図のサービスが帯ごとに間引かずに描く。',
            tests: [t(PY, 'test_a_far_recording_is_drawn_band_by_band_as_its_levels_minus_the_usual_at_its_column'), t(PANEL, PICK), SMOKE],
        },
    ],
    knownGaps: {},
};
