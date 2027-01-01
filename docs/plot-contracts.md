# グラフの数の契約表

グラフに出る数とグラフから書き出す数の一覧です。どのグラフでも、読み値、← / → の行き先、Δ、中央値、見出しや最大、重ねる順、軸の自動の範囲と目盛り、書き出す数、数や統計は全データから求め、間引いた点は描くためだけに使います（[表示の規則](display-rules.md) R1、R2、R6、R7）。この表は、それぞれの数をどこで計算し、何から求め、どのテストが確かめているかを書きます。

この文書は `src/test/plotContracts/`（グラフごとに 1 ファイルの `charts/`）から作ります（手で書き換えません）。表を変えたら `npm run compile && node dist/test/plotContracts/render.js` で書き直します。`src/test/plotContracts.test.ts` は次を確かめます。

- `charts/` のファイルがすべて `index.ts` にあること。表に書いた、グラフを描く関数が実在すること。
- 表に書いたテストが実在し、飛ばされず、何かを確かめていること。表に書いた関数が実在すること。
- webview と shared の中で数を文字にする関数（`toFixed`、`toPrecision`、`toExponential`、`toLocaleString`、小数の桁に丸める算術（10 の累乗を掛けた値の `Math.round`・`trunc`・`floor`・`ceil`）、それをする関数と、`VALUE_HELPERS` の関数を呼ぶもの）が、表のどれかの行か、`VALUE_HELPERS`、`NOT_CHART_VALUES`（理由つき）にあること。これは数を書く関数の一覧を保つための検査で、プロパティに入れてから後で書く文字までは追いません。グラフの数が間引いた点でないことは、次の型が保証します。
- 描くために間引いた点は、図のサービスの絵（`Figure…` の型）だけにあります。webview では型 `FigureDrawn`（`protocol_schema.py` の `x-drawn` から作る）で、計算・比較・文字にすることをコンパイラが拒み、`src/webview/figure/` だけが import できます（ESLint、`src/test/figureImportRules.test.ts`）。webview は測定データを持たず、読み値・見出し・書き出しの数はどれも処理部が全データから答えたものです。処理部では、間引いた点を作るのは `figures/thinning.py`、送るのは `figures/picture.py` だけで、`scripts/check_figure_imports.py` が確かめます。
- 処理部のプロトコル（`protocol_schema.py` から作る `backendProtocolSchema.ts`）の結果の数のフィールドが、すべて表の行か、画面に出ない理由（`schema.ts`）に対応していること。
- 出どころが全データの行は、全データと描いた点が違うデータで確かめるテスト（表の ◆）を挙げること。挙げていない行は穴です。
- 規則が認める例外（`exception`）は、`display-rules.md` か詳しい文書（`display-rules/`）のその規則にその文がそのまま書いてあること。
- テストのない行、間引いた点から求める行、軸の名前に量・単位・基準が欠ける行、全データと描いた点を区別するテストのない行は「穴」（gap）で、グラフごとの `knownGaps` と一致し、どの穴もこれらのどれかで止まっていること。穴の数は `GAP_CEILING` 以下で、減らす方向にだけ変えます。

重さ：P1 は間引いた点から求めた数がそのまま出るもの、P2 は確かめていないか近似のもの、P3 は見た目や書き方だけのものです。「作業中」は、その行を変えているほかのブランチです（この表は main の今を書いています）。

## グラフ

| グラフ | 描く・書き出す関数 | 行の数 | 穴 |
| --- | --- | --- | --- |
| トラックの見出しとツールバーの数（カーソルの時刻、ずらし、ピーク、解析窓） (`track-header`) | `webview/runtime/tracks/calibrationDecorations.ts:channelMetricSummaryHtml`<br>`webview/runtime/tracks/cursorPlace.ts:show` | 6 | 0 |
| トラックの時間の定規 (`time-ruler`) | `webview/runtime/tracks/rowsWindow.ts:drawRuler`<br>`webview/runtime/tracks/timeRuler.ts:paintTimeRuler` | 2 | 0 |
| トラック表示の PNG 書き出し (`track-png`) | `webview/runtime/common/exportDownloads.ts:composeTrackCanvases` | 1 | 0 |
| ペアの図の見出し (`pair-view`) | `webview/runtime/compare/pairSpectrumPanel.ts:writeHeader` | 1 | 0 |
| 入口の表（CSV の列、ファイルの情報の列、見出しの数） (`entry-table`) | `webview/runtime/entry/entryTableHtml.ts:datasetRowsHtml` | 2 | 0 |
| 推移の「中央値から遠い順」の一覧と、中央値の説明 (`trend-far`) | `webview/runtime/trend/trendPanel.ts:farTable`<br>`webview/runtime/trend/trendPanel.ts:showSpread` | 4 | 0 |
| 比較台の、条件ごとのレベルの表（帯域の図の下） (`stage-table`) | `webview/runtime/compare/stageTable.ts:stageTableHtml` | 1 | 0 |
| レポートのフォルダ（報告.csv・定義.json は言葉だけ。図は比較台の図の書き出し） (`report-files`) | `webview/runtime/compare/compareReport.ts:reportCsv` | 5 | 0 |
| 解析レポート（Markdown） (`analysis-report`) | `shared/report/analysisReport.ts:buildMarkdownReport` | 1 | 0 |

## トラックの見出しとツールバーの数（カーソルの時刻、ずらし、ピーク、解析窓）

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 要約の値 | チャンネルのピーク（振幅とレベル） | `webview/runtime/tracks/calibrationDecorations.ts:channelMetricSummaryHtml`<br>`webview/runtime/tracks/calibrationDecorations.ts:levelText`<br>`webview/runtime/tracks/calibrationDecorations.ts:peakText`<br>`services/analyzer.py:analyze_from_frame` | 全データ：バックエンドが全サンプルのピークと wandas のレベルを返し、webview は計算し直さない。 | ◆ `test_analyzer.py` › test_channel_peak_is_every_samples_largest_magnitude<br>`renderScript.integration.test.ts` › renderScript: channel peak metrics use backend-provided levels without recalculating dB<br>`calibrationContracts.test.ts` › calibration row helpers draw badges, peak text and requests |  |
| 要約の値 | チャンネル数とサンプリング周波数（kHz）、音割れの印の点の数 | `webview/runtime/tracks/trackLaneHtml.ts:trackRowHtml`<br>`webview/runtime/tracks/calibrationDecorations.ts:clipBadgeHtml` | 利用者の値・メタデータ：ファイルのメタデータと、バックエンドが校正前の全サンプルで数えた上限の点の数（analyzer.py clipping_of）。サンプリング周波数は読み値と同じ frequencyText で書く（48 kHz、44.1 kHz）。 | `trackLaneHtml.test.ts` › a track row writes its sample rate as every plot writes a frequency (plotText.frequencyText)<br>`calibrationContracts.test.ts` › the clipping badge says its worst channel: clipped, over 1 or possibly clipped, with the count of samples |  |
| 入力・設定の表示 | カーソルの時刻、再生の時刻、ループの範囲 | `webview/runtime/tracks/cursorPlace.ts:show`<br>`webview/runtime/tracks/cursorSpectrumPanel.ts:writeCursorTime`<br>`webview/runtime/tracks/trackExports.ts:writeCsvWhenAnswered`<br>`webview/runtime/playback/playbackDisplay.ts:update`<br>`webview/runtime/common/bottomControls.ts:sync` | 利用者の値・メタデータ：カーソル・再生・ループの位置（利用者の操作）を m:ss.ss で書く。カーソル位置のスペクトルの CSV は、ファイルの名前に同じ時刻を書く（値はすべて図の処理部の答え）。 | `uiSmoke/toolbar.spec.ts` › the cursor readout is labelled and follows a loop drag to where it was released<br>`playbackDisplay.test.ts` › createPlaybackDisplay shows the prefixed clock time while playing and hides it when stopped<br>`sharedFormat.test.ts` › time and channel labels share one implementation | 例外（R7）：クリックで決めるカーソル（カーソルスペクトルの時刻と解析窓）はこれとは別です。<br> |
| 入力・設定の表示 | 留めた線の時刻（見出し、名札、線の名前、もう一方の時刻のレベルの前） | `webview/runtime/tracks/cursorSpectrumPanel.ts:writeHeld`<br>`webview/runtime/tracks/cursorSpectrumPanel.ts:holdLine`<br>`webview/runtime/tracks/cursorSpectrumPanel.ts:name`<br>`webview/runtime/tracks/cursorSpectrumPanel.ts:beside`<br>`webview/runtime/tracks/heldSpectrum.ts:span` | 利用者の値・メタデータ：線を留めたときのカーソルの位置（利用者の操作）に、トラックのずらしを足した時刻を m:ss.ss で書く。レベルは図のサービスの読み値。 | `heldSpectrum.test.ts` › a place outside the recording holds nothing, and the mark is of the samples the line is of, on the timeline<br>`uiSmoke/heldSpectrum.spec.ts` › a line held stays behind the cursor's as the cursor goes on, both levels are read at one frequency, and its ✕ takes it off (R6, R7) |  |
| 入力・設定の表示 | トラックのずらし（+0.000s。重ねるでは録音の名前の後ろの −0.100 s） | `webview/runtime/tracks/trackRowsBox.ts:syncOffsets`<br>`webview/runtime/compare/trackStageMode.ts:named`<br>`webview/runtime/compare/trackStageMode.ts:offsetNote` | 利用者の値・メタデータ：利用者が入れたずらし。 | `renderScript.integration.test.ts` › renderScript: Enter commits inline offset edit<br>`trackStagePainter.test.ts` › a recording with a time offset says so beside its name, a group how many of its have one; with none, the legend is as it was |  |
| 入力・設定の表示 | 解析窓の時刻の範囲と長さ（ms） | `webview/runtime/tracks/cursorSpectrumPanel.ts:analysisWindowCaption` | 描く点が全部（間引かない）：バックエンドがスライスに付けた窓の始まりと終わり（windowStartNorm / EndNorm）。描くために間引いた形はない。 | `uiSmoke/analysisWindow.spec.ts` › analysis window band follows the cursor on the waveform only and the header names it |  |

## トラックの時間の定規

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 目盛り | 時間の目盛り | `webview/runtime/tracks/rowsWindow.ts:drawRuler`<br>`webview/runtime/tracks/timeRuler.ts:timeRulerTicks`<br>`webview/runtime/tracks/timeRuler.ts:linearWindowEnds` | 軸の範囲・窓：見えている時間の窓から、図の部品と同じ規則（figure/ticks.ts の alongAxisTicks）で決め、行の幅の上のその時刻の位置に描く。 | `timeRuler.test.ts` › the ruler's ticks are the Figure's time ticks, each at its time's place over the rows' width |  |
| 軸の名前 | 時間の軸の名前（定規の右端） | `webview/runtime/tracks/rowsWindow.ts:drawRuler`<br>`webview/runtime/tracks/timeRuler.ts:paintTimeRuler` | 文字：「時間 [s]」。定規の右端に、どの軸の名前とも同じ合わせ方（fitAxisTitle）で描く。ダブルクリックで時間の範囲を入れる（rowsWindow.ts の openTimeRange）。 | `timeRuler.test.ts` › the ruler names its axis at its right end, fitted as every axis name is, and leaves out a number the name would cover |  |

## トラック表示の PNG 書き出し

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 書き出し | PNG に写るレーンの絵と軸の数 | `webview/runtime/common/exportDownloads.ts:composeTrackCanvases` | 軸の範囲・窓：画面の行の Figure（図のサービスの絵）と時間の目盛りのキャンバスを、ページ上の横の位置のまま写す。行の上に録音とチャンネルの名前を書く。新しく数を作らない（数はそれぞれの行の図のとおり）。 | `exportDownloads.test.ts` › composeTrackCanvases writes a named row's recording and channel on a line above it, and puts the ruler over the rows' plots as the page has it<br>`uiSmoke/laneCulling.spec.ts` › the PNG export draws every lane: it asks for the spectrograms of lanes out of view and is saved once they are answered, saying so when rows could not be drawn |  |

## ペアの図の見出し

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 要約の値 | 見出し（H1・平均回数・周波数の刻み幅・時間の範囲） | `webview/runtime/compare/pairSpectrum.ts:pairHeader`<br>`shared/utils/numberText.ts:secondsSpanText`<br>`shared/utils/numberText.ts:frequencyText` | 描く点が全部（間引かない）：バックエンドが返した各応答の平均回数（最少）と範囲、線の点の刻み幅（frequencyStepHz）。（描くために間引いた形はない） | `pairSpectrum.test.ts` › the header shows the fewest averages and the whole averaged range, with the step between frequency points, warning below 8 |  |

## 入口の表（CSV の列、ファイルの情報の列、見出しの数）

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 要約の値 | 表の値の列（CSV の数の列）と、ファイルの情報の列（長さ、標本化周波数、校正） | `webview/runtime/entry/entryTableHtml.ts:formatValue`<br>`webview/runtime/entry/entryTableHtml.ts:datasetRowsHtml`<br>`webview/runtime/entry/entryTableHtml.ts:infoCell`<br>`webview/runtime/entry/entryRuntime.ts:valueOf`<br>`webview/runtime/entry/entryRuntime.ts:rowInfo`<br>`webview/runtime/entry/entryRuntime.ts:tileRows`<br>`webview/runtime/entry/entryRuntime.ts:formatColumn` | 利用者の値・メタデータ：利用者が選んだ CSV のセルと、ファイルのヘッダが言う長さ・標本化周波数・ホストが言う校正。読むだけで、計算しない（解析の値の列は無い）。 | `datasetTable.test.ts` › rows are a recording and its channel; CSV attributes and the file's own information follow every channel<br>`keptRows.test.ts` › a file's information that arrives goes into the cells that were drawn while its header was not read: no row or cell is drawn anew (#781)<br>`entryNoAnalysis.test.ts` › putting recordings in starts no analysis: the entry sends the host only its open, its header reads and its session, never a scan |  |
| 数 | 見出し・条件の行（並んでいる録音の数）・フィルタ・チェックの一覧の数、分布図で範囲を選んだあとの行の数の知らせ | `webview/runtime/entry/entryRuntime.ts:pickValueRange`<br>`webview/runtime/entry/entryTableHtml.ts:datasetHeadHtml`<br>`webview/runtime/entry/entryTableHtml.ts:trackHeadHtml`<br>`webview/runtime/entry/entryTableHtml.ts:filterChipsHtml`<br>`webview/runtime/entry/entryTableHtml.ts:tracksConfirmHtml`<br>`webview/runtime/entry/entryRuntime.ts:paint`<br>`webview/runtime/entry/entryTableHtml.ts:checkListHtml`<br>`webview/runtime/entry/entryTableHtml.ts:say` | 描く点が全部（間引かない）：表のすべての行を数える。（描くのは画面に入る行だけだが、数は描かない行も含む） | `uiSmoke/entry.spec.ts` › a folder of 1000 recordings draws only the rows on screen, but its head and its filter lists count every row, not the rows drawn |  |

## 推移の「中央値から遠い順」の一覧と、中央値の説明

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 要約の値 | 録音の遠さ [dB]（帯ごとの中央値との差の二乗平均平方根）と、いちばん離れた帯とその差 [dB] | `webview/runtime/trend/trendPanel.ts:farCells`<br>`services/summary_trend.py:_spread`<br>`services/combine_ops.py:median_of_present`<br>`services/combine_ops.py:level_delta`<br>`services/combine_ops.py:delta_rms` | 描く点が全部（間引かない）：要約表の 1/3 オクターブの帯域レベル（熱図と同じ値、間引かない）から、帯ごとの中央値（その帯の値がある録音だけ）を引き、帯について二乗平均平方根を取る。画面は届いた数を 0.1 dB に丸めて書くだけ。 | `test_summary_trend.py` › test_each_recording_is_measured_from_the_usual_band_levels_and_the_farthest_are_named<br>`test_summary_trend.py` › test_a_recording_of_a_lower_sample_rate_leaves_the_others_their_usual_in_its_missing_bands<br>`trendPanel.test.ts` › the band pictures switch to each recording's difference from the median: the median is said in words beside them, and the farthest recordings are listed, farthest first (#954) |  |
| 重ねる順 | 一覧の並び（遠い順、上位 20 件） | `services/summary_trend.py:_spread` | 描く点が全部（間引かない）：すべての録音の遠さで並べ、上から 20 件を返す。画面は並べ替えない。 | `test_summary_trend.py` › test_each_recording_is_measured_from_the_usual_band_levels_and_the_farthest_are_named<br>`uiSmoke/trend.spec.ts` › the trend view counts before it reads, reads on Update, and draws the levels over the time in each name |  |
| 数 | 中央値が何件の録音のものか（中央値の説明と一覧の見出し） | `webview/runtime/trend/trendPanel.ts:usualText`<br>`webview/runtime/trend/trendPanel.ts:farTable`<br>`services/summary_trend.py:_spread` | 描く点が全部（間引かない）：熱図の録音（表で絞り込んだ録音）の数。帯ごとの中央値はその帯の値がある録音だけから取る。 | `trendPanel.test.ts` › the band pictures switch to each recording's difference from the median: the median is said in words beside them, and the farthest recordings are listed, farthest first (#954)<br>`uiSmoke/trend.spec.ts` › the trend view counts before it reads, reads on Update, and draws the levels over the time in each name |  |
| クリックが選ぶもの | 一覧で押した録音の列の縦線と、その録音の帯ごとの差の図 [dB]（0 = 中央値） | `webview/runtime/trend/trendPanel.ts:showPicked`<br>`webview/screens/trendFigure.ts:trendDiffSpec`<br>`services/summary_trend.py:_spread`<br>`services/combine_ops.py:level_delta` | 描く点が全部（間引かない）：縦線は、処理部が返した録音の列の位置に引く。図は、残してあるその録音の帯域レベルと中央値の差（熱図のその列と同じ数）を、図のサービスが帯ごとに間引かずに描く。 | `test_summary_trend.py` › test_a_far_recording_is_drawn_band_by_band_as_its_levels_minus_the_usual_at_its_column<br>`trendPanel.test.ts` › pressing a recording of the list marks its column on the trend and draws its difference from the median band by band, 0 being the median (#954)<br>`uiSmoke/trend.spec.ts` › the trend view counts before it reads, reads on Update, and draws the levels over the time in each name |  |

## 比較台の、条件ごとのレベルの表（帯域の図の下）

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 要約の値 | 基準と条件ごとの、帯の平均のレベル [dB] と、指したときの基準の平均との差とその 95 % 区間。▲▼ は区間が 0 をまたがない帯 | `webview/runtime/compare/stageTable.ts:stageTableHtml`<br>`services/combine_ops.py:mean`<br>`services/combine_ops.py:level_delta`<br>`services/combine_ops.py:mean_difference_interval` | 描く点が全部（間引かない）：図のサービスの書き出しの列（重ね図の線と Δ の段と同じ計算、間引かない）を、0.1 dB に丸めて書くだけ。区間の端の符号だけを見て印を付ける。 | `conditionTable.test.ts` › a cell is marked only where its whole interval is on one side of 0; one with no interval never is<br>`test_combine_ops.py` › test_the_interval_of_a_difference_of_means_is_welchs<br>`uiSmoke/compareConditions.spec.ts` › of bands, the table under the figure has the mean level of the base and of each condition, and marks the bands whose difference has 0 outside its interval |  |

## レポートのフォルダ（報告.csv・定義.json は言葉だけ。図は比較台の図の書き出し）

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 書き出し | 報告.csv（録音、条件、区間、基準の録音、チャンネル、表に出している値、メモ、基準の定義） | `webview/runtime/compare/compareReport.ts:reportCsv`<br>`webview/runtime/common/reportRow.ts:regionCells` | 利用者の値・メタデータ：入口の表の言葉（録音の名前、CSV のセル、メモ、基準の定義）と利用者の区間。区間は秒で、端が同じ字にならない桁まで書く。解析の値は書かない。 | `benchReport.test.ts` › 報告.csv has one row per compared slot, in words only: the recording, its conditions, the region, its base and its memo<br>`benchReport.test.ts` › with no figure on show a report is of words only: its files are 報告.csv, the Recipe and 定義.json<br>`entryBase.test.ts` › a region is written as two cells in seconds, finer where its ends would read alike; the whole file as two empty cells |  |
| 書き出し | 図.png と 図.csv（比較台に出ている図。線の段のすべての答え）と、定義.json のデータの id | `webview/runtime/compare/compareReport.ts:reportFiles`<br>`figures/service.py:export` | 全データ：図のサービスが、画面の絵と同じデータの id の答えから、間引かない表を返す。PNG は同じ図の宣言を決まった大きさで描いたもの。webview は受け取った字とバイトをファイルにするだけ。 | `benchReport.test.ts` › the figure on show goes into the report as it was handed over: its PNG, the table of its lines, and its data id in 定義.json<br>`benchReport.test.ts` › the module that writes a report makes no number: it reaches no answer, no figure and no canvas<br>◆ `test_figures_service.py` › test_export_has_the_draws_data_id_and_every_point_unthinned_and_refuses_another_id |  |
| 書き出し | 0-結果.html（何と何を比べたかの文、人やプログラムが書いた気づき、図、録音と基準、区間、手順、校正、メモ、ほかのファイルの役目） | `webview/runtime/compare/reportPage.ts:reportPageHtml` | 利用者の値・メタデータ：気づきは書かれた文のまま、書いた人と一緒に。文は「重ねる」のいちばん上の行の字をそのまま、図は図.png と同じバイト、録音と区間は報告.csv と同じ言葉。このモジュールは数を作らない。 | `benchReport.test.ts` › the first file to open is one page: Compare's own sentence, the figure in it, what it is of, and which files repeat the calculation; with no words of Compare the folder is as it was (#1131) |  |
| 書き出し | wavegaze-compare.json（プログラムが読む条件: 録音と中身のハッシュ、校正、基準、区間、手順、版、図.csv の各線がどの録音のものか） | `webview/runtime/compare/compareManifest.ts:compareManifest` | 利用者の値・メタデータ：比較台が持つ各録音の scan の答え（中身のハッシュ、長さ、校正の状態、単位と基準値）と、入口の表の言葉、利用者の区間と手順を写す。解析の値は入れない。このモジュールは数を作らない。 | `benchReport.test.ts` › wavegaze-compare.json says the comparison for a program: the same in every language but for the other files' names (#1396)<br>`benchReport.test.ts` › wavegaze-compare.json against one recording, with nothing analysed yet: slot 0 is the base, its files say which Recipe to run, and the rest of the folder is as it was (#1396) |  |
| 書き出し | recompute.py（録音から同じ値を wandas だけで計算し直し、合うかを言うプログラム）と、結果ページの実行のしかた 2 行 | `webview/runtime/compare/compareReport.ts:reportFiles` | 利用者の値・メタデータ：python-backend/batch/recompute.py をそのまま写す。条件は wavegaze-compare.json から読む。アプリは実行しない。 | `benchReport.test.ts` › the folder has the program that makes its numbers again, which lines are of which recordings, and the two lines to run it with (#1488)<br>`test_recompute.py` › test_the_folder_gives_its_numbers_again |  |

## 解析レポート（Markdown）

| 値 | 何の数か | 計算する場所 | 出どころ | テスト | 穴 |
| --- | --- | --- | --- | --- | --- |
| 書き出し | Markdown のレポートの数（長さ、ピーク、レベル、1.0 FS を超えたサンプルの数） | `shared/report/analysisReport.ts:buildMarkdownReport`<br>`shared/report/analysisReport.ts:formatReportDb`<br>`shared/report/analysisReport.ts:reportLevel`<br>`shared/report/analysisReport.ts:samplesAtFullScale` | 全データ：バックエンドの全サンプルのピーク、レベル、上限を超えた数と、ファイルの長さ。 | ◆ `analysisReport.test.ts` › the markdown report writes every sample's peak and level and the file's own length, never the envelope thinned to draw it<br>`analysisReport.test.ts` › measurements: a source without a full scale reports neither a full-scale peak nor clipping, and a float file over it says how many samples are beyond<br>`analysisReport.test.ts` › markdown report is a pure function of tracks, loop region and time<br>`renderScript.integration.test.ts` › renderScript: multichannel report lists peak metrics for every channel |  |

## 穴の一覧

### P1（0、上限 0）


### P2（0、上限 0）


### P3（0、上限 0）

