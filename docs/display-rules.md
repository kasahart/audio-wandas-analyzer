# 表示の規則

アナライザーのグラフが守る規則です。新しいグラフや描き方を足すとき、レビューするとき、バグを直すときはこの規則に照らします。規則が決まったら、直す PR でこの文書とテストを一緒に足します。

## 重大度

この規則に照らした問題は、次の 3 つの重さで数えます。

- P1: 画面に出る数（読み値、見出し、軸やカラーバーの端の数、レポートや CSV の数）が全データ（Frame の丸める前の値）から求めた値と違う、または違う点や違う版のデータ（別の解析条件・ファイル・チャンネル・校正）を指す。
- P2: この規則に反する経路に、実際の操作やデータで到達できる。または規則に反する実装でもテストが通る。軸やカラーバーの名前から量の名前か単位が消えるのは P2 です。
- P3: 数・点・データの版・軸の量と単位のどれにも影響しない見た目の問題。

各規則の「テスト」は、その規則を確かめているテストです。`src/test/displayRules.test.ts` が、ここに書いたファイルとテスト名が実在すること、そのテストが飛ばされず（skip や todo でない）、中で何かを確かめていること（assert や expect がある）を確かめます。「未」（まだテストが効いていない画面や種類）の行が 1 つでもあれば、同じテストが失敗します。規則を足すときは、それが効く画面と種類を確かめるテストを一緒に足します。

どのグラフのどの数を、どこで、何から計算し、どのテストが確かめているかは [グラフの数の契約表](plot-contracts.md) にあります。

## R1 計算は全データ、間引きは描くときだけ

差分、群の中央値、最大差は、Frame の全ビン・全サンプルから計算します。間引くのは計算した結果を描くときだけです。

- テスト: `python-backend/test_numpy_reference.py` › test_the_drawn_difference_keeps_the_notch_and_every_bump_at_their_own_bins_depth_and_height
- 丸めるのは画面とレポートに書く文字だけです。中央値、Δ、その最大の点、読み値の点選び、チャンネルのパワー平均は、Frame の丸める前の値で計算します（`stage_view.floored_db`）。読む点を選ぶこと、無音（−250 dB 以下）の判定、← / → の移動は、図のサービスが丸める前の答えで行い（`figures/pick.py`）、読んだ点の値も丸めずに送ります。webview は文字にするときだけ共通の書式（`shared/utils/numberText.ts`）で丸めます。読み値の仕組みには丸める口がありません。中央値と Δ は float64 で計算し、float64 のまま持ちます（0.5 と 0.5 + 2⁻²⁴ の中央値は 0.5 + 2⁻²⁵、それに対する 0.5 + 2⁻²⁴ の Δ は 0 ではなく 2⁻²⁵）。無音（−250 dB 以下）は、バックエンドが −300 dB に床付けするレベルとゲインだけのものです。Δ（レベルの Δ でも）や、プレーンな値・コヒーレンス・ケプストラム・相関・ラフネスには無音の床がなく、−260 dB の Δ も読み、← / → で止まり、線に描き、範囲に入れます（無音の床は `figures/levels.py` の 1 か所で、値は `frames/analysis_spec.py` の `SILENT_DB` です）。色として描くだけで読まれない画像のマスだけは、絵を小さくするために丸めます。丸めると同じになる 2 つの値（−10.004 dB と −9.996 dB）の Δ は 0 ではなく 0.01 です。間引かないことと精度を保つことは別で、録音のサンプルも、元の形式の値をそのまま保てる型で持ちます（`analysis_engine.source_dtype`：16・24 ビット PCM と 32 ビット浮動小数は float32 で正確に、64 ビット浮動小数・32 ビット PCM・CSV は float64）。STFT は float64 のサンプルから計算して complex128 で持ちます。行のスペクトログラムの読み値がそのマスを読むためです。数を小数の桁に丸める算術（`Math.round(v * 10) / 10` など）は `toFixed` と同じく数を書くものとして、契約表の検査が登録を求めます。
- テスト: `src/test/plotContracts.test.ts` › the detector finds a number written by a primitive, a helper imported under another name, a local alias of one, and rounding to decimals by arithmetic
- テスト: `python-backend/test_numpy_reference.py` › test_every_value_of_the_difference_is_the_frames_unrounded_difference_bin_by_bin
- 重ねる（Compare）の値は、録音の始めと終わりの 0.15 秒を使いません（フィルタの鳴りが残るため。`analysis_spec.py` の `EDGE_GUARD_S`）。手順だけのファイル（`.recipe.json`）にはこの決まりが入らず、単独で実行すると値が少し変わります。そこで、手順を書き出す所と、書き出したフォルダの説明に、そのことを書きます。比べた結果を渡す形は「フォルダに書き出し」です。
- テスト: `src/test/toolbarHtml.test.ts` › the folder a comparison is handed over in says what its Recipe alone computes otherwise (R1)
- テスト: `src/test/recipePresets.test.ts` › the recipe menu saves the chain on the bar, and says what the file alone computes otherwise (R1)
- シャープネスは、計算が立ち上がる始めの 0.3 秒を使いません（`src/shared/recipe/settledStart.ts` の `SETTLING_S`）。この間の値は音の値の何倍にもなり、「最大の差」も縦の範囲もそこで決まってしまうためです。除くのは wandas の `trim` で、画面に出す計算と書き出す手順の両方に、シャープネスの直後へ同じ 1 手を入れます。アプリは値を切りません。手順バーでは 1 つの手順のままで、書き出したファイルを開いても 2 回は除きません。
  - 時間変化のラウドネスは除きません。同じ立ち上がりでも 0 から上がるだけで、音の値を超えないため、「最大の差」は変わりません（サンプルの fan-09 と fan-01 では、除いても除かなくても 2.006 秒の 7.30 sone）。縦の範囲が 0 から始まり、平均はわずかに下がります（同じ 2 本で 2% 以内）。
  - 図の横軸は区間の始めから始まり、除いた所を網掛けにして、除いたことと理由を書きます（図の指定の `settling`）。
  - 除くと値が残らない短い区間では、空の図でなく、そう書きます。手順の失敗（⚠）にはしません。区間が長ければ計算できるからです。
- テスト: `src/test/settledStart.test.ts` › a sharpness runs and is written with wandas' trim of its start, which has the step's own id; other Recipes are as they were (R1)
- テスト: `src/test/settledStart.test.ts` › a Recipe written with its start trimmed opens as the one step, so written again it is the same file (R1)
- テスト: `python-backend/test_scan_settled_start.py` › test_the_start_is_left_out_and_the_rest_stands_at_its_own_time
- テスト: `python-backend/test_scan_settled_start.py` › test_a_part_that_ends_before_the_calculation_settles_says_so
- テスト: `src/test/uiSmoke/sharpnessStart.spec.ts` › the first 0.3 s of a sharpness is in no line and no largest Δ, and the figure says so where it was
- テスト: `src/test/batchBundle.test.ts` › the README says that the Recipe uses the ends of a recording which the plots leave out (R1)
- テスト: `python-backend/test_figures_silent.py` › test_a_delta_has_no_floor_its_minus_260_db_is_drawn
- テスト: `python-backend/test_combine_ops.py` › test_a_median_of_float32_recordings_is_taken_in_float64
- テスト: `python-backend/test_combine_ops.py` › test_a_difference_from_that_median_is_not_zero
- 録音が float32 で読まれていても（16 ビットの WAV など）、比較台が Frame から取る数は、チャンネルをまとめる前に float64（複素数は complex128）に直します。直すのは 1 か所（`stage_view.read_frame` が Frame の配列を取る `_taken`）だけで、平均・パワー平均・中央値などの計算はその後です。`read_frame` は読み取りのすべての配列（値・軸・トリガーのイベントの行、あとから足した欄も）を確かめ、float64 / complex128 でなければその場でエラーにします。ほかの関数（描く関数や `stage_combine.py`）は変換しません。読み取りはもう float64 で、あとで直しても float32 で取ったチャンネルの平均は戻らないからです。float32 のまま平均すると、float32 の 1 段だけ違う 2 つの値の平均がどちらかに丸まります。
- テスト: `python-backend/test_frame_reading.py` › test_every_array_of_a_reading_is_float64_whatever_the_recordings_dtype
- テスト: `python-backend/test_frame_reading.py` › test_a_float32_trigger_events_channel_mean_is_taken_in_float64
- テスト: `python-backend/test_frame_reading.py` › test_read_frame_refuses_a_reading_with_any_array_not_in_float64
- 設定の初期値にする数も同じです。トリガーを足したときのレベルの初期値は、比較しているチャンネルの、領域の中のピーク（一番大きい |サンプル|）の半分です。このピークは 1 層目の答えです。バックエンドが、比較している録音とチャンネルの全部について、元のサンプル全部から 1 つの数として出します（`analysis_service.py` の `region_peak`、命令は `region-peak`）。画面は頼んで覚えておくだけで、録音どうしの最大を取ったり計算したりしません（`src/webview/runtime/common/regionPeak.ts` の `createRegionPeaks`）。行に描く絵（間引いた最小・最大）からは計算しません。絵は領域の中の一番大きいサンプルを持っていないことがあるからです。
  - 読んでいる途中（pending）と、読み取りが失敗したとき（failed）は、ピークの数はありません。推し量った値を初期値にしません。そのときに足したトリガーは処理そのものの既定値で始まり、フッターにそう書きます（`stepPeakUnread`）。
  - 答えを覚えておくこと、失敗した読み取りを 5 秒の間を置いて出し直すことは、ほかの読み値と同じ決まり（`answerStore.ts`）に任せます。ここに別のキャッシュや出し直しを足しません。
  - サンプルを読みに行くのは、トリガーを足せるときだけです。＋ のメニューを開いてトリガーが選べるときと、トリガーを足すときに、ステップバーが読みます（`StepBarState.peak` は値ではなく読む関数です）。グラフを描き直すたびには読みません。読むのは比較しているスロットのチャンネルだけで、トラックに並んでいるほかのファイルは読みません。
  - 30 本を超える録音を、頼まれずにまとめて計算しない、というこのプロジェクトの決まりは、ここでも同じです。ピークを出すのに 30 本を超える録音のサンプルが要るときは、1 本も読みません（`regionPeak.ts` の `tooMany`。上限は基準の群を止めるのと同じ定数 `unaskedLimit.ts` の `LARGE_BASE` で、別の定数は作りません）。そのときに足したトリガーは処理そのものの既定値で始まり、フッターに「録音が多いのでピークを読んでいない」と書きます（`stepPeakTooMany`）。
- **先に用意する小さな絵。** どの並べ方にいても、画面が 1.2 秒何もしないでいると、表の今の順で先頭から 30 本まで（`unaskedLimit.ts` の `withinUnasked`：`LARGE_BASE` と `LARGE_BASE_S`）の録音のうち、まだ絵のないものの小さな絵を、1 本ずつ頼んで取り置きます（`src/webview/runtime/compare/aheadPictures.ts`）。並べ方の間を移るとき（R10）、録音が無地の札にならないためです。頼むのはタイルと同じ絵で、取り置きも同じ場所（`tilePanel.ts`）です。頼んだものが 1 つでも返っていない間、ファイルを読んでいる間は頼みません。押下、キー、ホイール、ほかの依頼のどれかがあれば、そこでやめて、また 1.2 秒待ちます（読み始めた 1 本だけは読み終わります）。条件の行の「絵」がオフなら何も読みません。ブラウザー版では頼みません（計算が 1 列で、頼まれた計算を待たせるためです）。
- テスト: `src/test/aheadPictures.test.ts` › at rest, the pictures not had are asked for in the order given, one after another's answer; nothing before the page has rested
- テスト: `src/test/aheadPictures.test.ts` › a request of anything else, a file being read, or a hand on the page puts it off until the page has rested again
- テスト: `src/test/aheadPictures.test.ts` › what may be read unasked is the first of the recordings, up to the project's limits of number and of length
- テスト: `src/test/regionPeak.test.ts` › the peak of more recordings than the limit is not read at all: 31 recordings start no read and say so, 30 are read; channels of one recording count once (R1)
- テスト: `src/test/uiSmoke/triggerDefault.spec.ts` › opened from the tracks with 31 recordings and no slot chosen, the comparison is of two of them and only those two are read for a trigger's level: never all 31 (R1)
- テスト: `src/test/uiSmoke/triggerDefault.spec.ts` › a trigger added on a region starts at half the region's true peak, read from every sample by the real backend; added while that read is on its way it keeps its own level and the footer says so (R1)
- テスト: `src/test/uiSmoke/triggerDefault.spec.ts` › with a hundred files open and thirty of them on the tracks, the samples for a trigger's level are asked only when ＋ offers a trigger, and only of the two compared slots (R1)
- **聞く音も同じです。** カーソルのスペクトルを Alt+ドラッグして帯を選ぶと、▶ はその帯だけを通した音を鳴らします。その音はバックエンドが wandas のフィルタ（`band_pass_filter`、帯が 0 Hz からなら低域通過、上の端までなら高域通過）で作ります（`analysis_service.py` の `band_audio`、命令は `band-audio`）。画面は頼んで鳴らすだけで、自分ではフィルタをかけません（`src/webview/runtime/playback/bandAudio.ts`、Web Audio のフィルタは使いません）。サンプルはファイルのまま（校正せず、音量も足さない）なので、狭い帯は小さく聞こえます。帯は図のサービスがスペクトルに網かけと両端の線で描きます（`figures/service.py` の `_line_guides`）。
  - トラックのスペクトログラムをドラッグで四角く囲んでも選べます（枠）。横の幅がループ、縦の幅が帯です（`figure.ts` の `FigureRange.y`、`trackRowsScreen.ts` の `ranged`）。上から下まで囲んだとき、高さが 8 px 以下のとき（横に動かす手の上下のぶれ）、ループの端をつかんで動かしたときはループだけで、帯は変わりません（端をつかんだときは四角も描きません）。置いた枠は中や辺をつかんで直せます（R17）。波形の上のドラッグはループだけです。囲んでいる間は枠を描きます。離しただけでは鳴らしません（鳴っている間に置いた枠は、その音で鳴り続けます：R17）。鳴らすのは ▶、Space、枠の中のクリックです。
  - 枠を置くのは修飾キーなしの普通のドラッグです。Tracks の行と、ほかの画面のスペクトログラム（重ねるの絵、図一覧のタイルと大きく見る絵）では、ドラッグの意味がほかの図と入れ替わっています（R13）。枠に意味があるのは時間と周波数の絵だけだからです。下のスペクトルでは、帯を選ぶのは Alt+ドラッグのまま、普通のドラッグは矩形ズームです。範囲を選ぶドラッグの途中は、四角の上に選んでいる範囲の数値を出します（スペクトログラムでは時間の幅と、帯になる高さのときは帯の上下端「0.90–1.80 s · 2.417 kHz–3.333 kHz」、下のスペクトルでは周波数の幅）。離すまで帯の位置が分からず、狙いがずれやすかったためです（`figure.ts` の `pickedText`、離したときと同じ 8 px・縦いっぱいの判定）。
  - 範囲を選ぶドラッグは、ドラッグの間から網かけで見せます。スペクトルでは横の幅だけ（上から下まで）、スペクトログラムでは囲んだ四角です。拡大の青い枠とは見え方を変えます。
  - **触れると鳴ります。** Tracks の行の絵（波形でもスペクトログラムでも）をクリックすると、その時刻にカーソルを置いて、その録音をそこから鳴らします。鳴っている録音がほかの行のものでも、同じ録音の別の場所でも、押した行の録音が押した所から鳴ります（1 度に鳴るのは 1 つ）。ループ（枠）の時間の中をクリックしたときも同じで、枠は外れません。押した所から鳴り、枠の終わりまで行くと枠の始めに戻ってくり返します（帯があれば帯を通して）。そのあとの ▶ と Space も、カーソルが枠の中にある間はその所から鳴らします（`pictureTouch.ts` の `loopPlace`）。枠を置いたり動かしたりした直後は、枠の始めから鳴らします。「触れると鳴る」がオフのときの枠の中のクリックは、枠を残してカーソルだけ置きます。鳴っている音は、▶、Space、下のバーのボタン、■、Esc で止めます。録音の終わりの 50 ms の中をクリックしたときも、残りをそこから鳴らします（▶ と Space は、そこからだと始めに戻って鳴らします）。録音の終わりより後ろ（短い録音の行の右の空いたところ）には音がないので、クリックするとカーソルだけ動き、鳴っている音は止まります。枠の中でも、録音の終わりより後ろのクリックでは鳴りません（`playbackController.ts` の `soundsFrom`）。枠の外のクリックは、今までどおりループを外します（帯は残り、音は帯を通ります）。鳴らす道は ▶ と同じです（`pictureTouch.ts` の `touched`、`playbackController.ts` の `playFrom`）。帯を通した音は wandas が作るので、届くまでその行の ▶ は「…」です。待っている間に、同じ ▶、Space、下のバーのボタン、■、Esc のどれを押しても、その音をやめます。タイルは、絵をクリックすると選んで鳴り、鳴っているタイルの絵をもう一度クリックすると止まります。枠の中のクリックは、鳴っているときも止めずに、押した所から枠の終わりまで鳴らします（`tilePanel.ts` の `touched`。見出しとボタンのクリックは、今までどおり音なしで選びます）。
    - 音を出すのはクリック（動かずに離した押下。図の部品の `place`）だけです。画面を開いたとき、ポインタを乗せたとき、フォーカスが移ったとき、キーでカーソルを動かしたとき（← →）、ドラッグ（枠を置く・動かす・拡大・時間ずらし）では鳴らしません。利用者の操作より前に音は出ません。Space、Esc、▶ は今までどおりです。
    - 下のバーの「触れると鳴る」は初めはオンで、1 回押すとオフになります。オフのクリックは今までどおりで、カーソルを置いてループを外すだけです（タイルは選ぶだけ）。オン・オフは覚えておき、パネルを閉じても VS Code を再起動しても、次に開いたときに同じです。VS Code ではパネルを閉じるとページの状態も消えるので、周波数解析の設定と同じく拡張機能がワークスペースごとに持ちます（`src/shared/analysis/savedViewSettings.ts`。下のスペクトルのピークの印と、周波数の目盛りの対数・線形も同じ）。行の上のフッターのヒントも、設定のとおりに書きます。
    - ダブルクリックは今までどおり拡大を戻すだけです（R13）。1 回目のクリックが鳴らしはじめた音は、2 回目の押下が止め、カーソルとループも押す前に戻します。2 回目の押下では鳴らしません。1 回目のクリックが止めた音は、取り消しても鳴らし直しません。だから 1 回の操作で音が 2 度出ることはありません。タイルのダブルクリック（大きく見る）も同じです。
  - **鳴らす操作は、下のバーに 1 つずつ。** いちばん下の行（ヒント）のすぐ上の 1 行（`src/webview/runtime/common/bottomControls.ts`）に、どの並べ方でも同じ順で、鳴らす／止める、鳴らし方（くり返す・通して聴く・追いかける）、「触れると鳴る」、役割 0–3、区間と帯、「詳しく」を置きます。鳴らす／止めるの右に、その ▶ がどの録音のものかと、鳴っている間は再生位置を書きます。録音が 1 本もないとき（フォルダもトラックもないとき）は出しません。上の操作バーとタイルの上の行には置きません。同じ操作を 2 か所に出さないためです。バーは状態を持たず、自分では鳴らしません。画面が持つ状態を写し、押下を画面に渡すだけです（`bottomBar.ts` の `state`、`act`）。
    - 鳴らす／止める：鳴っているもの（タイルの音でもトラックでも）があれば止めます（トラックは Space と同じ一時停止）。なければ、その並べ方の Space と同じものを鳴らします（推移・分布・表・タイルは選んだ行、並べるは最後に鳴らしたトラック、重ねるは比べている録音。`playAtHand`）。鳴らす録音が選ばれていなければ、理由を言います。並べると重ねるの Space も、鳴っているものがあれば、どの行にフォーカスがあっても、まずそれを止めます（別の録音は鳴らしません）。カーソルの見えない推移・分布・表・タイルでは、行の ▶ も下のバーも録音の始めから鳴らします（枠があれば枠の始めから）。見えない前のカーソルから鳴ると、終わりぎわの一瞬だけになることがあるためです。一時停止した録音だけは続きから鳴ります（`toggleFromStart`）。重ねるの「最大の差」も、同じ理由で録音の始めから鳴らします（下の項。こちらは一時停止した録音でも始めから）。並べると、重ねるのほかの ▶ は、カーソルの続きから鳴らします。
    - **何が、どの時間、どの帯で鳴るかは、このバーだけで読めます。** 右端の「区間」と「帯」は、いつも同じ場所にあります。決めていないときは「区間 全体」「帯 全域」、決めたときは数字と × です。押すと「詳しく」が開き、その 2 つの数字に移ります。× はその 1 つだけを外します。同じ数字と解除を、行の見出し、タイルの上の行、重ねるの操作の行には置きません（枠のすぐそばの「帯を解除」「区間を解除」だけは残します）。帯の音を作っている間は「作成中」と書きます。
    - **枠あり・なしは、枠を残したまま聞き比べます。** 決めた「区間」と「帯」には、それぞれ入／切のチェックがあります。切ると、その制限なしで鳴ります。区間や帯は消えず、入れると同じ数字に戻ります。A キーは、どちらかが入っていれば両方を切り、どちらも切れていれば両方を入れます。どの並べ方でも同じです。変わるのは聞こえる音だけです。比較の計算、枠へ寄る、書き出しは、切っていても置いた区間と帯を使います。鳴っている間に切り替えると、同じ位置から続けて鳴ります（トラックは `playbackController.ts` の `heardChanged`、タイルは `tilePanel.ts` の `heardChanged`）。トラックでは、帯を通した音ができるまで前の音が鳴り続けます。ループの外の位置で区間を入れたときは、区間の始めから鳴ります。音量はそろえません。切った区間や帯は、絵の上に破線の枠で残し、外を暗くしません（`pictureTouch.ts` の `paintFrame`）。カーソル時刻のスペクトルは枠を持たないので、聞こえる帯だけを塗り、切った帯は描きません。区間を切っている間は、枠の外のクリックでも枠は外れません。別の区間や帯を置くと、それは入った状態になります。切っているかどうかは、帯は `listenBand.ts`、区間は `regionInView.ts` が持ちます。
    - **▶ は鳴らすだけです。** 録音のそばの ▶ は 1 種類で、このバーの区間と帯を通してその録音を鳴らします。帯だけの ▶ は作りません。表と図一覧の ▶ は、並べるに出していない録音も鳴らし、☑ や役割を変えません（`tilePanel.ts` の `playPicture`）。
    - **録音の名前のそばは、どの画面でも ☑、役割、▶ の順です。** ☑ は並べるに出すか、役割は 0–3 か「＋」（なし）です。表は名前の前、図一覧は名前の下、並べるは名前の下、重ねるの凡例は名前の前です。凡例には出している録音だけが並ぶので、☑ は書きません。表とタイルでは、指していなくても 3 つとも見せます（`entryTableHtml.ts` の `markHtml`、`leadHtml`）。
    - 鳴らし方は言葉で書き、今の状態を押された形で見せます。「くり返す」はループが入っているとき、「通して聴く」はないか切っているときです。ループがあるときに「通して聴く」を押すと、下の項の「区間」のチェックを切るのと同じで、枠は残ります。「くり返す」を押すと、切ったループを入れ、ループがなければ最後に外したもの（枠の外のクリック、「区間を解除」で外したもの）を戻します（`state/comparison.ts` の `regionTakenAway`）。時間の全体が変わったあと（トラックが増えた・減ったあと）は戻しません。外したループがないときと同じく、枠の置き方を言います。「追いかける」は F キーと同じ設定です。タイルは表示中の時間を 1 回鳴らし、重ねるは比較の範囲を鳴らすので、この 2 つの並べ方では「くり返す」「通して聴く」を薄くして（状態は見せたまま）、押すと理由を言います。
    - 役割 0–3 は、番号と、その役割の録音の名前です（名前どうしが違う終わりの部分を残し、頭から切ります。`nameTail.ts`）。狭いときは番号だけになります。空いている比較は、いちばん小さい番号の 1 つだけを「＋ 比較」として出します。入っている役割を押すと、その録音が「選んだ録音」になります（表の行、タイル、トラックの印、重ねるで見せる比較が従います。`roleAtHand`）。「触れると鳴る」がオンなら、並べると重ねるでは、移ったうえでその録音を鳴らします。タイルでは、移らずに今の場所のまま鳴らします（選んだタイルもスクロールもそのままで、続けて次へは進みません。基準と比較を聴き比べるためです）。鳴っている役割を押すと止めます。**ほかの録音が鳴っている間に押すと、同じ時刻からその録音で続けます。** 2 本の同じ瞬間を、すぐに聴き比べるためです。時刻は、時間オフセットを入れて図でそろえた時刻です。その録音にその時刻の音がなければ、理由を言って始めから（区間があれば区間の始めから）鳴らします。止めて戻る先は、はじめに鳴らし始めた所のままです。音量はそろえません。鳴っていないときと、録音のそばの ▶ は、今までどおりです（トラックは `playbackController.ts` の `playInstead`、タイルは `tilePanel.ts` の `playSlot`）。空の役割を押すと、選んでいる録音にその役割を付けます。選んでいる録音がなければ、理由を言います。
    - 「詳しく」には、あまり使わないもの（止めて鳴らし始めに戻る＝トラックの ■、タイルの「続けて再生する」）を置きます。「続けて再生する」は図一覧を見ている間だけ続きます。並べるや重ねるへ移ると、鳴っている図は終わりまで鳴り、次へは進みません（`tilePanel.ts` の `left`）。1 行に入りきらないものもここで待ちます。狭い幅では、要らない順（触れると鳴る、鳴らし方、録音の名前と再生位置、帯、区間）に「詳しく」へ移り、広げると戻ります。鳴らす／止めると役割は、いつも行にあります。バーは 1 行で、高さは 40 px です。
    - キーは今までどおりです（Space、F、表とタイルの 0–3、重ねるの 1–3）。バーのボタンにフォーカスがあるときの Space と Enter は、そのボタンの押下です。
  - 選んだ帯は、どのトラックのスペクトログラムにも、両端の高さに横の破線で描きます。線の位置は図のサービスが決めます（`figures/service.py` の `_image_guides`、見えている周波数の外の端は描きません。縦軸が周波数でない絵（Bark、ケフレンシー）には描きません）。画面は帯を図の仕様に載せるだけです（`charts/trackRow.ts` の `listen`）。
  - 重ねる画面（Compare）は、いちばん上の結論の 1 行（「fan-09 は fan-01 より、3.5 kHz で 25.8 dB 高い」、`src/webview/runtime/compare/conclusionLine.ts`）から始まります。基準と比較があれば、Δ の段を出していなくても始めから書きます（R7）。数字は図のサービスの「最大の差」の見出しそのままで、画面は計算しません。Δ が dB の差で横軸が周波数のときだけ文にし（伝達関数のゲインは音の大きさではないので、英語では louder でなく higher と書きます）、ほかは「最大の差」の見出しを書きます。文の下には、どの手順とどの区間の差か、差をとった録音のどれかが校正していなければ絶対の大きさは言えないことを書きます。次の絵を計算している間は、文もその下の説明も、いま出ている絵のもののままです。横の「この帯を聴く」の「比較 1」を押すと、その Δ の山が立っている帯が聞く帯になり、比較の録音をその帯で、いつも録音の始めから再生します（区間があれば区間の始めから）。前にどこで止めたかにはよりません（`listenFromStart`）。「基準」を押すと、同じ帯で基準の録音が鳴り、聞き比べられます（基準グループ、トラックに開いていない録音、比較と同じファイルの別チャンネルにはありません）。その隣の「この結果を書き出す」は、書き出しメニューの比較のフォルダーと同じです。鳴っている間にもう一度押すと止まり、止めたあとや終わりまで鳴ったあとに押すと、また始めから鳴ります（キーでは Tab でボタンに移り、Enter か Space。帯は残ります。下のバーの帯の × で元の音に戻ります）。再生の道は上と同じで、音は wandas が作ります。帯の両端は見出しと一緒に図のサービスが決め（`python-backend/figures/headline.py` の `peak_band`）、見出しの後ろに付けます。画面は来た値をそのまま聞く帯にするだけで、丸めません。同じ帯が下のバーとスペクトログラムの破線にも出ます。
    - 帯の決まり：山の点から左右へ、Δ が山と同じ符号で、山の高さの半分以上ある点が続くかぎり広げます。dB の Δ では、3 dB 未満の点は入れません（山が 3 dB 未満なら、山と同じ高さの点だけ）。値のない点と 0 Hz 以下の点で止まります。帯の端は、入った最初と最後の点のマスの外側の端です。FFT のビンならビンの半分ずつ外、1/N オクターブ帯ならその帯の端（棒を描く端と同じ、`thinning.py` の `cell_edges`）です。山の位置と Δ の値は今までと同じです。
    - 周波数の上の Δ でないとき（時間信号、時間の上のレベル、ケフレンシー、ラグ）は帯がないので、見出しは押せず、理由をヒントに書きます。
- テスト: `python-backend/test_band_audio.py` › test_band_keeps_the_tone_inside_it_and_takes_away_the_one_outside
- テスト: `src/test/bandAudio.test.ts` › a recording's clip is kept for the same ask, and made again once the recording holds other samples (R1)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a click on a row plays from there, also inside the frame, which stays and is played round from there (▶ too, and with "touch plays" off); the frame placed or moved while it plays asks for its sound once, at the release; a double click takes its click back; the keys, the focus and a click with "touch plays" off are silent (R1)
- テスト: `src/test/uiSmoke/tiles.spec.ts` › a click on a tile's picture picks it and plays it, again stops it; its caption picks without a sound; a double click opens the larger view and leaves nothing playing; with "touch plays" off a click only picks (R1)
- テスト: `src/test/playbackController.test.ts` › a press on a recording's picture plays it from the cursor whatever plays: itself elsewhere, or another recording, which stops (playFrom)
- テスト: `src/test/playbackController.test.ts` › another recording is heard in place of the one that sounds from the same time, in a loop too, and a stop goes back to where the first was started; with no sound there it plays from the start and says so (playInstead)
- テスト: `src/test/trackSounds.test.ts` › a track heard in place of another, or of a tile, goes on at the time they share, their offsets counted
- テスト: `src/test/uiSmoke/bottomControls.spec.ts` › a role pressed while another recording sounds goes on from the same time, in Tracks and Compare; one too short for it plays from the start and says so (R1)
- テスト: `src/test/uiSmoke/tiles.spec.ts` › a role pressed while another tile sounds goes on from the same time; one too short for it plays from the start and says so (R1)
- テスト: `src/test/playbackController.test.ts` › switched off and on while it plays, a band leaves the recording going from the same place, and its sound is asked for before what plays stops
- テスト: `src/test/bottomBar.test.ts` › the region and the band are switched off and on again as they were, each alone or both by A
- テスト: `src/test/bottomControls.test.ts` › the bar shows what the screens say: what plays, the loop, follow, touch plays, who has a role
- テスト: `src/test/bottomControls.test.ts` › a choice the arrangement does not offer is dimmed, keeps showing its state, and its hint says why
- テスト: `src/test/bottomControls.test.ts` › every press is handed to the screens, once, as what it is; the bar keeps nothing itself
- テスト: `src/test/bottomControls.test.ts` › Esc closes Details; Space and Enter on a focused control of the bar are that control's press, not the playback key of the screen behind
- テスト: `src/test/uiSmoke/bottomControls.spec.ts` › the bar is one line right above the footer, 40 px high, whole at 1400 px and at 900 px but for Touch plays, in Tracks and Compare; what has no room waits under Details and nothing is lost
- テスト: `src/test/bottomControls.test.ts` › the bar says beside ▶ whose sound it is, and at its end the region and the band it is heard through; a press on either opens the two numbers (R1)
- テスト: `src/test/uiSmoke/bottomControls.spec.ts` › Play / Stop plays as Space does and stops what sounds; a loop is Repeat, Play through and A switch it off, still placed, and Repeat and A on again; Follow is F; Touch plays is the setting
- テスト: `src/test/uiSmoke/bottomControls.spec.ts` › an empty role's chip gives the role to the picked recording; a filled one goes to its recording in every arrangement; Touch plays and the roles are reachable over the maximized table and the tiles
- テスト: `src/test/uiSmoke/tiles.spec.ts` › a tile plays only the time shown; a filled role plays from its chip in the bar at the bottom, the picked tile staying and nothing following
- テスト: `src/test/toolbarHtml.test.ts` › the toolbar's Box zoom arms a drag on the tracks; the playback parts are not in the toolbar: they are at hand in the bar at the bottom
- テスト: `src/test/playbackController.test.ts` › a click in the last 50 ms of a recording plays what is left from there, also through a band; ▶ there begins again from its start
- テスト: `src/test/playbackController.test.ts` › a touch through a band asks for the stretch from where it was touched, and one that comes after a later touch is not played
- テスト: `src/test/playbackController.test.ts` › two quick presses through a band: the first one's stretch failing to load, or its late play event, does not drop the press that waits
- テスト: `src/test/playbackController.test.ts` › two quick presses through a band: the first play() refused late (its source was replaced) does not stop the second
- テスト: `src/test/playbackController.test.ts` › a second press of ▶ while its sound is being made takes the press back, and the sound that arrives is not played
- テスト: `src/test/playbackController.test.ts` › past the end of a recording there is nothing to play: said of a place, and the frame moved there while it plays ends its sound
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a sound being made is taken back by ▶, Space, the bar's Play, ■ and Esc, and by the track's ×, after which Play plays another (R1)
- テスト: `src/test/layoutSettings.test.ts` › a press on a picture plays it until that is switched off: on by default, and what was set is kept and comes back
- テスト: `src/test/uiSmoke/bottomControls.spec.ts` › Touch plays off is handed to the extension to keep, and a new panel opens with it off
- テスト: `src/test/uiSmoke/bottomControls.spec.ts` › in the table, which shows no cursor, a row's ▶ plays the recording from its start; in Tracks ▶ plays from the cursor
- テスト: `python-backend/test_figures_service.py` › test_the_peaks_band_runs_out_to_where_the_delta_falls_under_half_its_height
- テスト: `python-backend/test_figures_service.py` › test_the_peaks_band_never_takes_in_a_delta_under_three_decibels
- テスト: `python-backend/test_figures_service.py` › test_the_peaks_band_ends_at_a_point_with_no_value_and_above_zero_hertz_and_is_none_without_a_height
- テスト: `python-backend/test_figures_service.py` › test_the_peaks_band_of_octave_bands_ends_at_the_bands_own_edges_as_their_bars_are_drawn
- テスト: `python-backend/test_figures_service.py` › test_every_point_of_the_peaks_band_keeps_the_height_and_the_point_past_each_end_does_not
- テスト: `python-backend/test_figures_service.py` › test_the_headline_of_a_delta_over_frequency_carries_its_band_and_one_over_time_carries_none
- テスト: `src/test/figureComponent.test.ts` › the Δ headline writes the band its point stands in as the picture says it, and says it to the screen; with none in the picture neither is there; a stale answer hides both
- テスト: `src/test/playbackController.test.ts` › a press heard from the start plays from the first second wherever the recording was paused or stopped, a loop from its start; pressed while it sounds, or while its sound is made, it stops
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › the largest Δ is always heard from the recording's start, wherever a sound was last stopped: by mouse, Enter and Space alike; the ordinary ▶ still goes on from there
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › the largest Δ headline is a button: a press plays the compared recording through the band the figure service says that Δ stands in, again stops, the bottom bar says that band; a Δ over time has no button
- テスト: `python-backend/test_harmonic_guides.py` › test_the_band_listened_to_is_shaded_with_a_line_at_each_edge
- テスト: `python-backend/test_figures_frequency_scale.py` › test_the_band_listened_to_is_a_line_across_a_spectrogram_at_each_edge_inside_its_range
- テスト: `python-backend/test_figures_frequency_scale.py` › test_the_band_listened_to_is_no_line_on_an_image_whose_axis_up_is_not_frequency
- テスト: `src/test/uiSmoke/listenBand.spec.ts` › an Alt+drag on the cursor spectrum picks the band every ▶ plays through, and its × in the bottom bar plays the whole sound again
- テスト: `src/test/uiSmoke/listenBand.spec.ts` › a plain drag on the cursor spectrum is its box zoom and picks no band: only a track's row places what is listened to with a plain drag (R13)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › the toolbar's Box zoom armed, the next plain drag on a row zooms into its box and ends it; Esc and the button again end it too; Alt+drag zooms at any time (R13)
- テスト: `src/test/figureComponent.test.ts` › Esc while a drag is held lets it go: an Alt+drag picks nothing (ranging is told null) and a plain drag zooms nothing
- テスト: `src/test/figureComponent.test.ts` › where the screen's plain drag picks (picksRange), a plain drag picks a range and an Alt+drag zooms; while it says no they change back, and a plain drag's zoom is told (dragZoomed); a drag that picks is shaded the lane's whole height as it goes, not boxed as a zoom (R13)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a box dragged on a row's spectrogram is the frame: its width is the loop, its height the band ▶ plays through, the box shows while dragged, and nothing plays on the release (R1); a loop end moved there keeps the band; the band is drawn across the spectrogram
- テスト: `src/test/trackRowFigure.test.ts` › a screen that says the Alt+drag moves an end of its loop (ranging returns false) gets no box drawn and no band
- テスト: `src/test/trackRowFigure.test.ts` › Alt+drag a box on the spectrogram: its width is the stretch of time, its height the band (Hz), drawn while dragged; the whole height, a few px of drift or the waveform tells time only
- テスト: `src/test/regionPeak.test.ts` › a region's peak is one answer of the backend's: asked once with every compared recording's channels and stretch, its number kept as sent, nothing computed of it here (R1)
- テスト: `src/test/regionPeak.test.ts` › while a region's peak is being read it is pending, and a failed read is failed until the answer store's pause is over: neither carries a number (R1)
- テスト: `src/test/stepBarModel.test.ts` › a new trigger starts at half the tracks' peak, to two figures; fix_length at the files' length
- テスト: `python-backend/test_calibration_pipeline.py` › test_a_float64_source_keeps_samples_a_float32_step_apart_through_its_samples_stft_and_delta
- テスト: `python-backend/test_calibration_pipeline.py` › test_files_are_cached_in_the_dtype_that_holds_every_sample_of_their_format_exactly
- テスト: `python-backend/test_stage_view.py` › test_a_spectrums_channels_are_power_averaged_before_their_level_is_rounded
- テスト: `python-backend/test_numpy_reference.py` › test_a_groups_median_is_taken_bin_by_bin_so_tones_in_other_bins_do_not_make_one
- テスト: `python-backend/test_known_answers.py` › test_the_cursor_spectrum_reads_each_channels_tone_at_its_frequency_and_amplitude
- 時間信号の段（「入力」やフィルタのチップ）は、wandas が返す時間信号のまま比べます。比較台が独自にレベル（ブロックごとの二乗平均）を作ることはしません。その Δ は比較から基準を引いた信号で、基準が 1 本の録音のときだけ出します（サンプルごとの引き算、`services/combine_ops.py` の `signal_difference`）。基準が録音の群のときは、時間波形の中央値を取らず、Δ も出しません。位相のそろっていない波形はサンプルごとに正にも負にもなるので、何本かの中央値は 0 の近くに寄り、そこから引いた Δ は比較の波形とほとんど同じで、群と比べた情報が残らないからです。中央値を取るのは、同じ時刻にそろえた繰り返しの波形、つまりトリガーで切り出したイベントだけです（録音ごとのイベントの平均の、サンプルごとの中央値。`figures/service.py`）。全サンプルで引いてから、波形と同じく区間ごとの最小と最大で描きます。長さが違う録音は共通する部分で引き、サンプリング周波数が違う録音と、単位や校正（基準値）が違う録音は Δ を出さず、Δ の図と見出しにその理由を出します。Δ は丸めずに返すので、小さい値どうしの差も 0 になりません。レベルで比べたいときは、wandas のレベルの手順（`sound_level`、`rms_trend`）を足します。平均の幅はその手順のパラメータとしてレシピに残ります。
- 時間信号か、指標（ラウドネスなどの時間変化）かは、それを作った操作で決めます。サンプル数では決めません。短い録音も時間信号として波形で描き、長い録音とサンプルごとに比べます。
- 単位や校正（基準値）が違う録音どうしは、どの Frame でも Δ と中央値を出さず、その理由を出します（スペクトル、帯、スペクトログラム、指標も同じです）。
- テスト: `python-backend/test_stage_combine.py` › test_a_short_time_signal_is_a_signal_whatever_its_length
- テスト: `python-backend/test_figures_events.py` › test_a_base_groups_line_is_the_median_of_its_recordings_event_means
- テスト: `src/test/compareOverlayFigure.test.ts` › time signals overlaid (R1): each base recording is a line of its own, and a Δ lane is declared only against one base recording, never a group
- テスト: `python-backend/test_stage_view.py` › test_a_time_signal_is_its_own_values_never_a_level_the_comparison_makes
- レベルが比べられるかは、単位・基準値・レベル基準の名前の 3 つで決めます。校正状態は含めません（ゲイン補正した FS の録音と補正していない FS の録音はどちらも dBFS なので比べます）。それでも校正状態の違う線が 1 本の軸に載るときは、未校正の線が読み値と凡例に自分で「未校正」と書きます（R4）。webview とバックエンドはこの 1 つの定義を使います（`figureModel.ts` の `levelIdentityOf`、`python-backend/frames/level_identity.py`）。比較台の基準の群も同じ定義で分けます（図のサービスの `python-backend/figures/members.py`）。
- テスト: `src/test/levelIdentity.test.ts` › levels compare only in one unit, reference and its label, whatever their calibration status: the webview answers the table the backend answers (R1, R4, A34)
- テスト: `python-backend/test_level_identity.py` › test_levels_compare_in_one_unit_reference_and_label_whatever_their_calibration_status
- 伝達関数の値は、描くペア（ch2 / ch1）の単位の比を基準にしているので、その Δ と中央値はチャンネルのレベルではなくその比の同一性で分けます（同じ単位どうしの利得は Pa の録音でも V の録音でも比べ、Pa/V と V/V は比べません。`stage_combine.py` の `_calibration`）。
- webview は、図の外に書く言葉のために同じ同一性を名乗ります。伝達関数の線はペアの単位の比の同一性で、基準スロットに対するクロススペクトルの線はペアの基準（wandas の pair domain。バックエンドが `unit` に書く）で名乗ります（`figureModel.ts` の `pictureLevelOf`）。数えるのは図のサービスです（`python-backend/figures/members.py`）。
- ペアの段（伝達関数・クロススペクトル）で、絵がまだ届いていない録音は計算中です。チャンネルのレベルで「別の基準」とは決めません。表の答えが別の基準・別の軸で外した基準群の録音も、ペアの段では問い合わせて、その絵の同一性で数えます（`trackStageMode.ts`）。段の集合の各録音の同一性は、答えの置き場が絵と一緒に持つものです（`stageSource.identity`）。画面は自分で作りません。
- 時間軸の線は、始まりと刻みが同じものだけを 1 つの軸として数えます（図のサービスの `figures/members.py` が、答えの軸で決めます）。長さが違うだけなら共通の部分で比べます。時間オフセットのある録音の始まりは、オフセットの分を除いて数えます（R6 の「時間オフセット」）。チャンネル数の違う録音（全チャンネルをまとめて比べるとき）は、理由を付けて除きます（「チャンネル数の違う n 本は除外」）。値のない答え（イベントのないトリガー、ナイキストを超える帯）は「値のない n 本は除外」と言います。「失敗」とは言いません。
- テスト: `python-backend/test_stage_view.py` › test_a_cross_spectrum_of_two_units_is_named_by_its_pairs_reference_never_a_channels

## R2 線の間引きは区間ごとの最小と最大

点が画面より多い線（波形、スペクトル、ケプストラム、差分）は、区間ごとに最小と最大の点を、それぞれ自分の x の位置に残します。平均したり、最大だけを残したりしません。どの画面でも同じ線になります。スペクトルなどの線の区間は枠の幅の 1 px ごとです（`figures/thinning.py` の `LINE_BUCKETS_PER_PX`）。時間信号の波形（帯）は 1 px に 2 区間です（同じファイルの `BAND_BUCKETS_PER_PX`）。2 px ごとにすると、点の多いスペクトルのノイズの帯で線の間から背景が見え、すべての点を描いた絵と違って見えるからです。

- テスト: `python-backend/test_figures_thinning.py` › test_more_bins_than_the_screen_shows_keep_each_buckets_lowest_and_highest_bin_at_every_zoom
- テスト: `python-backend/test_figures_thinning.py` › test_a_spectrums_buckets_keep_the_recorded_bins
- **描いた点の x は、その点が表す元の値の x です。** 間引いて残した点は、答えの中の自分の番号（何番目のサンプル・ビン・係数か）の x に置きます。割合（i / N）に幅を掛けて作り直したり、個数から時刻を組み立て直したりしません（4 サンプル・4 Hz の最後の点は 0.75 秒で、0.5625 秒ではありません）。熱図の 1 マスは、まとめた列と行の中の 1 つの値（レベルなら一番大きい値）で、マスの縁はまとめた列と行そのものの縁です（`python-backend/figures/thinning.py` の `drawn_image`、`cell_edges`）。
- バックエンドで wandas の Frame を読むのは 1 か所だけです（`python-backend/frames/stage_view.py` の `read_frame`）。Frame の種類ごとに、値（チャンネルをまとめたもの）と軸（各値の x、行の y、信号なら開始時刻とサンプリング周波数）を `FrameReading` として返します。走査はこの読み取りを全解像度のまま取り置き（`services/stage_combine.py` の `stage_data`）、画面には段の説明だけを返します（`stage_view.describe`：Frame、図の種類、軸、量と単位。点は 1 つも入りません）。図のサービスは取り置いた読み取りを答えとして受け取り（`transport/figure_answers.py`）、描く点、範囲、読み値、中央値と Δ をすべてそこから作ります。読み取りが各値の x を持つので、描いた点の x と、そこで読んだ点の x は同じです。比較台と図のサービスのほかの場所で Frame の `data`・`freqs`・`times` を直接読みません（比較台の外で自分の Frame を読むサービスは `scripts/check_figure_imports.py` の `FRAME_READERS` に理由とともに載り、ほかの場所で読むと verify が失敗します。規則 R）。新しい Frame の種類を足す手順は `docs/plot-layers.md`（Adding a new Frame kind）にあります。足し忘れると、`test_stage_view.py` › test_every_wandas_frame_is_drawn、`test_operation_catalog.py` › test_the_probe_of_every_operation、`src/test/stageViewKinds.test.ts`、`test_frame_reading.py` のどれかが失敗し、足りない手順を名前で言います。
- 時間信号の線は、区間ごとの最小と最大のサンプルの番号を取り（`figures/thinning.py` の `band_extremes`）、そのサンプル自身の時刻（開始時刻 + 番号 / サンプリング周波数）に置きます（`drawn_band`）。ファイルの長さに対する割合から時刻を作りません。
- **決めるのは答えの軸、描いた点は描くだけ。** 全体表示の横軸の範囲（拡大の解除や「R」も）は、図のサービスが答えの軸から決めます（`figures/ranges.py`。答えは軸の端を持ちます：スペクトルは 20 Hz からナイキスト周波数、ほかの線は最初の点から最後の点、熱図は最初の列から最後の列の時刻。推移の線と帯域の熱図は、最初の録音の半間隔前から最後の録音の半間隔後までで、2 つの段の時刻が上下でそろいます。`transport/figure_answers.py`）。描いた点の数・最初・最後からは決めません。間引きと拡大で変わるからです。どの録音が同じ軸かも答えの軸で決めます（`figure_answers.axis_key`、`figures/members.py`）。時間の軸は最初の点と間隔が同じなら長さが違っても同じ軸（共通の部分で中央値と Δ、R1）、ほかの軸は種類・目盛り・量・単位と、点の数・最初・最後（有効数字 9 桁）が同じときだけ同じ軸です。同じ軸でない録音は、理由（別の軸）を付けて外します。わからないことは分ける側に倒し、まとめません。
- テスト: `python-backend/test_figures_signal.py` › test_the_band_is_the_recorded_one_each_extreme_at_its_own_samples_time
- テスト: `src/test/uiSmoke/sourceAxis.spec.ts` › a long recording's spectrogram, thinned to columns, has a whole view from its first STFT frame to its last, not from its first to its last drawn column (R2)
- テスト: `python-backend/test_figures_signal.py` › test_zoomed_to_fewer_samples_than_two_a_bucket_every_sample_is_drawn_as_itself
- テスト: `python-backend/test_figures_heatmap.py` › test_a_blocks_level_is_the_loudest_of_its_cells_not_their_mean
- テスト: `python-backend/test_figures_signal.py` › test_the_confirmed_range_is_the_signals_whole_length_and_the_largest_magnitude_of_every_sample
- スペクトルの間引きは 1 つの関数（`figures/thinning.py` の `drawn_line`）だけで行います。比較台の線も、カーソルスペクトルも、ペアの図もこれで描きます。webview は間引きません。
- テスト: `python-backend/test_known_answers.py` › test_the_cursor_spectrum_reads_each_channels_tone_at_its_frequency_and_amplitude
- テスト: `python-backend/test_known_answers.py` › test_band_levels_read_the_tones_rms_in_the_cursor_spectrum_and_in_compare
- 時間軸の線（トラックの波形、比較台の波形・時系列・ケプストラム）と、熱図とトラックのスペクトログラムの時間のブロックは、区間の区切りを 1 つの規則で決めます。画面の範囲にある点を、数で等分します（`thinning.py` の `_bucket_edges`）。列の幅がそろっていない熱図（推移の帯域の熱図）だけは、数ではなく画面上の場所でまとめます。まとめる幅より広い列は必ず 1 つだけで描くので、録音のない空白の列が録音の列とまとめられて色が付くことはありません（`thinning.py` の `place_blocks`）。
- テスト: `python-backend/test_figures_signal.py` › test_the_buckets_are_the_recorded_ones
- テスト: `python-backend/test_figures_heatmap.py` › test_the_column_blocks_are_the_recorded_ones_at_two_pixels_each
- ペアの図（伝達関数・位相・コヒーレンス）は、バックエンドが全ビンをそれぞれの周波数で返し、図はそれを全部つないで描きます。間を飛ばして拾わないので、狭い共振・ノッチ・コヒーレンスの谷も残り、拡大すると範囲の全ビンが見えます。
- テスト: `python-backend/test_analysis_service.py` › test_pair_spectrum_keeps_every_bin_at_its_own_frequency_so_a_narrow_notch_stays
- 比較台の線は、どの種類も同じ規則です。コヒーレンスはスペクトルと同じく対数の区間ごとの最小と最大のビンを、相関・ケプストラム・時系列（時間信号、wandas のレベルや指標）は区間ごとの最小と最大の点を、それぞれ自分の x に残します（`figures/thinning.py` の `drawn_line`）。区間の中の 1 点だけを選んだり、決まった周波数に補間したりしません。トリガーのイベントも、イベントごとに自分の x を持つ 1 本の線で、同じ規則で区間ごとの最小と最大の点をそれぞれ起きた時刻に残します（イベントの平均の線も同じ）。ほかのイベントの x に合わせたり、区間の端に動かしたりしません。正の山と負の谷が同じ区間にあっても両方残ります。
- テスト: `python-backend/test_figures_thinning.py` › test_a_long_cross_correlations_peak_is_drawn_at_its_own_lag
- 実際の録音（1 ビン幅の音と、それより大きい音が別の周波数にある 2 本）を、拡張機能と同じバックエンドで解析して比較台に出し、Figure が描いた線（Figure が言う描いた点、`__figureInspect`）から読みます。全体を間引いて描いても狭い音はその高さのままです。
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a narrow tone is drawn at its full level on the thinned whole spectrum, and zoomed onto it the window is drawn from every one of its own bins (R2, R3)
- 比較台の Δ の見出し（差が一番大きい場所と値）は、描いた点ではなく、間引く前の全部の値から探します（図のサービスの計算オ、`python-backend/figures/headline.py`）。熱図でもブロックの平均時刻や帯の中心ではなく、その値の時刻と周波数を書きます。
- テスト: `python-backend/test_numpy_reference.py` › test_the_difference_headline_is_the_notch_at_its_bin_with_its_unrounded_depth
- テスト: `python-backend/test_figures_service.py` › test_the_headline_is_the_point_a_read_of_it_gives_in_the_reads_own_form
- **線は切り取り、留めない。** 値の線（スペクトル・時系列・差分の線、棒の上の縁、信号の波形）は、どの点も軸の正確な位置に置き、図の縁や軸の外の決まった所に留めてからつなぎません。図の外へ出る区間は、図の箱で切り取ります（`src/webview/figure/figure.ts` がキャンバスの切り取りの中で線を描きます）。こうすると、拡大して図の中の点から軸のずっと外の点へ向かう区間も、本当の区間のとおりに描かれ、本当の区間が縁を横切る所で図を出ます。図に見える線の形は拡大の度合いで変わりません。図のサービスは、範囲のすぐ外の点を両側に 1 点ずつ残して送るので、線は図の縁まで届きます（`figures/thinning.py` の `drawn_line`）。読んだ点の印は R7 のとおり図の縁に留めます。これは線ではなく、読んだ点の位置を示す印です。
- **区間は線を描く軸の目盛りで作り、ギャップはつながない。** 区間ごとの最小と最大は、その線を描く軸の目盛りの区間で取ります。対数の軸では対数で等しい幅、線形の軸では点を数で等分します（`figures/thinning.py` の `_min_max_indices`。線形の軸の線は点が等間隔なので、等しい幅になります）。どの図も図のサービスが間引き、答えが言う軸の目盛り（線形か対数）の区間で取ります。線形の軸を対数の区間で間引くと、高い側の 1 つの区間が何画素にもなり、違う画素にある細いピークが 1 つにまとめられるからです。
- 値が有限でない点（NaN、±∞）と、レベルの線の無音の床以下の点は線のギャップで、間引いてもつなぎません。残した 2 点の間に元のデータのギャップがあれば、そのギャップも「値なし」として送ります（JSON に NaN はないので null）。図のサービスの `figures/thinning.py`（`drawn_line` の `_with_breaks`）がこの規則です。Figure は null でペンを上げます。信号の波形は区間ごとの最小と最大の組で、ギャップを含む区間は 1 つのギャップとして送ります（`thinning.py` の `band_extremes`）。その区間は 1 画素より細く、拡大するとその範囲を細かく作り直します（R3）。どの拡大でも、描いた線はギャップで切れています。チャンネルのピーク（`peakAbsolute`）も値のある点だけから取ります（`services/analyzer.py` の `absolute_peak`）。
- **離れた点には印を打つ（推移の図）。** 点がまばらな線（1 日に 1 回の録音など）は、線だけでは「値がある所」と「つないでいるだけの所」の区別がつきません。画面が頼んだ図（`pointMarks`。今は推移の図）では、線の上で前の点と次の点のどちらからも横に 6 px 以上離れた点に、線の色の小さな丸を打ちます（ギャップと線の端は離れているとみなします）。点が詰まっている所は線そのものが見えるので打ちません。印は描くだけで、値を読むのは R7 のポインタです（`src/webview/figure/figure.ts` の `pointMarksOf`）。
- **推移の線は、録音のない区間をつながない。** 隣の録音までが、録音のふだんの間隔（隣り合う録音の間隔の中央値）の 1.5 倍より離れている区間は、線を切ります（`summary_trend.py` の `GAP_FACTOR`）。録音機の開始時刻、つまり名前の時刻は数秒ずれるので、規則正しい録音でも間隔の約半分は中央値を少し超えます。1.5 倍までは同じ続きの録音とみなし、毎日の録音が 1 回抜けた所（2 倍）や平日だけの録音の週末（3 倍）は切ります（#1010）。下の帯域の熱図が値のない列にする区間と同じ決まりなので、線が切れる所と熱図が塗られない所はそろいます（R7 の「列の縁を答えが自分で持つ熱図」）。線の答えを作るときに、その区間の真ん中に値のない点を 1 つ入れるだけで、録音の値は変えません（`python-backend/services/summary_trend.py` の `line_with_gaps`）。前後とも空いた録音は線にならないので、上の印（丸）で見えます。← / → は値のない点を越えて次の録音へ進みます。
- テスト: `python-backend/test_summary_trend.py` › test_a_line_has_a_point_of_no_value_in_every_stretch_where_the_image_has_a_blank_column
- テスト: `src/test/figureComponent.test.ts` › with pointMarks a point that stands apart from both its neighbours gets a dot; points closer together, and a Figure without the option, get none
- テスト: `python-backend/test_figures_thinning.py` › test_a_line_with_a_stretch_of_no_values_is_drawn_with_a_break_there_at_every_zoom
- テスト: `python-backend/test_figures_thinning.py` › test_a_thinned_line_keeps_a_break_at_each_gap_in_either_scale_and_buckets_stay_where_they_are
- **推移の段の高さは、窓に合わせる。** 全部の段と、その下の日付が、送らずに見える高さにします（90〜150 px。`screens/trendFigure.ts` の `trendLaneIn`）。名前から読んだ時刻の例は 1 行にまとめます。
- テスト: `src/test/trendPanel.test.ts` › the trend's lanes are as high as lets all of them and their dates stand in the room, between 90 and 150 px
- **推移の「ふだんとの差」は、推移に入っている録音の中央値から測る。** ふだんは、帯域ごとに、その熱図の録音（表で絞り込んだフォルダの録音）のうちその帯域の値を持つ録音の、帯域レベルの中央値です。サンプルレートの低い録音はナイキスト周波数より上の帯域を持たないので、その帯域のふだんには入らず、ほかの録音の差と遠さはその帯域でも測れます。値を持つ録音が 3 件より少ない帯域にはふだんがありません。録音の差は「その録音の帯域レベル − ふだん」[dB]、遠さはその差の、帯域についての二乗平均平方根 [dB] です（#954）。どの録音をふだんに入れるかは、表の絞り込みで決めます。数は 1 層目の `python-backend/services/combine_ops.py`（`median_of_present`、`level_delta`、`delta_rms`）で作り、差は熱図と同じ列の熱図として残し（`summary_trend.py` の `_spread`）、図のサービスは 0 を中心に色を付けて描くだけです（`figures/answers.py` の `SIGNED`）。録音が 3 件より少ないときは、ふだんを作りません。一覧の録音を押すと、その録音の列に縦線を引き、帯ごとの差を別の図に描きます（0 がふだん、熱図のその列と同じ数）。
- テスト: `python-backend/test_summary_trend.py` › test_each_recording_is_measured_from_the_usual_band_levels_and_the_farthest_are_named
- テスト: `python-backend/test_summary_trend.py` › test_a_recording_of_a_lower_sample_rate_leaves_the_others_their_usual_in_its_missing_bands
- テスト: `python-backend/test_summary_trend.py` › test_a_far_recording_is_drawn_band_by_band_as_its_levels_minus_the_usual_at_its_column

**長い録音の全体のスペクトログラム。** 自動の設定では約 720 列だけを描くので、長い録音では列の間隔が窓より長くなります。その間の音も全部計算します。窓を半分ずつ重ねた録音全体の STFT を wandas で計算し、1 列には、その列の時間（列の中心の前後、間隔の半分ずつ）の中で一番大きい値を周波数ごとに残します（`analysis_engine.py` の `compute_spectrogram`、`_overview`）。0.2 秒の音も全体図に写り、拡大する場所がわかります。背景の雑音は、1 つの窓だけの値より大きく（明るく）なります。

- 録音を少しずつ計算し、どこで区切っても値は 1 ビットまで同じです。間隔が窓以下の STFT（短い録音、十分に拡大した範囲など）は、1 列が 1 つの窓の値のままです。
- 列の値は「その時刻の値」ではないので、読み値に「（5.0 s の間の最大）」のように書きます（`xSpan`）。カーソルスペクトルはこの列を使わず、カーソルの窓を計算します（`analysis_service.py` の `slice_rows`）。
- テスト: `python-backend/test_analysis_engine.py` › test_every_short_sound_of_a_long_recording_is_in_its_overview
- テスト: `python-backend/test_analysis_engine.py` › test_a_long_recordings_stft_with_gaps_is_the_same_in_parts_bit_for_bit
- テスト: `python-backend/test_track_lane_answers.py` › test_an_overviews_cells_say_the_stretch_they_are_the_largest_of_and_the_cursor_spectrum_is_of_its_own_window
- テスト: `src/test/figureImageLane.test.ts` › a cell that is the largest of a stretch of a long recording says so in the readout (#1299)

## R3 拡大しても同じ規則で、範囲の中を全解像度で作り直す

拡大やパンでは、見えている範囲のデータを元の解像度から作り直し、R2 と同じ規則で描きます。拡大前の粗い線を引き伸ばしません。

- テスト: `python-backend/test_figures_thinning.py` › test_a_zoomed_spectrum_is_its_own_bins_in_the_range_on_screen
- テスト: `python-backend/test_figures_thinning.py` › test_a_zoomed_spectrums_buckets_are_laid_across_the_view_not_its_bins
- テスト: `python-backend/test_known_answers.py` › test_compare_keeps_the_tone_at_its_frequency_and_amplitude
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › with the automatic STFT, a row zoomed past the whole file's columns asks for the window on screen and draws that window's own frames (R3)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › with STFT settings given, a zoomed row draws the frames of the whole file's STFT that are there, with nothing more asked (R3)
- テスト: `src/test/spectrogramZoom.test.ts` › zoomed past the whole file columns, the lane asks for a window around the view that brings every frame it can show
- スペクトログラムのレーンは、周波数方向に狭い帯へ拡大したときも同じです。全体の行（最大 192 行）では足りなくなると、その帯の FFT のビンを取り直して描き、読み値もその行から読みます。行を引き伸ばしません。
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a row boxed to a narrow band draws that band's own bins from the answers kept, with nothing more asked (R3)
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › the lanes under a trigger zoom on their own (the recording's time, not the trigger's) and draw the signal at full resolution once zoomed
- **届いた答えに絵がないとき**も、それが答えです。Tracks の行は、録音の答え（サンプルとスペクトログラムのレベルの鍵）を取り寄せます。答えが正しく届き、描けるチャンネルが 1 つも入っていなかったら、その鍵での答えは「ない」です（answer store の empty）。行は「このチャンネルのスペクトログラムはありません」（`spectrogramNone`）と書き、同じ鍵のまま取り寄せ直しません。同じことを聞けば同じ答えが返るだけで、聞き直すと描くたびに要求が出続けます。
  - 鍵は、ファイル、その版（sourceVersion）、校正、スペクトログラムの設定の署名（STFT と窓）でできています（`answerStore.ts` の `answerKey`）。取り寄せ直すのは、このどれかが変わったときだけです。時間がたっただけでは聞き直しません。
  - 失敗（failed）は別です。失敗は 5 秒の間を置いて出し直します（`answerStore.ts` の `FAILED_RETRY_MS`）。設定に触れると失敗は手放されてすぐ出し直しますが、届いた答え（empty も）は手放しません。届くまで（pending）は「読み込み中」と書きます。
  - 状態は answer store（`answerStore.ts` の `createAnswerStore`）だけが持ちます（answered / failed / pending）。ほかにキャッシュや出し直しを足しません。
- テスト: `src/test/uiSmoke/toolbar.spec.ts` › static page: a row's answers that came with nothing to draw are asked once, and the row says so
- **失敗した答えを出し直す時刻**は answer store だけが持ちます。読み直したい側は `whenFailureEnds` で知らせを頼み、store が 5 秒の間が終わったその時に、頼んだ全員に 1 回だけ知らせます（同じ答えを待つ読み手が 2 つあっても出し直しは 1 回です）。届くのを待つ側は `whenSettled` で頼みます。答えの出どころ（`answerStore.ts` の作る関数や `fetchedSource`・`fullSource('fetched', …)` を呼ぶファイル）は、タイマー・待つ読み手の一覧・起こす時刻を自分で持ちません。出どころの中で `setTimeout`・`setInterval`・`requestAnimationFrame` などを呼ぶと、名前を変えても呼び先で見つけてテストが失敗します。出どころを分けて時刻を 2 か所に持つと、出し直しの決まりを変えるときに両方を直すことになり、片方だけ古い決まりのまま残るからです。
- テスト: `src/test/answerStore.test.ts` › a failed answer's readers are told exactly when its hold ends, together and once; a dropped one never is (whenFailureEnds)
- テスト: `src/test/answerStoreBoundary.test.ts` › no answer source schedules with a timer of its own: when a failed answer is asked again is the store's (whenFailureEnds)
- Tracks の行の答え（波形とスペクトログラム）と、カーソルスペクトルの答えも、失敗したら同じ決まりで出し直します。どちらも `answerStore.ts` の `createFailureHold` を使い、5 秒の間は同じ条件（同じ解析、設定、ファイルの版。カーソルスペクトルは同じカーソルも）では頼まず、5 秒たつと store が画面を起こして頼み直します。行も実行部も、自分の秒数やタイマーを持ちません。キーで点を進める読み（図の `figure-read`）は別です。失敗しても後から自分では出し直しません（誰も押していないのに点が動くため）。読んでいた点は残り、次のキーはそこから進みます。
- テスト: `src/test/trackRows.test.ts` › a failed asking says why, is not asked again at once, and is asked again after the answer store's pause, which wakes the screen
- テスト: `src/test/uiSmoke/laneCulling.spec.ts` › a cursor spectrum the host failed is not asked again on every frame
- テスト: `src/test/uiSmoke/readoutTransitions.spec.ts` › the browser table holds a row for each chart the readout runs on, by its full name, and each real path R7 names
- **再生中のカーソルスペクトル**は、1 枚の絵の線がすべて同じ時刻のものです。答えは録音 1 つずつ順に頼むので、頼むたびにその時のカーソルで頼むと、録音の数だけ違う時刻の線が 1 枚に並びます。そこで、時刻を 1 つ決めて全録音をその時刻で頼み、全部届くまで前の絵を残し、届いたら 1 回で描き替えます（`cursorAnswers.ts` の `playbackRound`）。次の時刻は、前の時刻の答えが出そろってから決めます（答えが来ない録音があれば 2 秒で次へ進みます）。
- テスト: `src/test/uiSmoke/analysisWindow.spec.ts` › while playing, every picture of the cursor spectrum has the lines of every recording at one time
- **届くまでの代わりの絵は描きません。** 新しい絵が届くまで、図は前の本当の絵をそのまま出しておき、その間は読み値を出しません（`figure.ts` の `keepWhileWaiting`。再生中のカーソルスペクトルは、前の時刻の本当の線を残します）。粗い絵から作った代わりの線は描きません。Tracks の行のスペクトログラムは、ファイル全体のレベルを描いた本当の絵のうち一番広いものを下に残します（`figure.ts` の `imageUnder`）。横に大きく動かして今の絵の外へ出たところや、拡大用の細かいレベルが届いていないところには、それが粗く見えます。これも描くだけで、読み値には使いません。Tracks の行の波形も同じで、録音全体を描いた本当の線のうち一番広いものを残し、今の線が図の端まで届いていないところにだけ描きます（`figure.ts` の `lineUnder`）。行は 1 枚ずつ順に絵を頼むので、行が多いと速いスクロールでは絵が届くまで時間がかかります。その間、波形が空になる代わりに録音全体の粗い波形が見えます。
- **待つ間。** 絵を待つ間が 0.2 秒（`figure.ts` の `LATE_MS`）を超えたら、図の上に何を待っているかを書きます。それより短い待ちには何も書きません。すぐ消える字はちらつきに見えるからです。解析の条件が変わって新しい答えを待つときも、同じ録音の比較なら前の絵を残し、「前の条件の絵・3 本中 2 本を解析中」と書きます（`figure.ts` の `hold`）。この間は読み値も出力もありません。図の位置と高さは変えません。
- テスト: `src/test/figureComponent.test.ts` › while the answers of other conditions are on their way the last picture stays, read by nothing; past 0.2 s the plot says so, before it nothing (D19)
- テスト: `src/test/figureComponent.test.ts` › a picture held for other conditions is still held when the plot changes size: it is not asked again, and not read or exported (D19)
- テスト: `src/test/figureComponent.test.ts` › with nothing drawn yet there is no picture to hold
- テスト: `src/test/figureBandLane.test.ts` › a line's widest picture is kept under it and drawn where the line drawn now does not reach: of its answer alone
- **録音のないところは塗りません。** スペクトログラムの段で値のない色（一番低い色）を塗るのは、録音の始まりから終わりまでだけです。録音の終わりより後ろを塗ると、無音が続いているように読めるからです（`figure.ts` の `groundOf`）。
- テスト: `src/test/figureImageLane.test.ts` › past its whole axis across (a recording's end) an image lane paints nothing: the colour of no value is the recording's alone
- **Tracks の行には、時間の目盛りの位置に薄い縦線を引きます。** 行は自分の時間軸の目盛りを持たないので、画面の上の時間の目盛り（`timeRuler.ts`）の位置を画面から受け取り、波形とスペクトログラムの両方に同じ位置で引きます（`figure.ts` の `acrossGrid`）。時刻を行の上から下へたどって読むためです。
- **線の段の横軸の目盛りの縦線は、線の上に引きます。** 波形のように段を塗りつぶす線の下に引くと隠れて、時刻を上から下へたどれないからです（前の図も線の上に引いていました）。色は、暗い配色では暗い灰色、明るい配色では明るい灰色で、データの線と見間違えません。値の軸の横線は線の下のままです（`figure.ts` の `ACROSS_GRID_COLOUR` と `ACROSS_GRID_COLOUR_LIGHT`）。テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a row on the Figure path draws its waveform and spectrogram from the answers the backend keeps
- テスト: `src/test/figureImageLane.test.ts` › the screen's own ticks across are drawn down an image lane too, where the screen says they are (acrossGrid)
- 同じ実際の録音で、狭い音の上に拡大すると、比較台のスペクトルの重ね図とその Δ の段は、範囲のビンを取り寄せません。図のサービス（`python-backend/figures/`）がすべてのビンを持っていて、指定範囲の中を、枠の幅の 1 px ごとの区画の最小と最大で描き直します（`figures/thinning.py`）。全体を間引いた線がその範囲に持っていた点の 2 倍より多くなり、一番高い点はその音で、全体のときと同じ高さです。範囲のビンが区画より少なくなるまで拡大すると、範囲の中のビンを 1 つ残らず、ビンの間隔（16000/8192 Hz）で描きます。範囲の外のもっと大きい音は図に出ません。差の段も同じ答え（すべてのビンの Δ）から描きます。
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a narrow tone is drawn at its full level on the thinned whole spectrum, and zoomed onto it the window is drawn from every one of its own bins (R2, R3)

## R4 両軸に量・単位・基準

どのグラフも、縦軸と横軸に量の名前と単位を書きます。熱図は色の意味もカラーバーに量・単位・両端の値で書きます。カラーバーは、Tracks の行のスペクトログラムでも比較台の熱図でも Figure が描きます（Tracks の行では行の右）。カラーバーの名前は省きません。色の目盛りの横に入らないときは、目盛りの上の行に図の幅で書き、それでも入らなければ軸の名前と同じく小さくし、量と単位の 2 行に分け、量を縮めます（`axisTitle.ts` の `fitAxisTitle`）。カラーバーが色の意味を量と単位で書くことは、Figure のテストが確かめます（`src/test/figureImageLane.test.ts`）。dB は wandas のレベル基準（「dB SPL re 20 µPa」など）で書きます。dB でも振幅でも、未校正なら未校正と書きます。重ねた線には凡例を付けます。カーソルスペクトルは軸が低いので、レベルの名前を凡例の頭にも書きます。

**比較台の図（仕様 2）。** 1 つの段の値の軸は 1 つの単位・基準だけです。合わせる先は比較 1 の録音で、単位・基準が違う録音は載せず、中央値と Δ からも外し、外した本数と理由を基準の見出しに書きます（図のサービスの計算ア、`python-backend/figures/members.py`。Webview は数えず、返った件数と理由を書くだけです）。右の第 2 の軸は出しません。校正済みと未校正は同じ軸に載り、軸の名前は、その軸の線に校正済みが 1 本でもあれば校正済みの言葉で書き、そのとき未校正の線は凡例と読み値に自分で未校正と書きます（校正の言葉も計算アが返します）。
- **並べた図は、それぞれ自分の名前を持ちます。** Tracks の下のパネルで参照（◎）を選ぶと、カーソルのスペクトルの右に、利得・位相・コヒーレンスの図が並びます。この図は見出しの行を「伝達関数とコヒーレンス」で始め、そのあとに平均の回数、Δf、使った時間を書きます。幅が足りないときは、名前より先に後ろの字を省きます。パネルの見出し「カーソル時刻のパワースペクトル」はスペクトルの側の幅だけに置きます。伝達関数は区間（なければ録音の重なり）全体から計算し、カーソルでは変わらないからです。
- テスト: `src/test/toolbarHtml.test.ts` › the pair figure's header starts with its name, in both languages; the panel's heading is the power spectrum's (R4)
- テスト: `src/test/uiSmoke/pairSpectrum.spec.ts` › a reference lane splits the spectrum section into the power spectrum and the pair view
- テスト: `src/test/compareOverlayFigure.test.ts` › the calibration words and the Δ headline are the picture's: an uncalibrated line on an axis named calibrated says so, and the headline is in the readout's form
- 拡大・スクロール・大きさの変更で新しい絵を待つ間も、基準の見出しは前の絵の数（中央値の本数、除いた数と理由）を出したままにします。その間も図は前の絵を新しい範囲で出しているので、見出しはその絵の数です（`src/webview/screens/compareOverlay.ts` の `countsNow`）。理由：前は待つたびに数が消えて見出しが 1 行に縮み、その下の図が操作のたびに上下に跳ねました。軸のダブルクリックが軸から外れることもありました（#834）。図の宣言や答えが変わって絵そのものが変わるときは、新しい絵が届くまで数を出しません。
- テスト: `src/test/uiSmoke/trackCompare.spec.ts` › a zoom on the comparison keeps the base's heading and the plot where they are while the zoomed picture is on its way

軸の名前は「量 [単位]」の形で、単位はいつも最後の角かっこに書きます。単位のない量（コヒーレンス γ²、相関係数、実ケプストラム、波高率、表の行）は「[–]」と書きます。単位がわからない量（単位を書いていない CSV の列、単位のない値）は「[unit unknown]」「[単位不明]」と書きます。CSV の列の名前が「温度 [°C]」「温度 (°C)」のように単位を書いていれば、その単位を軸に書きます。量の名前は「値」にしません。ただ 1 つの例外は、手順のあとの量も単位もバックエンドが分からないと送った時間信号（`measure: "unknown"`）で、量も単位も名乗らず「値 [単位不明]」「Value [unit unknown]」と書きます（「振幅」とは書きません）。ラウドネス・シャープネス・ラフネスは単位から（Bark 帯ごとのラフネス `roughness_dw_spec` は総ラフネスと分けて「比ラフネス [asper/Bark]」）、時間信号から手順が作った量は手順から（実効値・時間重み付き実効値・パワー。ほかの累乗は wandas がレベルを決めないので「値 [単位不明]」。手順が何もしていなければ信号の単位の振幅）、dB の時間変化（`sound_level`・`rms_trend` の dB）は何のレベルか（「時間重み付き実効値 未校正 [dBFS]」、手順がわからなければ「レベル」）で書き、dB の値を「振幅」とは書きません。ペアの名前（「· ch2 / ch1」）は量の後、単位の前に書きます。軸の名前は省いてよい文字ではありません。軸に入りきらないときは、文字を小さくし、量と単位の 2 行に分け、それでも入らなければ量を記号（「γ²」）か頭の文字（「Amp…」）に縮めますが、量と単位はどちらも描きます（`src/webview/figure/axisTitle.ts`）。Figure は絵の量・単位・基準から軸の名前を作ります（`src/webview/figure/axisNames.ts`）。どの軸の名前も量と単位を持つことは単体テストが確かめ（`src/test/axisNames.test.ts`、`src/test/figureLineAxisNames.test.ts`）、実ブラウザの契約テストは、どの図のどの段でも両軸の名前が単位の角かっこで終わることを確かめます（`src/test/uiSmoke/plotContract.spec.ts` の `expectFigureContract`）。値の軸の目盛りの数字は、どの高さのグラフでも重ねません。低いグラフでは目盛りを減らします（切りのよい刻みを粗くするか、細かい刻みを 1 つおきなどに間引く。`src/webview/figure/ticks.ts` の `valueAxisTicks`）。どの高さでも数字が重ならないことは `src/test/figureTicks.test.ts` が確かめます。横軸の目盛りの数字も、どの幅のグラフでも重ねません（対数の周波数軸の狭い図で、前の数字に触れる数字は省き、目盛りの線は残します）。目盛りの負の数は、縦軸も横軸も、しきい値の文字も「−」で書きます。縦軸の数字は、ガターの軸の名前に重ねません。長い数字（「−0.0010」）は、名前の右に入るように全部を小さく書きます。軸の名前は、量を落として単位だけにする gui-core の `fittedAxisTitle`（`drawValueAxis`）では書きません。

- 1 つの軸に載る線は、R1 のレベルの同一性（単位・基準値・レベル基準の名前）が同じ録音のものだけです。重ねた線を軸に分けるのはこの同一性で、軸の名前の文字ではありません（図のサービスの `figures/members.py`）。同一性の違う録音は、段を分けるか外します。1 本の軸に校正状態の違う線が載るとき、軸の名前は量・単位・基準で書き、未校正はその軸の線がすべて未校正のときだけ書きます。未校正の線は、凡例と読み値に自分で「未校正」と書きます（`src/webview/figure/axisNames.ts`）。
- どの図（比較台の重ね図、録音ごとの段、トリガーのイベントとその下の段、Tracks の行、カーソルスペクトル、ペアの図）も、1 つの段の値の軸は 1 つの単位・基準だけです。右の 2 本目の軸は出しません。単位・基準が違う録音は段を分けるか外し、外した本数と理由を書きます（図のサービスの計算ア）。カーソルスペクトルは、軸は線がすべて未校正のときだけ未校正と書き、校正状態が混ざる軸では未校正の線が凡例と読み値に自分で書きます。
- テスト: `src/test/figureModel.test.ts` › every place that groups lines onto a level axis, range or colour scale goes through figureModel (A43, A49, R1, R4)
- テスト: `src/test/figureModel.test.ts` › outside figureModel.ts nothing builds an axis name, calls an axis builder, keys by level identity, applies a range rule, counts files for n or defaults a reference, but the exact list; figureModel.ts only its own definitions (docs/plot-layers.md)
- 図の軸の名前は Figure が絵の量・単位・基準から書き（`src/webview/figure/axisNames.ts`）、範囲は図のサービスが決めます（`python-backend/figures/ranges.py`）。図が数える録音（中央値の n、除いた数と理由）は、図のサービスが決めます（`python-backend/figures/members.py`）。図と同じレベルの同一性と軸で答えが出た録音だけを数え、計算中・前の手順や版や校正の答え（灰色で見せても数えない）・失敗・別の基準・別の軸の録音は理由とともに除きます。同一性は、比較している録音の答えから決めます。比較している録音がまだ計算中か古ければ同一性はなく、どの録音も数えません（`no-identity`）。比較している録音の答えがもう得られないとき（区間がファイルより後ろで失敗した、大きすぎる、比べるチャンネルがない）は、何も描かないのではなく、画面が知っているその録音の単位・基準に合わせます（その単位・基準の答えがあるときだけ。ラウドネスのように手順で単位が変わると、画面が知っているのはファイルの単位なので使いません）。それもなければ、比べるものがない図と同じく、役のある録音（基準と比較）のいちばん多い単位・基準に合わせます。中央値のチャンネル数も、合わせた録音のいちばん多いものにそろえます。その録音は理由とともに除き、Δ は描きません。失敗なら凡例のその録音の名前に「計算できなかったので描いていません」と書きます（大きすぎるときは見出しが本数を書きます）（`test_figures_service.py` の `test_a_failed_compared_recording_of_a_known_level_is_still_the_target` ほか）。比較している録音の失敗が 5 秒後にやり直すもの（一時的な失敗）なら、画面はそれを計算中として伝え、図は待ちます（やり直しのたびに図が出たり消えたりしないため）。「最初に答えの出た録音」で決めることはしません。画面は、絵が言う集まりを 1 つの形（`src/webview/runtime/common/figureModel.ts` の `FigureSet`。作るのは `countedSet` だけ）にして、見出しの n と除いた理由を書きます（`setCountText`・`setExclusionText` は `FigureSet` しか受け取りません。ほかの経路で数えると `figureSetOnly.test.ts` が失敗します）。未校正の言葉と CSV の列の題も同じファイルが決めます。比較台の基準群を各波形で描くときは、未校正の線だけがその言葉を持ちます。入口は録音の一覧で、解析の値を持たず、自分では何も数えません（`entryNoAnalysis.test.ts`。諸元表の数値列の分布は、図のサービスが数えて描く Figure です）。
- どの値も、自分の行の基準と校正状態を名乗ります。比較台の凡例と報告.csv の「表示中の値」は、その行の録音の答えの基準で書き、報告.csv の列の見出しは基準を名乗りません。入口の表で、フォルダの基準と違う行と stale の行の値は、その行の基準を値の横に書きます。CSV の絶対レベルの列は「dB(A)」と書かず（「Leq A特性」）、隣の列がその行の基準を書きます。まだ何も読んでいないとき、レベルの名前は基準を名乗らず（「dBFS」と仮定しない）、線のない軸は「[単位不明]」と書きます。中央値の線（基準群・チャンネルを合わせた線）は、そのすべての録音が校正済みのときだけ校正済みです。画面と報告は同じ定義（`medianInputOf`）を使います。手で入れたスペクトログラムの色の範囲は、入れた行と同じ同一性の行だけに効き、ほかの基準の行は自分の自動の範囲のままです。
- 集合の抜けも閉じます。チャンネルで分けた群はそのチャンネルの中央値、空の基準は n=0 と除いた理由を書き（n=1 にしない）、時間軸は長さが違っても同じ軸、比較の絵が計算中か古ければ同一性はなしです（答えがもう得られないときは、前の同一性の段落の決まり）。比べるチャンネルのない群の録音も、集合が理由（`no-channel`）とともに除きます。除いた録音と理由は見出しに書きます。
- テスト: `src/test/axisNames.test.ts` › no absolute level falls back to a bare "dB" unit anywhere in src (a default, ?? / || / ternary, or return): it names its reference, or says full scale (R4, R7, A50)
- テスト: `src/test/axisNames.test.ts` › every axis-name string, in every language, names its quantity and its unit (R4)
- テスト: `src/test/axisNames.test.ts` › no plot names an axis through gui-core's drawValueAxis or fittedAxisTitle, which keep only the unit when the name is long: every name is fitted by axisTitle.ts, quantity and unit (R4)
- テスト: `src/test/figureTicks.test.ts` › a value axis writes no two tick labels over each other, however short the plot: fewer ticks on a short one, each still at its own value (R4)
- どの UI テストでも、Figure が実際に書いた目盛りの数字のインクが重なると落ちます（`src/test/uiSmoke/canvasAudit.ts` の `__tickAudit`。1 回の描画の中で、数字だけの目盛りの文字の外接する四角どうしが重なれば報告する。単位や文字の付いた目盛りは見ない）。
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every ui-smoke test fails on two tick labels a Figure writes over each other, and on none that only stand close (R4)
- テスト: `src/test/axisNames.test.ts` › a CSV column's value axis names the unit its header gives, and says when it gives none
- テスト: `src/test/axisNames.test.ts` › a name too long for its axis keeps its quantity and its unit: smaller, on two lines, then its quantity shortened
- テスト: `python-backend/test_stage_view.py` › test_a_time_signal_names_the_measure_a_step_made_of_it
- 処理のあとの信号の値の単位は、wandas がチャンネルに付けた単位をそのまま使います（`stage_view.py` の `channel_unit`、段の説明の `unit`）。wandas 0.13.2 から、wandas が操作のたびに単位を決めます。累乗は単位を累乗し（`power(2)` は `Pa^2`）、2 つの信号の積は単位の積、指標は自分の単位（`sone`、`acum`、`asper`）、dB のレベルは wandas の言葉（`dB SPL re 2e-05 Pa`）です。アプリは操作の履歴をたどって単位を直しません。wandas が単位を名乗れないときは `''` で、軸は単位を名乗りません。
- 量（`measure`）は、wandas のレベルの種類（`ChannelCalibration.level`）と、測った手順から決めます（`stage_view.py` の `measure_of`）。種類が `power`（振幅の 2 乗、振幅どうしの積など）なら `power`（「パワー」）、`none`（wandas がレベルを決めない量。振幅の 3 乗など）なら `unknown`（「値 [単位不明]」）、rms_trend・sound_level のあとは `rms`・`timeWeightedRms` です。指標は単位で名前が決まります。振幅を 2 以外に累乗した量（「振幅の 3 乗」）は、wandas がレベルを決めないので、名乗りません。名前の文字は Python では作りません。`measure` と `measureExponent` を webview の `src/webview/figure/axisNames.ts` が `strings.ts` の `axisRaised`・`axisQuantityUnknown` で言葉にします。webview は単位の文字列を書き換えません。軸名も読み値も、送られた単位をそのまま書きます。`figureModel.test.ts` の構造検査は、式のすぐ後ろに累乗の記号（上付き数字、`^`）を書き足すコードを、構文木でどこでも見つけて失敗します。
- テスト: `python-backend/test_stage_view.py` › test_the_unit_of_a_signal_after_operations_is_wandas_own
- テスト: `src/test/figureModel.test.ts` › the structural check fails on each injected bug: every violation of class sweep 1 (reference, aggregation) and the first ones (an axis name, pending in n, two identities on one axis, a CSV header without its reference)
- テスト: `src/test/uiSmoke/spectrumOctaveBands.spec.ts` › the cursor spectrum names its level axis as Compare does, uncalibrated, and its lines in a legend
- Tracks の行の軸（振幅、スペクトログラムの周波数、時間）も、ほかの図と同じ部品（Figure）が、同じ目盛りの決め方・数字の書き方・文字・軸の名前で描きます。振幅の目盛りは、波形がその値を描く高さに置きます。
- 伝達関数は、2 つのチャンネルの単位が同じなら利得（「利得 [dB]」）、違えば単位の比を基準にした伝達レベル（「伝達レベル [dB re 2e-05 Pa/V]」）で描きます。比較台の段もペアの図と同じ決め方です（`stage_view.py` の `_transfer_rows`）。
- ペアの値は、両側が校正済みのときだけ校正済みです。1 つの録音の 2 チャンネルなら両方のチャンネル、基準スロットに対するペアなら録音と基準スロットの側で決めます。片方でも未校正なら、軸は「利得 未校正 [dB]」のように書きます（比較台の段もペアの図も同じ。`figureModel.ts` の `pairCalibration`、ペアの図はバックエンドの `calibrationStatus`）。ファイルから取り出した 1 チャンネルは、そのチャンネル自身の校正状態を名乗ります（`channelCalibration`）。入力がまだないとき、軸は「[単位不明]」と書きます。dBFS や FS を仮定しません。
- テスト: `python-backend/test_stage_view.py` › test_a_transfer_function_of_two_units_is_drawn_as_its_transfer_level_named_by_its_reference
- 右の 2 本目のレベル軸の数字も、軸の名前に重ねません。入らなければ全部を小さく書きます。時間軸の帯の名前も、ほかの軸の名前と同じく `fitAxisTitle` で合わせます。
- 軸名はキャンバスの中に書きます。どのグラフでも、狭くても低くても、軸名の文字がキャンバスの外に出ることはありません。保証するのは共通の部品です。軸に沿う向きは `fitAxisTitle`（`src/webview/figure/axisTitle.ts`）が、渡された長さより長い名前を返しません（小さく → 2 行 → 量を縮める、それでも入らなければ入るまで小さく。量と単位はどちらも落としません。フォントは切り上げません）。軸を横切る向きも、2 行になっても行がキャンバスの端とグラフの間に入るように、Figure が名前の中心を内側へ寄せます。グラフごとに直さず、共通の部品を直します。ブラウザの検査（`canvasAudit.ts` の `__titleAudit`）は、どのテストでも、グラフとその軸のキャンバスに書いた軸名（単位の角かっこで見分けます）の文字の箱が、そのキャンバスの中にあることを書いた時点で確かめます。新しい画面を足したら、`plotContract.spec.ts` の `NAME_SCREENS` に足して、狭い・低い大きさでも確かめます。
- テスト: `src/test/axisNames.test.ts` › a fitted axis name is never longer than the room it was given, at any size and on one line or two; and the font is never rounded up (R4)
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every ui-smoke test fails on an axis name drawn outside the Figure's canvas, each line of a name on two lines too (R4)

**表の行の小さな絵。** 入口の表の各行の左の小さなスペクトログラム（`runtime/common/rowThumbs.ts`）は、その録音を見分けるための目印です。タイルの絵（`runtime/tiles/tilePanel.ts` が取り置き、図のサービスが描く絵）を小さく出したもので、軸もカラーバーも読み値も持ちません。値を読む図ではないので、「両軸に量・単位・基準」の外に置きます。色の範囲はタイルと同じ 1 つで（R9「1 つの範囲を、いつ取り直すか」）、同じ録音は表でもタイルでも同じ色です。色の範囲の両端はタイルの上の 1 行が書きます。絵を頼むのは、表が止まったあと（スクロールや並べ替えが止まって 250 ms）、見えている行だけです。頼まれずに一度に読む録音は、プロジェクトの決まり（R1、`LARGE_BASE` と `LARGE_BASE_S`）の 30 本、合わせて 30 分までで、見えていない行の録音は読みません。条件の行の「絵」を外すと列ごと消え、表は録音を読みません（フォルダごとに覚えます）。トラックの横の狭い表には出しません。広げた表でも、絵の列を置くとファイル名の列が 180 px を割る幅では出しません（「絵」は選んだまま薄くなり、ヒントに理由を書きます。広げれば戻ります）。絵を置けるかどうかは、表の幅ごとに 1 度だけ決めます（狭い表では、絵の列があるときとないときで列の幅の測り方が変わるので、同じ幅で出したり消したりを繰り返さないようにします）。絵があっても行の高さは同じです（R10）。
- テスト: `src/test/rowThumbs.test.ts` › the rows asked a picture for have none kept, in the rows' order, of no more recordings than the limit; a recording's channels count once
- テスト: `src/test/rowThumbs.test.ts` › a row keeps its height with a picture: the picture is lower than a row, in a column of its own
- テスト: `src/test/uiSmoke/rowThumbs.spec.ts` › the rows in view have their recording's small spectrogram; no row out of view is read, never more than the limit at a time; Pictures takes them off and is remembered
- テスト: `src/test/uiSmoke/rowThumbs.spec.ts` › a table too narrow for the pictures beside the file names shows none and says why; widened, they are back
- テスト: `src/test/uiSmoke/rowThumbs.spec.ts` › at any width of a narrow window the table settles on pictures or none, and the page goes on answering

**分布の小さな絵。** 上のボタンの列の「分布」（窓いっぱいの分布図）では、見えている録音が 60 本（`screens/distributionFigure.ts` の `PICTURED_MOST`）までで、段に入るとき、点と棒の代わりに、録音ごとの小さなスペクトログラムを値の軸の上のその値の所に立てます（絵の横の真ん中が値）。重なる所では上に積み、段の高さに入らなければ絵を小さくし、それでも入らなければ下の絵の頭が見えるだけ重ねます。60 本より多いか、それでも入らないときは、これまでどおり点と棒です。どちらで出しているかは、読み値の行が言います（読んでいる点がないとき）。点で出しているときは、点 1 つが録音 1 本で、押すと選べることを書きます。拡大して見えている録音が減れば絵になります。

- 図、軸、目盛り、読み値、役割の線、Alt+ドラッグの範囲選び、拡大は Python の図のままです。絵は、図のサービスが答えた各録音の位置（`inspect().lanes[].bins`）に置くだけで、画面は値も位置も計算しません。拡大や移動では、新しい答えの位置へ動きます。
- 絵で出している間は、描いていないものを読みません。点、棒、目盛り、本数の軸は描かず、絵の上ではその録音を名前で読みます（どこに乗っていても同じ録音）。絵のない所を押すと、これまでどおりその区間を選びます。役割の線は絵の上に描き、読めます。
- 絵を押すと、その録音を選び、「触れると鳴る」がオンならその場で鳴らします（もう一度押すと止まります）。タイルを押したときと同じです。範囲から外れた録音の絵は薄くします。役割のある録音の絵には役割の色の縁を付けます。
- 条件の行の「絵」は、表と分布で同じ 1 つの選択です。外すと点と棒になり、録音を読みません。読むのは、絵で出している録音だけです。表の横の小さな分布図と、ブラウザー版は点と棒のままです。
- テスト: `src/test/distributionPictures.test.ts` › each picture's middle is at its row's value, on the lane's foot, or on another where it would cover it; none leaves its lane
- テスト: `src/test/distributionPictures.test.ts` › stacks too high for a lane take smaller pictures, then lie over one another in part; where not even their edges would show there are none
- テスト: `src/test/figureBinsLane.test.ts` › rows the screen shows as pictures: no bar, dot, tick or count axis is painted; under a picture its row is read by its name, beside them only a role's line is a point, and an empty place picks its bin
- テスト: `src/test/uiSmoke/distributionPictures.spec.ts` › each recording stands on the value axis as its picture: the pointer names it, a press picks and plays it, zooming moves them with the axis, and Pictures off is dots and bars again
- テスト: `src/test/uiSmoke/distributionPictures.spec.ts` › more than 60 recordings in view are counts, and the readout says so; zoomed in to fewer they are pictures

## R5 色は役割を表し、役割のない録音は録音ごとの色

基準は青、比較 1 は黄、比較 2 は紫（暗いテーマでは淡い紫、明るいテーマでは濃い紫）、比較 3 はマゼンタ、差は緑、手順バーに置いた手順のうち動かないもの（実行して失敗した、サンプルレートや値が合わない、前の手順が動かない）と、入口の表で読めない録音や CSV の行と合わない録音の理由はオレンジです（`src/shared/gui/roleColors.ts`）。役割のない録音は、録音ごとに自分の色（青緑・茶・オリーブ・砂色、役割・差・失敗の色と重ならない）を持ち、比較台でもトラック表示でもカーソルスペクトルとペアスペクトルでも同じ色です。どのピークがどの録音の線かを色でたどれるようにするためです。ほかの録音の役割が変わっても、録音が足されても色は変わりません。役割を付けると役割の色になります。解析窓の帯は灰色です。＋ で選べない操作はオレンジにせず、灰色にして理由を書きます（R8）。

**色の見分け。** 役割の色は、どの 2 つも、ふつうの見え方でも、赤と緑を見分けにくい見え方（1 型と 2 型）でも、色の差（CIEDE2000）を 11 以上にします。比較 2 が基準の青と同じくらいの明るさの紫だったとき、暗いテーマの差は 1 型で 0.8 しかなく、重ねた線がどちらの録音か見分けられませんでした（#1292）。役割の色を地にして書く番号の字は、その色の上で 4.5 以上になる黒か白です（`inkOnRole`）。

- テスト: `src/test/roleColors.test.ts` › any two roles are told apart, also by those who do not tell red from green, in either theme (R5, #1292)
- テスト: `src/test/roleColors.test.ts` › a role's number is read on its colour at 4.5:1 or more in either theme (R5)

推移の図では、線は録音ではなくチャンネルです。チャンネルごとに自分の色（上と同じ 4 色）を持ち、どの段でも同じ色で、図の上の凡例に同じ印で出します。5 つ目からのチャンネルは同じ 4 色を破線で、9 つ目からは点線で描き、凡例の印も同じ線の種類にします。1 つの段で見分けられるのは 12 チャンネルまでで、13 個目からは最初の印に戻ります（`src/shared/gui/trendChannelStyle.ts`）。テーマを明暗で切り替えると、開いたままの凡例と線もそのテーマの色になります。

**レベルの絵の色。** レベルを色で描く絵（Tracks の行のスペクトログラム、タイル、推移の 1/3 オクターブ帯の絵、比較台の熱図、録音中の帯、書き出した PNG）は、どの画面でも同じ色見本で描きます。色見本はテーマごとに 1 つです（`src/webview/shell/levelColours.ts`）。明るいテーマでは、小さいレベルが淡い黄、大きいレベルが濃い紫です（淡い黄 → 黄 → 朱 → 濃い紫）。暗いテーマでは、小さいレベルが濃い紫、大きいレベルが淡い黄です（濃い紫 → 紫 → 朱 → 淡い黄）。どちらのテーマでも、静かな側がページの地の色に近い側です。途中の色は色の範囲の 30 % と 68 % の位置にあります。色の帯とタイルの色の見本も同じ色で、両端の値は今までどおり帯が書きます（R4）。値がない所（無音）は、そのテーマの小さい側の色です。色は値ではないので、色見本を替えても値、範囲、読み値は変わりません。自動の色の範囲は、ふつうの背景が静かな側、大きい音がもう一方の側の色になるように決めます（R9「スペクトログラムの色」）。VS Code でテーマを明暗で切り替えると、開いたままの絵と色の帯を、絵を取り直さずにそのテーマの色で描き直します。ブラウザ版は暗いテーマです。符号つきの絵（ケプストログラム、ふだんとの差の赤と青）は、どちらのテーマでも今までどおり 0 が白です。「ふだんとの差」で録音のない所と、録音にその帯の値がない所は灰色です（`noValueColour`）。塗らないと、明るいテーマでは地の白が差 0 の白と同じに見えるからです。書き出した PNG は、画面と同じテーマの色です。

レベルの絵には色見本のどの明るさの所もあるので、絵の上に描く線（再生カーソル、読んでいる点の十字、聞く帯の破線、囲んでいる枠、目安の線）は、そのテーマのインク（明るいテーマでは濃い色、暗いテーマでは白）に反対の明るさの縁取りを付けて描きます。絵の上のラベルは、自分の地の上に書きます。ループの外側は、暗いテーマでは暗くし、明るいテーマでは白へ薄くします（明るいテーマで暗くすると、大きいレベルに見えるためです）。

- テスト: `src/test/figureImageLane.test.ts` › a level is coloured in the theme's level palette: dark theme from dark purple (small) to pale yellow (large), light theme from pale yellow (small) to dark purple (large), held at the ends (R5)
- テスト: `src/test/figureImageLane.test.ts` › the level palette's middle stops are at 30 % and 68 % of the colour range, in either theme (R5)
- テスト: `src/test/figureImageLane.test.ts` › the place of no cell is the quiet end of the theme's palette; signed values keep white at zero in either theme (R5)
- テスト: `src/test/figureImageLane.test.ts` › where an image over recordings has no value is a grey that no signed value has, in either theme: never the white of 0
- テスト: `src/test/figureImageLane.test.ts` › a Figure shown is painted again when the theme is switched, asking for no picture, and no more once disposed (R5)
- テスト: `src/test/canvasOverlays.test.ts` › the cursor over a spectrogram is the theme's ink on a halo, and the loop's outside is darkened on the dark palette and faded on the light one (R5)
- テスト: `src/test/renderScript.integration.test.ts` › the tiles' colour key is the theme's level palette: the dark one by default, the light one under every light theme's body class (R5)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a theme switched while open paints the spectrogram, its colour bar and the cursor over it in that theme's level colours, asking for no picture (R5)

**字と地の明るさの比。** 字と数字は、明るいテーマ、暗いテーマ、2 つの高コントラストのテーマのどれでも、地との明るさの比を 4.5 以上にします（WCAG 2 の数え方）。補助の字は `--muted`、アクセントの色で書く字は `--accent-text`（`--accent` は、オンのボタンの地に使う色です）、図の目盛り・軸の名前・色見本の数字は `axisInk`（`src/webview/shell/levelColours.ts`）で書きます。トラックを 1 枚に書き出す画像の地は、描いたときのテーマに合わせます。失敗と外れ値のオレンジは字にも使うので、テーマごとに値を持ちます（暗いテーマは `FLAG_COLOR` の #e8833a、明るいテーマは `LIGHT_FLAG_COLOR` の #a84400、`src/shared/gui/roleColors.ts`）。#e8833a は白い地で 2.7 しかありません。使えない項目の灰色と、録音の役割の色は除きます。理由：目盛りの数字が明るいテーマで 3.2、見出しの字が暗いテーマで 3.0 しかなく、狭い画面で読みづらいという記録があったためです。

塗ったボタン（重ねて比べる、再生、適用）の上の字は、キーの印（Enter など）も補助の字も、ボタンの字と同じ色で書きます。VS Code は Webview のすべての `kbd` に、キー割り当ての字と地の色を付けます。それはページの地の上の色なので、塗ったボタンの上では字が地に沈みます（重ねて比べるの Enter が、明るいテーマで 1.86、暗いテーマで 1.13 でした）。確かめる試験は、VS Code が付ける書式とテーマの色を付けた画面で、実際に塗られた字と地を測ります（`src/test/uiSmoke/vscodeThemes.ts`）。

オンのもの（押されたボタン、開いているメニューのボタン、鳴っている ▶）の字は、`--accent` の地の上に `--accent-ink` で書きます。明るいテーマと暗いテーマでは白です。高コントラストでは `--accent` がテーマのフォーカスの色（暗いほうはオレンジ `#f38518`）なので、白い字は 2.57 しかなく、読めませんでした。フォーカスの色は、テーマがページの地から浮き立つように選んだ色なので、ページの地の色（暗いほうは黒、明るいほうは白）で書きます。オレンジや青の地は残すので、オンであることは今までどおり見えます。録音中の ● も同じ決まりです（`--recording` と `--recording-ink`）。指している項目や、鳴っている役割のチップの控えめな地は `--rest` です。明るいテーマと暗いテーマでは線の色（`--line`）ですが、高コントラストの線は字と同じくらい明るい境界線の色なので、字の色をうすく混ぜた地にして、オンのものには字の色の枠を付けます。

**ブラウザ版のテーマ。** ブラウザ版には VS Code のテーマがないので、OS の明暗の設定に従い、開いたまま設定が変わったときも追います。設定が分からないときは暗いテーマです（`src/webview/runtime/common/systemTheme.ts`）。役割の色もレベルの絵の色も、VS Code の同じ明暗と同じ値です。

**部品の境界とフォーカス。** 押すものと入力欄の枠は `--edge` で描き、地との比を 3 以上にします。`--line` は画面を区切る線の色で、薄いままです。両方を濃くすると、押せる所が区切りの線に紛れます。主な操作のボタンの地は `--accent`、その上の字は `--accent-ink` です。フォーカスは太さ 2、すき間 2 の枠で、色は `--focus`（VS Code のフォーカスの色）です。

- テスト: `src/test/systemTheme.test.ts` › the browser version is light while the operating system is, changes with it, and is dark where nothing is said (D06)
- テスト: `src/test/uiSmoke/standardSizes.spec.ts` › at ${width}×${height}, in the four kinds of theme, every arrangement keeps its controls inside the page and its words readable (D23)
- テスト: `src/test/uiSmoke/standardSizes.spec.ts` › at 320 px nothing runs over the page's side in any arrangement (D23)

**字と押す場所の大きさ。** 字は 12 px 以上、押すものは縦横とも 28 px 以上です（`docs/design-spec.md` の D09、D10）。図の中の字は `PLOT_TEXT_PX`（`src/webview/figure/ticks.ts`）で書き、部屋に入らない軸の名前だけを R4 のとおり小さくします。例外は 2 つです。一覧の幅や行の高さを変える細い境目は、線のまま残します。太くすると隣の行を押せなくなるからで、代わりに矢印キーで動かせます。トリガーの印の ▶ と × は 24 px です。図の上に並ぶので、大きくすると波形を隠すからです。

- テスト: `src/test/uiSmoke/sizes.spec.ts` › no word is under 12 px and nothing to press under 28 px, in every arrangement at ${width}×${height} (D09, D10)
- テスト: `src/test/renderScript.integration.test.ts` › words are read at 4.5:1 or more on every ground of the light and the dark theme: the secondary words, the accent as words, a figure's axis numbers (R5)
- テスト: `src/test/figureImageLane.test.ts` › every number and name beside a Figure's lanes and its colour bar is written in the theme's axis ink (R5)
- テスト: `src/test/exportDownloads.test.ts` › the rows' image stands on the ground of the theme its canvases were drawn in, so their axis words are read on it (R5)
- テスト: `src/test/uiSmoke/themeContrast.spec.ts` › a key's mark, and every other word, on a filled button is read at 4.5:1 or more in VS Code's light, dark and high-contrast themes, whatever VS Code's own style gives a kbd (R5)
- テスト: `src/test/uiSmoke/themeContrast.spec.ts` › every word of a control that is on is read at 4.5:1 or more in VS Code's light, dark and high-contrast themes, and on is still plain to see: buttons, menus, the switch and the bottom bar of every arrangement (R5)

- テスト: `src/test/uiSmoke/stageReturn.spec.ts` › in Compare, colour is the role's: a recording without one has its own colour, its name in the legend
- テスト: `src/test/uiSmoke/roleChips.spec.ts` › in the track view, each recording without a role has its own colour on its lane and its chip, as in Compare; a role gives it the role's colour
- テスト: `src/test/renderScript.integration.test.ts` › directory selection mode keeps an existing track and its own colour when a new earlier tree item appears
- テスト: `src/test/canvasOverlays.test.ts` › drawAnalysisWindowBand is a neutral grey, not a role's or the failure's hue, on a dark and a light lane (R5)
- テスト: `src/test/entrySlots.test.ts` › a recording beside the table is drawn in its role's colour, else its track's own, else the first own colour (R5)
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › the comparison draws its difference in the difference's green and its recordings in their roles' colours, neither in the other's nor the failure's orange (R5)
- テスト: `src/test/uiSmoke/trackStage.spec.ts` › a step that cannot run on these recordings says why: ＋ greys a 48 kHz-only step out, and a step failing on a file is marked with wandas' reason on the plot
- テスト: `src/test/trendPanel.test.ts` › channels past the own colours are told apart by their line: the same colours dashed, then dotted, in the figure and the legend alike
- テスト: `src/test/trendPanel.test.ts` › a theme switched while the trend is shown gives the legend and the lines the new theme's own colours, with nothing read again
- テスト: `src/test/figureComponent.test.ts` › a line the screen styles with a dash is drawn broken and says so; a line without one is whole
- テスト: `src/test/uiSmoke/entry.spec.ts` › a picked CSV attaches its attributes by asd-insight's rules and lists what did not match with why (I5)

## R6 比較は重ね描き、線の順は決まった順

比較は dB の差ではなく重ね描きです。実線で、塗りつぶしません。線を描く順は、図の指定に書いた決まった順です。画面に見えているレベルでは並べ替えません（どの線が上かが拡大のたびに変わらないようにするためです）。

**比較台の重ね図。** 描く順は図の宣言に書いた順に固定です（`src/webview/charts/compareOverlay.ts`）：役割のない録音、基準（1 本の録音か群の中央値）、比較 1、比較 2、3。後に描いた線が上で、ポインターで読んだ線だけを最後に描きます。レベルでは並べ直しません。同じ距離の点を読むときは、宣言の先の線を取ります（`python-backend/figures/pick.py`）。帯域、時間信号、トリガーのイベントの線も同じ宣言の順です。
- テスト: `src/test/compareOverlayFigure.test.ts` › the overlay's spec declares its lines in the order they are drawn: no role, the base, compare 1, 2, then the Δ lane of compare 1 − the base (仕様 1)
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › the spectrum overlay is one Figure on the new path: the old overlay and Δ canvases are not shown, its lines are in the declared order and the roles' colours
  - このテストは、Figure が言う順（`inspect()`）だけでなく、キャンバスに実際に線を引いた順（基準、比較 1）も確かめます。

**重ねるの PNG は条件も書きます。** 線の図でも、2 つのスペクトログラムを重ねた絵でも同じです。 録音の名前の上に、入力から見ている手順までの並びと、区間（なければ「全体」）を書きます。ファイルから開いたレシピは、ボタンにそのファイルの名前を出し、直したら「変更あり」と付けます。
- テスト: `src/test/stepBar.test.ts` › the conditions a figure is of are said in words, for its PNG: the steps that run up to the one shown, and the region (D15)
- テスト: `src/test/stepBar.test.ts` › a chain opened from a file is named after the file, and after it as edited once changed; ↶ brings the name before it back

**線のそばの名前。** 比較台の線の図では、線のそばに、役割の番号と録音の名前を書きます。色の違いだけでは、どの線がどの録音かを言えない人がいるからです。凡例は残します。録音が 6 本以下なら全部に、7 本以上なら役割のある線だけに付けます（`compareOverlay.ts` の `NAMED_MOST`）。名前は、ほかの線とほかの名前に重ねません。線が離れた山を持てば山の横に、なければ線の離れた所に、どちらもなければ図の右端に並べて細い線で結びます（`src/webview/figure/lineNames.ts`）。指している間は動かず、読み値の十字が名前より手前です。PNG にも残ります。差の段、イベントの線、1 本ずつの段には付けません（段の名前が録音の名前だからです）。Tracks のカーソルスペクトルにも付けません。再生中に線が動き続けるので、名前も動いて読めないからです（すぐ横の凡例が名前を言います）。
- テスト: `src/test/lineNames.test.ts` › a name stands beside its own line, nearer to it than to any other, on no line and on no other name (R6)
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › each line of the overlay has its recording's name beside it, which a pointer over the figure does not move (R6)

**同じ名前の録音。** 開いた録音の中に同じファイル名があるときだけ、フォルダを前に付けて「line-A / fan-01.wav」と書きます。フォルダも同じなら、違いが出る所まで上のフォルダを足します。絞り込む前の全部の録音で決めるので、絞り込んでも名前は変わりません。決めるのは 1 か所（`src/shared/dataset/recordingTitles.ts`）で、一覧、凡例、線のそばの名前、読み値、下のバー、知らせ、タイル、PNG、レポートがそれを使います。短く切るときも、フォルダの終わりは残します（`nameTail.ts` の `titleTail`）。絞り込みと CSV の突き合わせは、これまでどおりファイル名とパスで行います。
- テスト: `src/test/recordingTitles.test.ts` › a recording is written with its folder only where another opened one has its name (R6)
- テスト: `src/test/recordingTitles.test.ts` › a name cut short keeps the folder that tells it from the other (R6)

線を重ねる図（比較台の重ね図、カーソルスペクトル、ペアの図）は、どれも図のサービスの絵を Figure が描きます。線を描く順は図の指定の順（Tracks では行の順）で、レベルでは並べ替えません。色は役割の色のままで、順によって変わりません。マウスで強調した線は、この順とは別に、上の層に太く描きます。

**時間オフセット。** 比較台の時間は、並べる（Tracks）が見せている共通の時間軸です。トラックに時間オフセットがあれば、その録音は比較台でも同じ位置にあります（符号も同じ）。オフセットは、scan が録音の Frame に 1 回だけ付ける wandas の `source_time_offset` です（`with_source_time_offset`）。区間の切り出し（`trim(reference="source")`。一番近いサンプルに丸める）も、結果の時刻も、wandas が運ぶこの値から出します。アプリが持つのは、wandas に無い、重なる範囲の求め方と列の刻みのそろえ方だけです（`python-backend/services/timeline.py`）。オフセットがどれも 0 なら、頼む内容も答えもオフセットのないときと 1 バイトも違いません（`trackStageModel.ts` の `placedSpec`）。

- **時間が横軸の図**（入力、フィルター後の波形、スペクトログラム、時間変化のレベル、トリガーの時刻）は、録音をそれぞれの位置に描きます。STFT のように列で計算する手順は、音の前に 1 列より短い無音を足して計算し、列の時刻をオフセット 0 の録音の列にそろえます（`timeline.py` の `after_silence`）。音は 1 サンプルも捨てません。切り始めを後ろへずらしてそろえると、録音の先頭の数ミリ秒にある打音が消えるからです。無音を足すのは列を作る手順の直前なので、その前のフィルターは録音の先頭のサンプルから計算します。そのため先頭の 1 列は、録音の始まりより前の時刻に立つことがあり、その録音の図に描きます。録音の始めと終わりの数列は、窓の一部が録音の外にかかり、音が少なくなります。始まりが同じ録音どうしならどれも同じだけ少ないのでそのまま比べますが、オフセットで始まりが違う録音どうしでは、同じ音でも 10 dB 以上の差に見えます。そこで始まりが違うときの中央値、Δ、重ねたスペクトログラムは、どの録音でも窓の全部が音の中にある列だけから作ります（`figures/answers.py` の `whole_points`）。残る音が窓の長さの 2 倍ほどより短く、そのような列が 2 つより少ないときは外せないので、端の列も入れて比べます（端では差が数 dB ずれます）。粗さのように無音から音への変わり目を値にする量では、先頭の値が大きく出ることがあります。列の間が窓より広く、その列に音が 1 つも入らないときは、描きもしません。値を動かしたり補間したりはしません。中央値、Δ、重ねたスペクトログラムは、結果の時刻がいちばん近い列（サンプル）どうしで、どの録音にもある部分だけから作ります（`figures/answers.py` の `shared_points`。時刻の差は半サンプルまでです）。共通の部分がなければ描かず、理由を言います。
- **2 本を使う手順**（基準スロットに対する相互相関、コヒーレンス、クロススペクトル、伝達関数）は、共通の時間軸で重なる部分で計算します。範囲の求め方は、並べるの下のペアの図と同じ関数です（`timeline.py` の `common_span`）。始まりは、区間の始まり以後で最初の、基準の録音のサンプルの時刻にそろえます（`at_base_sample`。区間の前の手順がサンプルレートや始まりを変えていれば（リサンプル、レベルの推移、トリム）、そのあとの音のサンプルで、2 本ともまだ音がある所からです）。区間をどこに置いても、2 本のずれが 1 サンプル変わったりしないためです。サンプルへの丸めは、ここは wandas の規則（始めも終わりも一番近いサンプル）、ペアの図は長さを切り捨てる前からの規則なので、終わりが 1 サンプル違うことがあります。B を A にそろえるオフセットを入れると、相互相関の山はラグ 0 に来ます。
- **時間の軸がない 1 本の手順**（平均スペクトル、1/N オクターブ）は、録音全体の値なので、オフセットでは変わりません。同じ値なので計算もし直しません。
- **区間**は共通の時間軸の秒です。録音はそれぞれ自分の部分（区間からオフセットを引いた範囲のうち、録音にある所）を出します。区間はアプリ全体で 1 つです（下の「区間は一つ」）。手順の設定にある時刻（trim など）は、録音の中の秒のままです。カーソルも、オフセットを変えたときは同じ秒のままです（`regionInView.ts` の `keepTimes`）。トラックを足したり外したりして時間軸の長さが変わるときは、カーソルは軸の中の位置（割合）を保ち、区間は秒のままです。テスト: `src/test/uiSmoke/compareOffset.spec.ts` › the frame and the cursor stay at the times they were set at when a track's offset changes, there and back。`src/test/uiSmoke/trackIdentity.spec.ts` › span-changing selection keeps the region's seconds, and refreshes cursor labels while retaining normalized cursor and zoom
- **区間は一つ。** 区間（時間の範囲）はアプリ全体で 1 つだけです。並べる（Tracks）の枠の横幅（ループ）も、重ねる（Compare）の手順バーの区間のチップも、同じ 1 つの区間です。どちらの画面で作っても、変えても、消しても、図、計算、再生、書き出し（WAV、レポート）に同じように効きます。消すと、どこでも録音全体に戻ります。同じ録音を見ているのに、画面によって違う区間の図や音になると、気づかずに別の所を比べてしまうからです。
  - 区間は共通の時間軸の秒で、1 か所だけが持ちます（`src/webview/state/comparison.ts` の `region`、変えるのは `setRegion` と、録音が替わったときの `forgetRegion` だけ）。並べるのループ（`viewState.loop`）は、それを今の時間軸で描くための割合です。録音がある所までしか描かず、計算も、いま比べている録音（比較 1〜3 のうち選んだもの）がある所までです（`regionReached`）。別の枠の録音が短くても、選んだ録音の区間は短くなりません。
  - 区間の時間に音のない録音は、▶ を押しても鳴らさず、そう言います（`trackSounds.ts` の `outsideRegion`）。先頭から鳴らすと、枠にない音を枠の音と取り違えるからです。
  - 重ねるの ↶ ↷ は、手順と区間を一緒に戻します。戻した区間は並べるでも同じです。並べるで変えた区間は、重ねるを開いたときに 1 回の変更として ↶ に入ります。下のバーの「くり返す」は、最後に消した区間を戻します。
  - 重ねるの区間のチップに「一時的に外す」はありません。重ねるだけ録音全体、という状態を作らないためです。外すのは × です。
  - トリガーのイベントの ▶ は、そのイベントの長さだけ鳴らします。区間は変わりません。
  - 枠の外をクリックすると、区間はどの画面でも消えます（「くり返す」で戻ります）。
  - 時間の範囲が入ったレシピを開くと、その範囲が区間になります。↶ で前の手順と区間に戻ります。範囲のないレシピなら、今の区間のままです。区間の手順が 2 つ以上あるレシピは、理由を出して開きません（`recipeOpen.ts`）。範囲の始まりが録音の終わりより後のレシピも、録音がどこまでかを言って開きません（`recipeFiles.ts` の `read`）。
  - 別のフォルダを開くか一覧を空にすると、区間と帯は外れます。前の録音のために選んだ秒と周波数だからです。
  - トリガーで外したイベントは、外したときに計算していた部分（その録音の中の秒）でだけ外れます。イベントの番号はその部分の始まりから数えるので、ほかの録音に切り替えたり、時間オフセットを変えたりして部分が変わると、同じ番号が別のイベントを指すからです。部分が変わると外したイベントは戻り、そのことを言います。同じ部分に戻すと、また外れます（`eventExclusion.ts` の `eventsPart`）。
  - テスト: `src/test/uiSmoke/compareOffset.spec.ts` › an event left out is the one picked, whichever recording is compared and wherever a track is moved: in another part of it all are in again, and said to be
  - 表の値（CSV の列）とタイルは録音ごとの値と絵なので、区間では変わりません。
  - テスト: `src/test/uiSmoke/oneRegion.spec.ts` › a region made, changed or taken away in Tracks is so in Compare
  - テスト: `src/test/uiSmoke/oneRegion.spec.ts` › a region made, changed or taken away in Compare is so in Tracks, and nothing sets it aside there
  - テスト: `src/test/uiSmoke/oneRegion.spec.ts` › ↶ and ↷ in Compare put the region back for every screen, one set in Tracks too
  - テスト: `src/test/uiSmoke/oneRegion.spec.ts` › the region keeps its seconds when a track is moved in time
  - テスト: `src/test/uiSmoke/oneRegion.spec.ts` › the region compared ends with the recording being compared, not with a shorter one in slot 1
  - テスト: `src/test/uiSmoke/oneRegion.spec.ts` › a Recipe opened with a range makes it the region on every screen, ↶ takes it back; one without leaves the region
  - テスト: `src/test/uiSmoke/oneRegion.spec.ts` › a Recipe with two regions does not open and says why: the chain and the region stay
- 基準の群の録音は、トラックになっていればそのオフセット、なっていなければ 0 です。▶、Δ の帯、区間の再生も、描いた位置と同じ時刻から鳴ります。
- 凡例は、オフセットのある録音の名前の後ろに「−0.100 s」と書きます。0 なら何も書きません。読み値、録音ごとの段、PNG と CSV の線の名前にも入れます。レポートは、報告.csv の列と 定義.json の `timeOffsets` に書きます（オフセットのある録音がないときは、列も項目もありません）。レポートの Recipe は全部の録音に 1 つなので、オフセットを持ちません。区間があるときは、手順の区間を元の時刻（`reference: source`）で切るように書くので、各ファイルの Frame に `timeOffsets` の値を `with_source_time_offset` で付けてから Recipe をかけると、比較台と同じ数字になります。区間が 0 秒より前から始まるときは、wandas が負の時刻で切れないので、区間を 0 秒から始まるように後ろへずらした Recipe（`….from0.recipe.json`）も一緒に書きます。wandas ではこちらを使い、同じ秒数を全部のファイルのオフセットに足します（定義.json に書きます）。もとの Recipe は比べた区間のままなので、アプリで開き直すと同じ区間に戻ります（`compareReport.ts` の `laterBy`）。ただし録音の始まりが区間の中にあるときは、比較台が列を作る手順の前に足す無音と、始まりの違う録音どうしの比較で端の列を外すことは、Recipe に入っていません。
- テスト: `python-backend/test_scan_timeline.py` › test_with_no_offset_a_scan_on_the_timeline_is_the_scan_of_the_files_own_seconds
- テスト: `python-backend/test_scan_timeline.py` › test_an_offset_that_aligns_two_recordings_moves_their_correlation_peak_to_lag_0
- テスト: `python-backend/test_scan_timeline.py` › test_a_recording_over_the_base_gives_the_numbers_of_the_pair_view_under_the_tracks
- テスト: `python-backend/test_scan_timeline.py` › test_a_step_in_columns_is_computed_at_the_columns_of_a_recording_with_no_offset
- テスト: `python-backend/test_scan_timeline.py` › test_an_offset_loses_no_sound_at_the_start_of_the_recording
- テスト: `python-backend/test_scan_timeline.py` › test_a_spectrogram_has_the_sound_its_average_spectrum_is_made_of
- テスト: `python-backend/test_scan_timeline.py` › test_columns_that_hear_the_silence_before_a_recording_are_in_no_comparison
- テスト: `python-backend/test_scan_timeline.py` › test_recordings_that_begin_at_one_time_are_compared_from_their_first_column
- テスト: `python-backend/test_scan_timeline.py` › test_a_column_of_silence_alone_is_not_drawn
- テスト: `python-backend/test_scan_timeline.py` › test_the_sound_and_its_events_stand_at_the_recordings_place
- テスト: `python-backend/test_scan_timeline.py` › test_a_step_with_no_time_axis_is_of_the_whole_recording_whatever_its_offset
- テスト: `python-backend/test_scan_timeline.py` › test_a_region_is_of_the_timeline_and_each_recording_gives_its_own_part
- テスト: `python-backend/test_scan_timeline.py` › test_with_no_common_part_the_scan_says_so_for_good
- テスト: `python-backend/test_scan_timeline.py` › test_a_difference_over_time_is_of_the_same_times
- テスト: `python-backend/test_scan_timeline.py` › test_a_median_over_time_is_of_the_part_every_recording_has_and_none_without_one
- テスト: `src/test/trackStageModel.test.ts` › a time offset set on a track goes with the scans it bears on; with none set, every scan is asked as it was
- テスト: `src/test/trackStagePainter.test.ts` › a recording with a time offset says so beside its name, a group how many of its have one; with none, the legend is as it was
- テスト: `src/test/benchReport.test.ts` › a report says the time offset of each recording that has one, and its Recipe, which holds none, cuts by source time; with none, no file of it changes
- テスト: `python-backend/test_scan_timeline.py` › test_a_scan_is_plain_wandas_on_the_frame_with_the_offset
- テスト: `python-backend/test_scan_timeline.py` › test_the_reports_recipe_on_frames_with_their_offsets_gives_the_numbers_of_the_comparison
- テスト: `src/test/uiSmoke/compareOffset.spec.ts` › a track's time offset is in effect in Compare: the two waveforms meet, their correlation peaks at lag 0, and the offset stands beside the name
- テスト: `src/test/uiSmoke/compareOffset.spec.ts` › ▶ in Compare plays the region of the tracks' time axis: a recording with a time offset from its own part of it

**スペクトログラムを重ねる（比較台の選択肢）。** 手順が音そのもののスペクトル（平均スペクトル、全体のスペクトル、1/N オクターブ）のとき、比較台は、線の重ね図の上に、基準の録音 1 本のスペクトログラムを下、比較の録音のスペクトログラムを上にして、1 つの段に重ねて描きます。はじめから出ていて、「重ねたスペクトログラムを隠す」を押すと消え、何も計算しなくなります。もう一度押すと（「スペクトログラムを重ねる」）また出ます。選んだほうは覚えておき、パネルを閉じても VS Code を再起動しても同じです（`touchPlays` と同じ仕組み）。押さずに出すのは、本当に重ねられるときだけです。重ねられないとき（下の「重ねないとき」）は、枠も理由も出さず、線の重ね図だけです。長さ（どちらにも時間オフセットがないとき）やサンプリング周波数が違う 2 本は、頼む前に分かるので頼みません。ボタンを押したときは、重ねられない理由を書きます。線の重ね図はこの絵を待ちません。低いウィンドウでは、2 つの図を押しつぶさず、それぞれ読める高さを保って、比較台が縦にスクロールします。熱図に Δ の段が無いことは変わりません。時間×周波数の差は計算しません。

- **使う答え。** 高さ（周波数）ごとの薄さを決めるのは、下の Δ の段と同じ Δ です（比較 − 基準、スペクトルの点ごと。図のサービスが、Δ の段と同じ宣言、同じ手順で、同じ答えから作る：`python-backend/figures/service.py`）。絵は、同じ手順の並びのうちスペクトルの手順だけを wandas の STFT に替えて走査したスペクトログラムです（`src/webview/runtime/compare/trackStageModel.ts` の `spectrogramSpec`）。区間、フィルター、チャンネルはスペクトルと同じで、平均スペクトルの FFT 点数と窓も同じなので、絵は Δ を出した音そのものの絵です。スペクトル、Δ、見出し、読み値の数は何も変わりません。
- **描き方の決まり（配置）。** 描く行ごとに、その高さに入る Δ の点のうち |Δ| が最大の点を取ります（同じなら先の点。点が 1 つも入らない細い行は、行の中央が入るセルの点）。|Δ| が 3 dB 以下なら強さ 0、9 dB 以上なら強さ 1、その間は比例です。符号は Δ の符号で、正なら比較のほうが、負なら基準のほうが大きい高さです（`python-backend/figures/thinning.py` の `fade_rows`、`fade_point`）。Figure は、どの高さにも両方の録音のセルを薄い無彩色で描き、強さのある高さには、大きいほうの録音のセルをその役割の色で、強さの分だけ重ねます（`src/webview/figure/imageLane.ts` の `stackPixelsOf`）。地はレベルの色見本ではなく無地です。枠の右に、残った高さの印と、2 つの役割の色の帯を描きます。3 dB と 9 dB は図のサービスの定数で、絵に入れて返します。
- **薄い高さは無音ではありません。** 強さ 0 の高さも、そこにある音を薄く描きます（消しません）。薄いのは「平均スペクトルの差が小さい」ことだけを表します。平均では同じでも、一瞬だけ違う音（1 回の打音など）は薄い高さに隠れます。絵のすぐ上の行に、下と上の録音の名前、2 つの dB、「薄い所も無音ではない」ことを必ず書きます。残った行の数は書きません（次の「注意書きは 1 行」）。PNG にも録音の名前と同じ決まりを書きます。
- **スペクトログラムにない録音。** 重ねた絵は基準と比較の 2 本だけです。線の図に出ているのに絵に入っていない録音は、役割があってもなくても、絵の上に「スペクトログラムにない録音: fan-04.wav」と書きます。細い山を持つ録音があっても、絵だけを見ると違いがないように読めるからです。3 本以上なら 2 本の名前と残りの本数を書き、押すと全部を開けます。「この録音と重ねる」を押すと、絵の比較の側がその録音に替わります。役割がなければ空いている比較に入れ、空きがなければどの比較と替えるかを選びます。PNG にも名前を残します（`src/webview/runtime/compare/stageStack.ts`）。
- **注意書きは 1 行。** どの幅でも、注意書きは 1 行（上と下の録音、薄くても無音ではないこと。残った行の数は、図の高さで変わるので測った値ではなく、書きません）にし、2 つの dB だけを「見方」に入れます。PNG には全部を残します。
- **重ねないとき。** 重ねるかどうかは図のサービスが決めて、理由を返します（`python-backend/figures/members.py` の `laid_over`）。2 つの録音の長さが違う（始めか終わりが 1 列より離れている。時間オフセットのある録音が入るときは長さによらず、両方にある列だけを重ね、1 列も無いときだけ重ねない）、周波数の行が違う（サンプリング周波数が違う）、単位・基準・チャンネル数が違う、Δ が出せない（Δ の段が Δ を出さないのと同じ規則）ときは重ねず、2 つの絵を録音ごとの段に、いつもの色でそのまま描き、理由を言葉で書きます。答えを待っている間は、どちらとも決めません。基準が録音の群のとき（1 枚の絵が無い）と、基準か比較が選ばれていないときは、理由だけを書きます。
- **絵の上のマウスは、Tracks の行と同じです（R13）。** 残った高さの音だけを聴くには、そこを枠で囲みます。最大の差の帯は、いちばん上の結論の行のボタンでも聴けます。
- テスト: `python-backend/test_scan_timeline.py` › test_two_spectrograms_are_laid_over_one_another_over_the_part_both_have
- テスト: `python-backend/test_figure_stack_cases.py` › test_the_comparison_still_answers_the_recorded_delta_and_the_recorded_spectrograms
- テスト: `python-backend/test_figures_stack.py` › test_the_pictures_laid_over_one_another_are_the_recorded_ones_and_the_fading_is_of_the_recorded_delta
- テスト: `python-backend/test_figures_stack.py` › test_a_height_that_differs_stays_and_the_rest_is_faint_with_its_cells_whole
- テスト: `python-backend/test_figures_stack.py` › test_where_nothing_differs_every_height_is_faint_and_none_is_missing
- テスト: `python-backend/test_figures_stack.py` › test_the_delta_lane_answers_the_same_before_and_after_the_pictures_are_laid_over_one_another
- テスト: `python-backend/test_figures_stack.py` › test_the_fading_follows_the_two_levels_for_any_delta
- テスト: `python-backend/test_figures_stack.py` › test_recordings_of_other_lengths_are_not_laid_over_one_another
- テスト: `python-backend/test_figures_stack.py` › test_recordings_of_other_sampling_rates_are_not_laid_over_one_another
- テスト: `src/test/figureStackLane.test.ts` › a faint row paints both recordings' sound without colour; a row that stays is painted in the colour of the side the picture says; nothing is painted of silence
- テスト: `src/test/stageStack.test.ts` › pressed: both recordings in one lane, and the row says who is under and over, the picture's two levels, how many rows stay and that faint is not silent
- テスト: `src/test/uiSmoke/figureStack.spec.ts` › a recording whose line is drawn but not its picture is named over the picture, and a press lays it there (R6)
- テスト: `src/test/stageStack.test.ts` › turned off, the choice asks for nothing, and is not offered where there is nothing to offer
- テスト: `src/test/stageStack.test.ts` › kept on, the two are laid over one another with no press; where they cannot be, there is no box and no word, and nothing is tried again
- テスト: `src/test/layoutSettings.test.ts` › the two spectrograms are laid over one another in Compare until that is switched off: on by default, and what was set is kept and comes back
- テスト: `src/test/uiSmoke/figureStack.spec.ts` › Compare opens with the two spectrograms laid over one another, its lines not waiting for them; turned off it stays off
- テスト: `src/test/trackStageModel.test.ts` › the spectrogram of the sound a spectrum is made of: the same chain with that step taken by wandas' STFT, an average spectrum's FFT length kept
- テスト: `src/test/uiSmoke/figureStack.spec.ts` › a pair of which two heights differ: both spectrograms in one lane, the heights the Δ shows stay, the mouse on it is a track's, the PNG is written
- テスト: `src/test/uiSmoke/figureStack.spec.ts` › a pair of which nothing differs on average: no height stays, both recordings are still drawn, and the row says faint is not silent
- テスト: `src/test/uiSmoke/figureStack.spec.ts` › recordings of other lengths are not laid over one another: shown a lane each, as they are, with the reason in words



## R7 ポインタの動きはどのグラフでも同じ

カーソル、最寄りの線の強調、読み値、拡大の操作は、どのグラフでも同じ部品で同じように動きます。マウスは、どの線の点でも、縦横の距離でマウスに一番近い点（半径 20 px 以内）を読みます。細いピークの少し横に置いても、頂上の近くなら頂上を読みます。半径の中に点がなければ、マウスの真下の周波数（時刻）で高さが一番近い線を読みます。← / → は、マウスの下（またはキーボードで選んだグラフ）で読んでいる線の、間引く前のデータの次の点（ビン、帯、サンプル、熱図やスペクトログラムの次のフレーム）を、マウスをその点に置いたときと同じに読みます。1 ピクセルに何点重なっていても、どの拡大でも 1 点ずつ進みます。どのグラフでも同じ部品（Figure、`src/webview/figure/figure.ts`）が受け、次の点は図のサービスが答えます（`figures/pick.py` の `StepAsk`）。ただし、キーボードのフォーカスがあるレーン（クリックしてカーソルを置いたレーン）では、マウスがそのレーンに乗っていても、← / → は再生の時刻カーソルを動かします。これは読み取りではなく再生の操作（聞く位置を動かすこと）だからです（下の「キーボードのフォーカスの例外」）。キーで読み値を 1 点ずつ進めるのは、マウスの下のグラフ（どのグラフでも）で押す ← / → と、フォーカスできるレーンでないグラフ（今はカーソルスペクトルと 2 本を比べる図。どちらも図の部品が描き、Tab で選べます）にフォーカスがあるときの ← / → です。フォーカスしたレーン以外のレーンも、マウスの下なら ← / → で読み値を動かします。カーソルスペクトルとペアの図は、読んだ点の周波数でたがいのカーソルを合わせます。トラック表示の波形のレーンも同じで、マウスの下のレーンだけが点を読み（時刻は目盛りと同じ全体の時間軸）、ほかのレーンはその時刻に線を引きます。スペクトログラムのレーンは、ほかの色の図と同じく、マウスの下のマスの時刻・周波数・レベルを読みます。クリックで決めるカーソル（カーソルスペクトルの時刻と解析窓）はこれとは別です。ただし、クリックがカーソルを置く時刻は、マウスの画素の時刻ではなく、押したときにレーンの読み値が読んだ点の時刻です。読み値が何も読まないとき（解析のあとでファイルが変わったレーンなど）は、マウスの時刻です（R13 の「クリックは、読み値が読んでいる点に効きます」）。

**読んだ点には十字の線を引きます。** 読んだ点を通って、段の上から下まで縦の破線を、左から右まで横の破線を引きます（横の線は読んだ線の色）。点だけでは、横軸と縦軸のどこにあるかを目で追えないからです。線の図でも、色の図（スペクトログラム、熱図）でも同じです。棒の図（分布）は、棒そのものが位置を示すので引きません（`src/webview/figure/figure.ts` の `mark.cross`）。

- テスト: `src/test/figureComponent.test.ts`（読み値の記録の各場面）、`src/test/figureImageLane.test.ts`、`src/test/figureBinsLane.test.ts`

**比較台のスペクトルの重ね図（第 1 節の帰結と仕様 4）。** 読む点は図のサービスが選びます（半径 20 px の規則は同じ、`python-backend/figures/pick.py`）。読み値はポインターが動くたびに 1 往復し、届くまでは前の読み値と印を出したままにします。図が描き直されるとき（指定範囲、大きさ、図の宣言、答えの版が変わったとき）は、新しい絵が届くまで読み値と印を消し、読む要求も送らず、その間のキーも点を動かしません。届いたら、キーで選んでいた点をその名前で読み直し、なければポインターの位置で読みます。読み値を待っている間に図が描き直されるか取り除かれたら、そのクリックは実行しません。Web 版では、長い計算（走査、手順の再計算、書き出し）の最中は読み値を「計算中」と出し、点を指すクリックも実行せず、終わったらポインターの位置で読み直します（`src/webview/answers/longComputations.ts`）。VS Code 版はこれまでどおりです。
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a hover reads a real bin at its exact value, the mark on it, and the arrow keys step one bin per key (R7)
- テスト: `src/test/compareOverlayFigure.test.ts` › a scan and a recipe analysed again are long computations, each until its answer or a newer one of its kind (spec 4)

- **キーボードのフォーカスの例外（← / →）。** ← / → が読み値を動かす決まりの例外は 1 つだけです。トラック表示のレーンにキーボードのフォーカスがあるとき（クリックしてカーソルを置いた、Tab で選んだ）は、マウスがそのレーンに乗っていても、← / → は再生の時刻カーソルを動かします。1 回で今の拡大の窓の 1 画素ぶん、Shift を押すと 0.1 秒です（`shortcuts.ts` の `keydownIntent` と `arrowCursorStep`）。理由：これは読み取りではなく再生の操作です。レーンにフォーカスを置くのは、聞く位置を決めるためです。その場で ← / → で聞く位置を細かく動かすのは聞き比べの基本の操作で、フォーカスしたレーンのキーが読み値に取られると、その操作がなくなります。読み値をキーで進めたいときは、グラフにマウスを乗せるか、カーソルスペクトルにフォーカスを置いて ← / → を押します。フォーカスのないレーン、ほかのレーン、レーンでないグラフでは、← / → はいつもどおり読み値を動かします。
- この例外を作るのは、図の部品の 1 つの口だけです（`figure.ts` の `pressFocuses`。トラックの行の図だけがこれを指定し、押すとその行のキャンバスにフォーカスが移り、フォーカスがある間は ← / → を読み値に回しません）。ほかのグラフに同じ例外を足すときは、この段落と下のテストを一緒に変えます。グラフごとにキーを横取りして作りません。
- テスト: `src/test/shortcuts.test.ts` › keydownIntent moves the time cursor with arrows only while a track canvas has focus (R7)
- テスト: `src/test/shortcuts.test.ts` › R7 states the keyboard-focus exception these tests hold, with its reason (transport, not reading) and where keys read instead
- テスト: `src/test/shortcuts.test.ts` › arrowCursorStep moves one pixel of the zoomed view, or 0.1 s with Shift (R7)
- テスト: `src/test/figureComponent.test.ts` › a Figure that takes the focus at a press leaves ← → to the screen while its canvas has the focus; without the focus they step its readout (R7)

読み値の数字は、どのグラフでも間引く前のデータから読みます。間引いたデータは線や絵を描くためだけに使います（R1、R2）。どの図（比較台のすべての図、入口の分布図、Tracks の行、カーソルスペクトル、ペアの図。一覧は `docs/figure-list.md`）も、図のサービス（`python-backend/figures/`）が全解像度の答えから読む点を選び（`figures/pick.py`）、Figure（`src/webview/figure/`）がそれを書きます。webview は点の一覧を持たず、点を選びません。マウスが読む点も ← / → が進む先も、描いた点ではなく全解像度の点です。間引いて線から消えた点も、マウスに一番近ければその点の値を読みます。熱図とスペクトログラムは、画面のために平均したマスではなく、本当のマス（1 フレーム・1 ビン）の値を読みます（`pick.py` の `pick_cell`）。Tracks の行の波形は、サンプルを 1 つずつ読みます（`pick_sample`）。読みはポインターが動くたびに 1 往復し、Figure はポインターの位置と画面の縮尺を送り、返ってきた 1 点だけを書きます。← / → は読んでいる点の名前から、押した回数ぶん先の値のある点を 1 回の往復で聞きます。値のない点（無音）がどれだけ続いても 1 回で越えます。縦軸を拡大して軸の外に出た点も、← / → は止まらずに 1 点ずつ進み、図の上下の端で読みます（マウスがどの点を読むかは、下の表の決まりです）。新しい絵が届くまでは読み値を出しません。届く前のクリック（トリガーのイベントの線を外す・戻す）は捨てず、届いてから決めます（その間に次の押下やダブルクリックがあれば、そちらが代わります。`src/webview/figure/pendingClick.ts`）。

読み値は、どのグラフでもグラフに重ねず、グラフの外の決まった行に出します。重ねると、読みたい線のまわりが隠れるからです。読み値は、グラフのすぐ上の行に出します。比較の図は操作ボタンの行、その下の差の欄は差の見出しの行、トリガーのイベントの図の下に並ぶレーンはそのすぐ上の読み値だけの行、カーソルスペクトルとペアの図はそれぞれの見出しの行、見出しの行がない Tracks の行はツールバーの行です。どの図も Figure（`src/webview/figure/`）が図のサービスの読み値を書きます。この行は空のときも場所を取っておくので、マウスを乗せてもグラフは動きません。差が最大の点は読み値の所には書かず、同じ行の名前の付いたボタン「最大の差（比較 1 − 基準）」に書きます（`src/webview/screens/deltaHeadline.ts`）。数字がマウスの読み値か、差の最大かを迷わないようにするためです。周波数の上の差なら、「差を表示」を押す前から、重ねるを開いたときに書きます。その言葉と点と帯は、画面に出さない Δ の段を図のサービスに頼んで受け取ったもので、画面では計算しません。時間信号の差は、差の段を出したときだけ書きます。名前が長いときは名前の側を省略し、時刻（周波数）と値は省略しません。行の幅が足りないときは、読み値はボタンの下の段に移ります（グラフの上のままです）。値が行や画面の端からはみ出すことはありません。この決まりは UI テスト全件で確かめます。どのテストでも、読み値がグラフに重なって表示されたり、値が行や画面の端で切れたりしたら、そのテストを失敗にします（`src/test/uiSmoke/canvasAudit.ts`）。

**Tracks と重ねるの上の行は、条件の行です。** Tracks のツールバーは、その並べ方で効く条件（時間の拡大、軸をそろえる、周波数軸、解析設定）を短い言葉で 1 行に並べ、行の終わりにカーソルの時刻とレーンの読み値を置きます（`src/webview/runtime/common/toolbarHtml.ts`。並べ直しはフォルダの画面の条件の行と同じ部品、`src/webview/runtime/common/conditionRow.ts`）。条件は、どの並べ方で効くかを自分で持ち（`data-for`）、効かない並べ方では出しません。行の幅が 900 px 以上なら 1 行です（1400 px の窓でフォルダのパネルを横に出していても、日本語でも、読み値ごと 1 行）。それより狭ければ 2 行まで、420 px より狭いパネルでは 3 行までです（`toolbarLines`）。入りきらない条件は、要らない順（軸をそろえる、解析設定、周波数軸、時間の拡大）に行の終わりの「…」へ移り、広げると戻ります。「…」の中でもそのまま使え（使ってもメニューは閉じません）、最初の状態から変えたスイッチ（オンにした囲んで拡大、オフにした軸をそろえる）がそこにある間は「…」が色で知らせます。カーソルの時刻と読み値は「…」へ移しません。読み値の場所は変えないからです。読み値は名前から先に切り、値は切りません。「…」には、ほかに「枠へ寄る」があります。行のメニューはこの 1 つだけです。重ねる（Compare）では、この行は比較の自分の操作の行（並べ方、差、見出し、読み値）の中に入り、2 つで 1 行になります（`conditionBar.ts` の `place`）。そこに出るのは周波数軸だけで、中身のない「…」は出しません。

**足すものは「＋ 追加」、出すものは「書き出し」の 1 か所です。** いちばん上の行にメニューを 2 つ置きます（`src/webview/runtime/common/selectionLayoutHtml.ts`）。「＋ 追加」には、録音のファイル、フォルダ、録音の数値の CSV、サンプルを入れます。「書き出し」には、ファイルに出すものを全部、出す中身の名前（並べている録音、この比較、録音の表）の下に入れます（`toolbarHtml.ts` の `exportGroupsHtml`）。今の並べ方で出せるものだけを見せ、出せるものがないときは「書き出し」ごと隠します。同じ書き出しを、表の「…」や図の行の「…」にもう一度は置きません。いちばん上の行がない画面（録音を直接開いた画面）だけは、図の行の「…」に入れます。

- テスト: `src/test/selectionLayoutHtml.test.ts` › what brings recordings in is in one menu, every export in another, each control once

- テスト: `src/test/toolbarHtml.test.ts` › every condition of the row says which arrangement it applies to: the Tracks have the time zoom, the linked axes, the frequency axis, the analysis settings and their readouts; Compare the frequency axis
- テスト: `src/test/toolbarHtml.test.ts` › the readouts never leave the row; the conditions go to the menu the least needed first
- テスト: `src/test/toolbarHtml.test.ts` › the row has one menu ("…"): the zoom to the frame, room for the conditions the row cannot hold and, on a page with no row above it, every export; heights are dragged, not typed
- テスト: `src/test/uiSmoke/toolbar.spec.ts` › the Tracks' row of conditions is one line with its readouts at 1400 px, also beside the docked folder panel, two at most at the 900 px window's width; narrower its conditions wait in the "…" menu and work from there (${language})
- テスト: `src/test/uiSmoke/toolbar.spec.ts` › in Compare the row lies in the comparison's own line of controls: only what applies there; back in Tracks it is the bar above the lanes

読み値と見出しの数字は、どのグラフでも同じ書き方です（`src/shared/utils/numberText.ts`）。周波数は 1 kHz 未満は Hz（整数でないときは小数 1 桁）、1 kHz 以上は kHz で 1 Hz まで（「1.016 kHz」「3.15 kHz」）書きます。ビンの間隔が 1 Hz より細かいときは、その間隔を見分けられる桁まで書く（0.73 Hz 間隔なら「1.0027 kHz」）ので、隣のビンが同じ数字になりません。レベルは 0.1 dB まで単位付き（単位はそのレベルの軸やカラーバーと同じ基準の「dBFS」「dB SPL re 20 µPa」で、素の「dB」は差だけ）、時刻は秒で、少なくとも 10 ms まで、点の間隔が細かいときはその間隔を見分けられる桁まで書きます（48 kHz で 256 ずつの熱図の列、5.3 ms 間隔なら「1.008 s」「1.013 s」）。ほかの値は大きさによらず有効数字 3 桁です（「12.3」「1230」、100 万以上と 0.001 未満は指数）。桁の決め方は 1 つで、隣の点（サンプル・ビン・フレーム・ラグ）や隣の目盛りと同じ数にならない桁まで書きます（`numberText.ts` の `spacingDecimals`）。波形の時刻はサンプルの間隔から、ケフレンシーとラグも点の間隔から、軸の目盛りは隣の目盛りとの間隔から（対数の周波数軸を狭く拡大したら窓の中の切りのよい値に目盛りを置き、「1.002k」のようにその位置の値を書く。1 kHz をまたぐ 10 倍未満の窓は全部 k で書き、「1000」と「1k」を混ぜない）、値の軸の目盛りは指数で書くときも隣の目盛りを見分けられる有効数字まで（0.0897 の付近を数百万分の 1 に拡大しても「8.96728e−2」「8.96730e−2」）、軸の範囲の入力欄は範囲の幅の 1/1000 まで、CSV とレポートの領域の始めと終わりは区間の表記と同じく 10 ms まで、短い区間では長さの 1/10 を見分けられる桁まで書きます。桁の上限（時刻・周波数の目盛りは 9 桁）より細かい窓では、同じ数の目盛りを 2 つ書かず 1 つにまとめます。軸の種類と拡大の段階を格子で総当たりして、隣の目盛りや隣の点が同じ数にならないことを単体テストで確かめます（`src/test/plotText.test.ts`）。ラグ・ケフレンシー・Bark・符号付きの差も同じファイルの書き方で、ラグとケフレンシーは軸の名前と同じ秒で書きます（「+0.00125 s」「0.0125 s」。軸が [s] なのに読み値を ms で書かない）。入口の分布図の読み値も表の列の書き方ではなくこの決まりで書きます（ピーク周波数は「3.15 kHz」）。分布図のビンの範囲と読み値は、ビンの幅を見分けられる桁まで書くので、隣のビンが同じ数字になりません。負の数はハイフンではなく本物のマイナス記号（−）で書きます。マイナス記号を手で付けるコード（ハイフンの置き換えや、`'−'` だけの文字列で符号を選ぶもの）は lint で止めます（`scripts/lint-webview-patterns.js`）。Markdown のレポートと、それが比較台と共有する書式（`src/shared/report/`、`src/shared/utils/format.ts`）も同じで、数を文字にするときは `numberText.ts`（`levelText`、`withMinus`）を通し（「−1.8 dBFS」）、通さずに `toFixed` などで書く行は同じ lint で止めます。

セル（熱図の列と行）と棒の区切りは、どのグラフでも 1 つの規則（`figures/thinning.py` の `cell_edges`）で決め、描く絵、マウスが読むセル、← / → の先が同じ区切りを使います。対数軸では隣り合う 2 点の幾何平均（√(f1·f2)：100 Hz と 125 Hz の境は 112.50 Hz ではなく 111.80 Hz）、線形軸では中点です。帯の間隔が一定でなくても、棒は自分のセルの幅に描きます（`thinning.py` の `drawn_bars`）。例外は 1 つで、列の縁を答えが自分で持つ熱図（推移の帯域の熱図、`ImageAnswer.x_edges`）です。録音 1 件が 1 列で、幅は録音のふだんの間隔（隣り合う録音の間隔の中央値）、その 1.5 倍までの 2 件は中点で接し、それより離れた 2 件の間は値のない列になります（`python-backend/services/summary_trend.py` の `recording_columns`）。中点で区切ると、空白の手前の録音が空白いっぱいに伸びて描かれるからです。この熱図も、描く絵、マウスが読むセル、色の範囲は同じ縁を使います。値が 1 つもないマスは無音の色ではなく、何も描きません（`thinning.py` の `_loudest`）。← / → は値のない列（録音のない所）を越えて次の録音へ進み（まとめて届いた 2 回分も、1 回ずつと同じ録音に着きます）、同じ時刻の録音は、読み直しても自分の列のままです（`pick.py` の `pick_cell`）。推移では、レベルの線の段と熱図の段が同じ日時の範囲を示し（`figures/service.py` の `_dates_together`）、熱図の段はチャンネルごとに自分の値の軸を持ちます（`axis: 'own'`）。単位や基準の違うチャンネル（片方だけ校正済みなど）もそれぞれ描き、色の範囲は同じ単位と基準の熱図の間だけでそろえます。
- テスト: `python-backend/test_summary_trend.py` › test_the_band_levels_are_kept_as_an_image_a_column_a_recording_and_nothing_is_painted_where_none_is
- テスト: `python-backend/test_figures_images.py` › test_columns_with_their_own_edges_are_pooled_by_place_and_a_blank_stretch_is_never_painted

単位は読み値と見出しから落としません（数を書くのは `src/shared/utils/numberText.ts`）。dB でない熱図（ラフネスの asper/Bark など）の値も、dB でない量の Δ（「+0.300 Pa」）も、その単位で書きます。

縦軸を拡大して線の一部が画面の外に出ているときに、マウスがどの点を読むかは、どの種類の線（波形、スペクトル、レベルの時間変化、Δ の線）でも次の 1 つの決まりです。決まりを置く場所は 1 か所で、図のサービスの `figures/pick.py` です。

| 読む点 | いつ読むか | どの点か | 値が軸の外の点 |
|---|---|---|---|
| 一番近い点 | 半径 20 px の中に点があるとき | 値が画面に見えている点（`shown` の範囲の中）のうち、画面の上の距離でマウスに一番近い点 | 候補にしません。描かれていない点を「近い」として選ばないためです |
| マウスの下の点 | 半径の中に点がないとき | ピックの窓とその外の 1 点ずつの中で、横軸の上でマウスの位置に一番近い、値のある点。値がいくつでも同じです。その中に値のある点がなければ、下の「値のない区間」の決まりです | その点を読みます。印は図の上下の端に置き、読み値には本当の値を書きます（← / → で進んだときと同じ） |

- 「一番近い点」を画面の中の点に限るのは、軸の外の点を候補にすると、画面の中の本当の最寄りの点を読み落とすからです（`pick.py` の `_near`）。
- 「マウスの下の点」を値で絞らないのは、絞ると、マウスの真下の点の代わりに横にずれた別の点を読むからです（`pick.py` の `_under`）。
- この決まりを変えるときは、まず下のピックの表の行を足すか変え、`figures/pick.py` を変えて、表のテストと下の線のテストを通してください。線の種類ごとの分岐は足しません。

マウスが読む点と ← / → が進む先の決まりの定義は、1 つの表 `python-backend/tests/fixtures/pick_cases.json` です。上の表と文はその説明で、食い違うときは表が正しく、説明を直します。表の 1 行は、線の点（x と値。値のない点は null・NaN・±∞）、値の線か無音の床のあるレベルか（`plain`）、表示（横軸の範囲と線形・対数、値の範囲、図の枠の画素）、マウスの位置（枠の左上からの画素）か読んでいる点の番号（`from`）、読み方（`nearest`：半径の中の一番近い点、`under`：マウスの下の点、`click`：そこでのクリックが効く点、つまり読み値が読む点、`step+` / `step-`：→ / ←）と、読む点の番号（なければ null。値のない区間の上で「ここに値はありません」と答えるときは `empty` も）です。図のサービスが、表の全行をテストで通します（`python-backend/test_figures_pick.py`）。点を選ぶのは図のサービスだけなので、webview の側に同じ表を通す実装はありません。表には、同じ距離の 2 点（データの順で先の点）、同じ x で値の違う点（← / → は `from` から隣の点へ）、拡大した値の軸の外の点、±0.001 と ±10⁶ の値の範囲、対数の横軸、値のない点と無音の床、窓より長い・短い値のない区間、線の両端を入れています。表の 1 行は 1 本の線なので、棒のビンの境や概観帯の行の境は表せません。それはブラウザの契約（`plotContract.spec.ts`）と各図のテスト（R13 の「クリックは、読み値が読んでいる点に効きます」）が確かめます。

- 決まりどおりにまだ動かない行は、`today` に今の答えと、それを変える作業を書きます。その行は今の答えを確かめ、決まりどおりに直るとテストが失敗して `today` を消すよう求めます。今はありません。
- 値が有限でない点（NaN、±∞）は値のない点です。マウスの下でも ← / → の先でも読みません（`pick.py` の `_readable`）。
- **値のない区間（ギャップ）の決まり。** 値のない点（有限でない値、レベルの線では無音の床も）が続く所は線のギャップです。(1) マウスは、これまでどおりピックの半径の中の一番近い点、なければピックの窓（とその外の 1 点ずつ）の中のマウスの下の値のある点を読みます。窓より短いギャップは、その上にマウスがあっても飛び越えて、窓の中の値のある点を読みます。(2) マウスの下がギャップの中で、窓の中に値のある点が 1 つもないときは「ここに値はありません」という答えです。点は読まず、点の印（太い線、値の線）も出さず、カーソルだけを出し、読み値の行には言葉で書きます（`strings.plotNoValue`「— ここに値はありません」）。読み値の行が空なのは、絵がまだ届いていないときだけです。空の行とこの答えを取り違えないためです。線の最初の点より左、最後の点より右はギャップではなく、線の外です（読み値は出しません）。図のサービスが見分けて `no-value` と答え（`pick.py`）、Figure が書きます。(3) ← / → は値のある点から値のある点へ進み、ギャップは長さによらず 1 回で越えます。値のない点には止まりません（`pick.py` の `_step`）。(4) 描いた線はギャップで切れます（R2）。表の行は、窓より長いギャップの上（`empty`）、窓より短いギャップの上、窓より長いギャップを越える → と ← です。
- マウスの下の点は、ピックの窓（左右 20 px）と、その外の 1 点ずつから探します（`pick.py` の `_under`）。線の最初の点より左、最後の点より右に半画素より外では、マウスの下の点はありません。
- UI テストの ← / → の確かめ（`src/test/uiSmoke/plotContract.spec.ts` の `expectFigureContract`）は、→ で読んだ点の番号が 1 つ進み、← で元の点に戻ることを、Figure が言う読み値（`__figureInspect`）で確かめます。次の点がどれかという決まり（値のない点と無音の床を飛ばす、同じ x の隣の点、熱図の次の列）は、図のサービスのテストが、答えの分かっているデータで確かめます（`python-backend/test_figures_pick.py`、事例は `python-backend/tests/fixtures/pick_cases.json`）。実装に期待を聞くと、実装のデータが間違っていても一致してしまうからです。分布図は、テストが数を知っている分布を開き、← / → で棒（数のあるビン）と録音（下の目盛り）を端から端まで 1 回に 1 つずつ進み、棒ごとに中心・範囲・数を、同じ値の録音は 1 回ずつデータの順（値、次にキー）で読むことを、拡大の前と後で確かめます。
- テスト: `python-backend/test_figures_pick.py` › test_every_pick_case_is_read_by_the_figure_service_as_the_table_says
- テスト: `python-backend/test_figures_pick.py` › test_a_read_returns_its_one_point_and_a_step_moves_a_signed_count_of_points_with_a_value_inside_the_range
- テスト: `python-backend/test_figures_distribution.py` › test_a_zoom_keeps_the_bins_and_reads_only_what_is_on_screen
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every plot the comparison shows answers the same gestures: readout above it, ← / → step it, Ctrl+wheel zoom, double-click reset, axis range, both axes named (R13)

読み値の時刻・周波数の桁は、元のデータの刻み（その点と、元のデータで隣の点との間隔）から決めます。刻みは、図のサービスが読んだ点に付けて送ります（`pick.py` の `data_step`）。Webview は、描いた点どうしの間隔から桁を作りません。描いた点の間隔は元の刻みよりずっと粗いので、隣のサンプルと同じ数字になるからです。答えに刻みがない点（1 点しかない線など）は、刻みなしとして書きます。

- テスト: `src/test/plotText.test.ts` › a frequency reads in Hz below 1 kHz and in kHz to the hertz from there, so neighbouring bins never read the same (R7)
- テスト: `src/test/plotText.test.ts` › a frequency read among points finer than 1 Hz apart gets the digits that tell neighbouring bins apart (R7)
- テスト: `src/test/plotText.test.ts` › a level reads to a tenth of a decibel in its unit, a time in seconds, other values to three figures (R7)
- テスト: `src/test/plotText.test.ts` › every value has three significant figures however large: no false tenth and no exponent below a million (R7)
- テスト: `src/test/plotText.test.ts` › a quefrency and a lag read in the unit their axis is named in: seconds, as the axis says [s] (A36, R4, R7)
- テスト: `src/test/tableValueText.test.ts` › a very small table value is written with its exponent, to the digits that tell values a bin apart
- テスト: `src/test/plotText.test.ts` › the lint stops a minus sign picked by hand, as a lone string or a replaced hyphen (R7)
- テスト: `src/test/plotText.test.ts` › the lint stops a number the report writes without plotText's minus: "-1.8 dBFS" (R7)
- テスト: `src/test/trackPointerEvents.test.ts` › ← / → step the readout of the plot under the pointer, or of a focused one; off every plot they go on (R7)

読み値の状態遷移は、どのグラフでも 1 つの部品（Figure、`src/webview/figure/figure.ts`）が決めます。Tracks の行（波形もスペクトログラムも）も同じ部品で読み、進み、待ちます。決まりは次のとおりです。(1) 図の指定、指定した範囲、大きさ、答えの版が変わるたびに新しい絵を頼み、届くまでは何も読まず、読んだ点の印も出しません。範囲や大きさだけが変わったときは、届くまで前の絵の点を新しい範囲に描いておきます。(2) 読み値は、今の絵への一番新しい読みの返事です。← / → のあとで届いた古いマウスの返事は使いません。(3) 選んだ点は 1 つのもの（段、線、録音のキー、答えの版、番号）で、別の絵・別の録音・古くなった答えの点は出さず、それに効くこともしません。(4) webview は点の一覧を持ちません。← / → は図のサービスへの読みで、返事を待つ間に押したキーは数として足し、届いたら 1 回で進みます。(5) 描き直しのあと、← / → で選んでいた点は名前で読み直し、なければマウスの下を読みます。その点が窓の外に出たら選んだ点を捨てます。描いた枠の外の点を読むことはありません。(6) ← / → がデータの端・拡大した窓の端で進めないときも、キーはそのグラフのもので、別の面へは流れません。(7) 値が「値」（波形、指標の時系列、その Δ）の線は −250 以下も値として 1 点ずつ進み、→ と ← は同じ点を通ります。無音の床があるのはレベルとゲインの線だけです（`figures/levels.py`）。(8) 同じ値の点（分布図で値が同じ録音など）も、← / → は 1 点ずつ、どの点も 1 回だけ、決まった順（値の順、同じ値の中では録音のキーの順）で通ります。(9) 選択は見た目だけを変えます。範囲を選んでも、← / → が通る点は変わりません。(10) 矩形ズーム・Alt+ドラッグ・Shift+ドラッグの間は読み値を消し、離したらその位置で読みます。離した知らせが届かないドラッグ（ページの外でボタンを離した、ウィンドウがフォーカスを失った・隠れた、ポインタが取り消された）は、その場で何もせずに終わらせます。終わらせないと「ドラッグ中」のままになって、どのグラフも読み値を出さず、キーも受け取らなくなるからです。押下の調停はページに 1 つです（`src/webview/figure/pressArbiter.ts`）。
- テスト: `python-backend/test_figures_distribution.py` › test_the_arrow_keys_pass_rows_of_one_value_one_by_one_and_a_row_is_named_by_its_key
- テスト: `src/test/figureBinsLane.test.ts` › a row read is no longer shown once the picture has another row there
- テスト: `src/test/uiSmoke/readoutTransitions.spec.ts` › the browser table holds a row for each chart the readout runs on, by its full name, and each real path R7 names
- テスト: `src/test/plotInteraction.test.ts` › a drag whose release never reaches the page ends there with nothing done: every plot reads and takes keys again, and no box is zoomed into (R7)
- テスト: `src/test/plotInteraction.test.ts` › a lost release tells the press's owner it ended: an Alt+drag is ended where it last was, and a plain press is told it is no click (R7)
- テスト: `src/test/trackPointerEvents.test.ts` › an arrow over a plot that cannot step (nothing read, an end, the edge of the window) is the plot's all the same: it never goes on to another surface's cursor (R7)
- テスト: `src/test/trackPointerEvents.test.ts` › the focus leaving a plot takes away only a readout the focus gave: the pointer on another plot of the surface keeps its readout (R7)
- テスト: `src/test/plotInteraction.test.ts` › a drag under way reads nothing, and let go (a box zoom, Alt+drag, Shift+drag) the readout is the pointer's where it was let go, never where it was pressed (R7)
- テスト: `src/test/figureBinsLane.test.ts` › a bar reads its group, its bin's ends and its count; a click on it tells the screen that bin's range
- テスト: `src/test/trackPointerEvents.test.ts` › a lane with the keyboard focus keeps ← / → for its time cursor, even with the pointer on it; the pointer on another lane steps that one's readout (R7)
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a hover reads a real bin at its exact value, the mark on it, and the arrow keys step one bin per key (R7)
- テスト: `src/test/uiSmoke/trackLaneHover.spec.ts` › the pointer on a track's waveform reads the point nearest it as every plot of lines does: name, time and amplitude in the toolbar, gone off the lane (R7)
- テスト: `src/test/uiSmoke/trackLaneHover.spec.ts` › every ui-smoke test fails on a hover readout shown over a plot, whichever plot and readout it is (R7)
- テスト: `src/test/uiSmoke/trackLaneHover.spec.ts` › the lane readout keeps its room in the toolbar, so a hover never wraps it and moves the lanes; short of room, the name is cut, never the values
- テスト: `src/test/uiSmoke/trackCompare.spec.ts` › the comparison's step bar grows the chain with ＋, offers only what takes the Frame there, and the plot answers the lanes' gestures
- テスト: `src/test/trackStagePainter.test.ts` › the headline names no difference (the row holds the pointer's readout): the steps bypassed and the region; nothing while computing
- テスト: `src/test/uiSmoke/trackCompare.spec.ts` › the readout row above the comparison keeps the values whole at any width, with the base group's button in it, and a hover never moves the plots
- テスト: `src/test/stageViewKinds.test.ts` › every Frame kind a step from ＋ can give that the app draws has its backend picture in the fixture the plot contract is run on (R7)
- テスト: `python-backend/test_stage_view_kinds.py` › test_the_frame_kinds_fixture_is_what_the_backend_says_now
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › a ${kind} reached from ＋ answers the same gestures as every plot, overlaid, as its Δ and in lanes (R7)

Webview は全データの集まり（線の全部の値、マスの全部の行）を持ちません。読み値・← / →・CSV の数は、図のサービスが処理部に取り置いた答えから作ります。描く点は型 `FigureDrawn` で、受け取れるのは `src/webview/figure/` だけです。数として計算することも文字にすることもできません（ESLint の `no-restricted-imports`、`docs/plot-layers.md` の Layer 4）。Webview がそのほかに受け取る数は、バックエンドが 1 つの数として答えたものだけです（領域のピーク：`src/webview/runtime/common/regionPeak.ts`、`AnalysisService.region_peak`）。

- 描く点（`x-drawn`）の配列を「たまたま全部だから」と全データにする口はありません。カーソルスペクトルと 2 本を比べる図は、値を webview に送りません。全ビン（帯）の線は処理部が鍵つきで取り置き（`tracks_answers.py`）、読み値と CSV は図のサービスがその線から作ります。比較台の棒（帯の表）は、ほかの絵と同じく段の鍵（`data`）で全データを取り寄せて読みます。鍵のない絵は全データがなく、読み値を出しません。
- この規則のテストが失敗したら、型か口を広げて通すのではなく、上の作る関数のどれかで全データを作ってください。何をすればよいかは `docs/plot-contracts-guide.md`（"Adding a number a user reads"）にあります。
- テスト: `src/test/guideExamples.test.ts` › every code block of the plot contracts guide compiles against the code as it is, and each line it says the compiler refuses is refused
- テスト: `python-backend/test_tracks_answers.py` › test_the_two_commands_answer_keys_and_no_value

- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a row boxed to a narrow band draws that band's own bins from the answers kept, with nothing more asked (R3)

## R8 ＋ で選べる操作は結果を描く

＋ に出る操作は、選ぶと必ず結果のグラフが出ます。その録音で動かない、または意味のある結果にならない操作は、灰色にして理由を書きます。置いたあとに動かなくなった手順や、実行して失敗した手順は、オレンジで印を付けて理由を書きます。実行して失敗したときは wandas の理由です（R5）。

- テスト: `src/test/uiSmoke/trackStage.spec.ts` › a step that cannot run on these recordings says why: ＋ greys a 48 kHz-only step out, and a step failing on a file is marked with wandas' reason on the plot
- テスト: `python-backend/test_operation_catalog.py` › test_the_probe_of_every_operation
- テスト: `python-backend/test_operation_catalog.py` › test_the_step_bars_metric_rates_are_the_ones_wandas_gives
- テスト: `src/test/recipeSteps.test.ts` › after a metric, a filter or an FFT is judged at the metric's series rate and length, not the recording's

**音を測る手順は、1 本に 1 つです。** ラウドネス、ラフネス、シャープネス、音量の時間変化のように音から計算する手順は、別の測った値の後ろには置けません。計算はできてしまいますが、sone や asper の値を音とみなした数になり、意味がないからです。＋ では灰色にし、ファイルから開いたレシピにあれば印を付けて描きません（`recipeSteps.ts` の `measuresSound`）。
- テスト: `src/test/recipeSteps.test.ts` › a metric after a metric is refused: it would take sones or aspers for a sound (R8)

## R9 自動の範囲は切りのよい値

カラースケールや dB 軸を自動で決めるときは、端を切りのよい値に広げます。dB でない量（ラフネス、ケプストラム、係数など）の色と値の範囲も、入口の分布図の値軸も同じです。手で入れた値はそのままです。

**比較台のスペクトルの重ね図。** 自動の端は図のサービスが決めます（`python-backend/figures/ranges.py`）。範囲の入力欄やズームで指定した端は、Webview がこれまでの規則（`fieldWindow`、`src/webview/figure/fieldWindow.ts`）で作り、図のサービスはそれを丸め直さずにそのまま使います。123.456789 Hz と打てば、確定範囲は 123.457 Hz です。
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a range typed in the axis's popover is the confirmed range today's rule makes, taken by the figure service as given (R9)

**範囲の入力欄を開いている間に、新しい絵が届いたとき。** まだ何も打っていなければ、欄の数を新しい絵の両端に書き直します。打ったあとなら、打った数を残します。どちらでも、入力の場所（フォーカス）は動かしません。動かすと、最小値のつもりで打った数が最大値の欄に入ります。利用者が自分で開いたときは、別の軸の欄が開いたままでも、いちばん上（左右の軸では左）の欄へ移します（`src/webview/shell/rangePopover.ts` の `refill`）。
- テスト: `src/test/figureComponent.test.ts` › a new picture while a range field is open leaves the focus where the user put it, its text selected for the next key (R9)
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a new picture drawn while a range field is open leaves the field the user is in: what is typed next goes to that field (R9)

**範囲の入力欄に、軸の外の範囲を打ったとき。** データのあるところで終わる軸（時間、熱図の周波数、レベルでない色）は、打った端を軸の端で止めます。打った範囲がまるごと軸の片側の外にあると、両端が同じ端に止まって長さのない軸になるので、適用せずに「この範囲は軸の外です」と欄に出します。広げられる軸（波形の振幅、線の図の値の軸、レベルの色）は、外の範囲も打ったとおりに描きます（`src/webview/shell/rangePopover.ts` の `openAxisPart`）。
- テスト: `src/test/rangeFieldOutside.test.ts` › a range typed wholly past one end of an axis that ends where its data does is refused with a message, not drawn as an axis of no length (R9)
- テスト: `src/test/rangeFieldOutside.test.ts` › an axis that may be widened takes a range typed wholly past its drawn ends as typed (R9)

自動の範囲の端は、描くために間引いた点や平均したマスではなく、全データ（間引く前のすべての点・すべてのマス）の最小と最大から決めます。ただし音のレベルの絵（スペクトログラム）の色の範囲は、次の「スペクトログラムの色」で決めます。ほかの dB の絵（推移の 1/3 オクターブ帯の絵、利得）の自動の色の範囲は、丸めたあとの幅が 100 dB を超えません。上は全データの最大を切りのよい刻みへ上に丸めた値、下は全データの最小を同じ刻みへ下に丸めた値ですが、丸めた上の端から 100 dB より下にはしません（`python-backend/figures/ranges.py` の `colour_range`）。−240〜−0.4 dB は −100〜0 dB で、−105〜0 dB ではありません。デジタル無音（−240 dB や −300 dB）があっても、下の端はそこまで下がりません。上を先に丸めてから 100 dB で止めるのは、丸める前に 100 dB で止めると、丸めで両端が広がって 100 dB を超える（−100.4〜−0.4 が −105〜0）からです。dB の線の軸も同じく、上を全データの最大、下を max(全データの最小, 上 − 100 dB) として、両端をそれぞれ外へ切りのよい刻みに丸めます（刻みの上にある端はそのまま）。刻みは 5・10・20・25 dB のうち 6 目盛り以下になる一番細かいもので、両端の余りは 1 刻みまでです。ただし幅は 100 dB を超えません。丸めた上の端から下へちょうど 100 dB で止めます（−149.5〜−9.5 dB は −100〜0 dB、−100〜0 dB はそのまま）。100 dB の中の全データの値が軸の外に出ることはなく、余白で図の半分を使うこともありません（−49.5〜−9.5 dB は −50〜0 dB）。

**スペクトログラムの色。** 時間に沿った音のレベルの絵（タイル、表の行の小さな絵、Tracks の行、比較台の熱図と重ねたスペクトログラム、録音中の帯）の自動の色の範囲は、いつも鳴っている背景が静かな端の近く、大きい音がもう一方の端の近くになるように決めます（`python-backend/figures/ranges.py` の `sound_colour`）。最小と最大から決めると、いちばん静かなマス（FFT の谷）と一瞬の大きな音が両端を決めて 100 dB に広がり、背景も異音も真ん中の同じ色になるためです。
- 録音ごとに 3 つの数を数えます（`python-backend/frames/level_spread.py`）。ふつうのレベル（中央値）、大きい所のレベル（98 % がそれ以下になるレベル）、いちばん高いレベルです。絵の 1 画素は受け持つマスの最大を描くので（R2）、全部のマスを、絵と同じくらいの数（縦 128・横 512 まで）の区画に分けて、区画の最大で数えます。元の値が 0 の所（デジタル無音。1 単位に対して −190 dB 以下）は数えません。
- 一緒に見る録音で範囲は 1 つです。上の端は、いちばん大きい録音の大きい所のレベル。下の端は、録音ごとのふつうのレベルの中央値の 3 dB 下。幅は 24 dB から 80 dB までです。足りないときは、いちばん高いレベルまで上へ広げ（細い純音が 1 本だけ、打音が 1 つだけの録音）、それでも足りなければ下へ広げます（一様な雑音だけの録音）。超えれば下の端を上げます。両端は偶数の dB へ外側に丸めます。1 本だけ大きい、または静かな録音があっても、ほかの録音の背景は静かな端の近くに残ります。
- 音のない録音（デジタル無音だけ）は範囲に加わらず、全面が静かな端の色です。そればかりのときは、ほかの dB の絵と同じ決め方です。
- 端の外のレベルは端の色で描きます。値は変わりません。読み値、軸、CSV、見出しは、色の範囲を使いません。全データの最小と最大（`extent`）は今までどおり取り置き、カーソルスペクトルの縦の軸などはそれだけを使います（R16）。
- 自動の範囲の外にもレベルがあるので、色の範囲の入力欄には、自動の両端より外の数も打てます。打った範囲は打ったままです。
- Tracks の行は、録音全体の STFT のレベルで決めるので、拡大やスクロールで色は変わりません。「軸をそろえる」のときは、連動するすべての録音で 1 つです。比較台の熱図は、見えているマスで決めます。
- **1 つの範囲を、いつ取り直すか。** タイルと表の行の小さな絵の範囲は、一覧の録音のうち絵が届いているもの（新しい 256 本まで）で決めます。絵は 1 枚ずつ届きますが、届くたびには取り直しません（`src/webview/runtime/common/sharedScale.ts`）。取り直すのは、画面の絵が全部そろったとき、数が前の 4 倍になったとき（1、4、16、…）、比べられないレベルの録音が初めて来たときだけです。その間に届いた絵は、前に決めた範囲で描きます（図の宣言の `scaleOwn: false`。自分のレベルで範囲を広げません）。録音が 300 本でも、1 枚の絵を描き直すのは、画面を 1 つ送るごとに 1 回までです。
- テスト: `python-backend/test_sound_colour.py` › test_a_steady_background_is_near_the_quiet_end_and_the_loud_part_near_the_other
- テスト: `python-backend/test_sound_colour.py` › test_the_hard_recordings_still_have_a_picture_to_read
- テスト: `python-backend/test_sound_colour.py` › test_one_range_for_the_recordings_together_whatever_their_order
- テスト: `python-backend/test_sound_colour.py` › test_a_lane_may_take_its_scale_from_the_named_answers_alone
- テスト: `python-backend/test_sound_colour.py` › test_a_calibrated_recording_is_coloured_as_it_is_uncalibrated
- テスト: `python-backend/test_sound_colour.py` › test_a_typed_range_is_the_range_and_changes_no_cell_axis_or_name
- テスト: `python-backend/test_sound_colour.py` › test_the_extent_other_axes_share_is_still_the_lowest_and_highest_level
- テスト: `src/test/tilePanel.test.ts` › the colour range of the pictures moves to a larger set a few times only, however many come one by one (R9)
- テスト: `src/test/uiSmoke/tiles.spec.ts` › while pictures come one by one, and as the tiles are scrolled, all tiles are on one colour range, drawn again a few times only

- 目盛りの数はどれも、その数を絵が描く位置に書きます。熱図の行の軸でも、どの拡大でも同じです（R14「目盛りは、その数を絵が描く位置に置きます」）。

- テスト: `python-backend/test_figures_heatmap.py` › test_the_brightest_drawn_cell_is_the_answers_highest_level_on_screen
- テスト: `python-backend/test_figures_images.py` › test_a_colour_range_is_decided_by_what_the_cells_measure

- テスト: `src/test/uiSmoke/colourRangeRounding.spec.ts` › the auto colour scale opens with round dB ends, and typed ends are kept as typed
- テスト: `python-backend/test_figures_distribution.py` › test_the_axis_the_rows_the_counts_and_the_placement_are_the_old_pictures

カラーバーの両端の数は、そのカラースケールそのものです。書いた数を読み戻した値（本物のマイナス「−」をハイフンに戻して読む）が、色を塗った端と同じ数です。画面でも、書き出す図でも同じです。

- カラーバーは両端の数をいつも書き、その間の切りのよい数は端の数から 1 文字の高さ以上離れたものだけを書きます。上の端の数はバーの上端から下へ、下の端の数はバーの下端から上へ書くので、低い段でもキャンバスで切れません（#601、`src/webview/figure/ticks.ts` の `colourBarTicks`）。
  - テスト: `src/test/figureTicks.test.ts` › a colour bar says both its ends, whatever its height, and no label of it touches another (#601)
- 自動の色の範囲は、図のサービスが 1 か所で決めます（`figures/ranges.py` の `image_colour`、音のレベルの絵は `sound_colour`、ほかの dB は `colour_range`）。音のレベルの絵は上の「スペクトログラムの色」です。ほかの dB の絵は、上の端を答えの一番高い値から切りのよい目盛りへ切り上げ、下の端は切り下げます（幅は丸めたあとで最大 100 dB）。符号つきの絵（ケプストラム）は 0 を中心にして、絶対値を同じく外へ広げます。ほかの値（ラフネス）は、値の幅の 5 % の余白を足して切りのよい端にします。
- マスの色、カラーバーの帯、両端の数、範囲の入力欄は、絵が確定したこの範囲だけから描いて書きます（`src/webview/figure/imageLane.ts`）。塗る範囲と書く数が食い違うことはありません。書く関数は書くだけで、数を丸め直しません。
- 手で入れた端（「…」の設定、範囲の入力欄）は、入れたとおりの数で塗ります（図のサービスは指定された端を丸め直しません）。書くときは、その数に読み戻せる一番短い書き方にします（「1000000.5」）。
- 範囲の入力欄はどれも、軸を描いた端をそのまま書きます。書く関数は 1 つ（`src/shared/utils/numberText.ts` の `exactFieldText`：読み戻すとその数になる一番短い書き方）です。入力欄は数を入れる所なので、長いことを理由に丸めません。波形の振幅、スペクトログラムの周波数（箱で拡大したときも）と色、行の時間、カーソルスペクトルの周波数・dB、ペアの図、比較台、入口の図と分布図の、横の軸も縦の軸も同じです（開くのは `shell/rangePopover.ts` の `openAxisPart`、入れた数を窓にするのは `figure/fieldWindow.ts`）。
- 書く数が長くなるのは、範囲そのものが計算のかけら（拡大の窓の割合×幅、振幅の割合×ピーク、自動の範囲）のときです。そのときは文字ではなく範囲を、作る場所で入力欄の桁にします（`src/webview/figure/fieldWindow.ts` の `fieldWindow`、`figureModel.ts` の `laneAmplitudeRange`）。自動の振幅の範囲は、入力欄が書く桁まで外へ広げます（ピーク 0.73 なら ±0.830。0.8295454… から描いて「0.8295」と書くことはしません）。拡大した窓の端は、入力欄が書く桁（窓の幅の 1/1000、最低 0.001）に丸めてから描きます。どの図も Figure（`src/webview/figure/`）が描き、範囲の欄には絵（図のサービスの返事）の端をそのまま書きます。そのため、拡大した窓に手で入れた数も、その桁までで描いて書きます。窓の幅の 1/1000 より細かい桁は丸めます。それでも、書いた数と描いた数は同じです。
- 入力欄をそのまま適用すると、範囲は変わりません。端ごとに、入れた数が欄に書いた数と同じなら（`value === shown`、文字でなく数で比べる）、その端の設定（自動、拡大の窓、ナイキストに合わせた上の端）をそのまま残します。
- 欄の上の Enter は「適用」と同じです。日本語の変換を確かめる Enter では適用しません（`src/webview/shell/rangePopover.ts`）。欄の地と字の色は VS Code の入力欄の色で、それがないブラウザ版ではページの色です。
- 範囲の入力欄に数を書くコードは、`exactFieldText` 以外で書かず、そこへ届く数を `figureModel` の外で丸めません（`toFixed`・`toPrecision`・`toExponential`・`Math.round` など）。`src/test/rangeFieldBoundary.test.ts` が型と記号で確かめます。描いた端は Figure の検査用の読み出し（`__figureInspect` の `range`）にあり、テストは欄の数をそれと比べます。
- 熱図の色の範囲は図のサービスが決め、Figure は絵の 1 つの範囲（`range.colour`）から熱図とカラーバーの両方を塗ります。カラーバーだけが別の範囲になる道はありません。入れた範囲がそのまま塗られることは下のテストが確かめます。
- テスト: `src/test/uiSmoke/colourRangeRounding.spec.ts` › a typed colour range is painted and offered again exactly as typed: −87.25 to −20.125 dB, neither end rounded off (R9)
- テスト: `src/test/rangeFieldBoundary.test.ts` › every range box writes the ends it is painted with by exactFieldText, and nothing on their way there rounds them outside figureModel (R9)
- テスト: `src/test/rangeFieldBoundary.test.ts` › the range field scan finds a rounded end: in the field, in a helper, through a local, a destructured const, a spread, another plotText writer, and in openAxisPart's shown ends (R9)
- テスト: `src/test/uiSmoke/tiles.spec.ts` › Enter in a field of the range box applies it, but not the Enter that confirms a Japanese conversion; its numbers are read on their ground in the browser version and in every VS Code theme
- テスト: `src/test/uiSmoke/waveformAmplitudeRange.spec.ts` › double-clicking the waveform amplitude axis sets the vertical range from a popover

## R10 レイアウトが変わったら描き直す

パネルの大きさが変わったら、グラフをその大きさで描き直します。引き伸ばしたまま残しません。グラフはほかのグラフやレーンに重なりません。トリガーの重ね描きはトラックの上に自分の高さを保ち、トラックはその下でスクロールします。

- テスト: `src/test/uiSmoke/visibility.spec.ts` › a row's Figure follows layout changes without a window resize event
- テスト: `src/test/uiSmoke/trackCompare.spec.ts` › a trigger added from ＋ fires at half the tracks' peak, draws each event of each recording over the time from its trigger, and is followed only by what takes events

**タイルは場所の幅いっぱいに並べる。** 小・中・大は、幅いっぱいの画面で 1 行におよそ何枚（7・4・2）並べるかです。1 行のタイルは、その行の幅を同じ大きさで分け合い、右に空きの帯を残しません（余りは 1 行で列の数の px より小さい。`src/webview/runtime/common/tileLayout.ts` の `tileLayout`）。幅の広い画面では枚数を増やし、1 枚が大きくなりすぎないようにします。狭い所では、どの大きさにも最小の幅（120・180・270 px）があり、入る枚数に減らします。絵の高さは幅の半分で、最小の高さより低くはなりません。
- ウィンドウの端をドラッグしている間、タイルはすぐ新しい幅に並び直り、絵はその大きさに引き伸ばして見せます。新しい大きさの絵は、幅が 150 ms 止まってから 1 度だけ頼みます。1 px ごとには頼みません。止まったあとに引き伸ばしたままの絵は残りません。
- **録音の一覧が先、分布はその次です。** 分布はボタンの列にある並べ方の 1 つで、窓いっぱいに見られます。一覧と一緒に見たいときは、条件の行の「分布も表示」で出します（フォルダごとに覚え、表でも図一覧でも同じ 1 つの設定です）。決めていないときは、幅 1200 px 以上の表の横だけに出します。それより狭い窓の表、図一覧、並べると重ねるの横の一覧では、一覧が場所を全部使います（`entryRuntime.ts` の `distributionWith`）。
- **並べると重ねるの横の一覧は、いつも録音の名前の表です。** 図一覧から移っても、左にはタイルを出しません。小さな絵が並ぶと、選ぶための名前が 4 本ほどしか見えないからです。図一覧へ戻ると、元のタイルに戻ります（`comparisonRuntime.ts` の `tilesLeft`）。
- 縦のスクロールバーの場所はいつも空けておきます。出たり消えたりで幅が変わると、タイルの高さも変わり、行き来が止まらなくなるためです。
- テスト: `src/test/uiSmoke/entryConditions.spec.ts` › the recordings come first: the distribution is beside a wide table alone until it is asked for, a narrow window shows 12 rows, and beside the tracks the list is the names also from the tiles (D02, D05)
- テスト: `src/test/tilePanel.test.ts` › the tiles of a line share its whole width: no empty strip at the right, at any width and size
- テスト: `src/test/uiSmoke/tiles.spec.ts` › the tiles fill the width of their area at any width; dragged, they are stretched and asked for again once it rests; the distribution stands beside them when asked for

**並べ方の間を移る動き。** 上のボタンの列で、選ばれているボタンの板を横に引くと、録音の絵が 1 枚ずつ、前の並べ方の場所から次の並べ方の場所へ、指について動きます。板の位置は 0（推移）から 5（重ねる）までの切れ目のない数で、どの位置でも、各録音は両隣の並べ方での場所を結んだ線の上にいます（`src/webview/runtime/arrange/arrangeLayout.ts`）。途中で止めれば途中のまま止まります。離すと、行けるいちばん近い並べ方へ落ち着きます。ボタンを押す、`[` と `]`、表の Enter、重ねるの Esc も、間の並べ方を通って同じように動きます。どの録音がどこへ行ったかを目で追えるようにするためです。

- **6 つの並べ方が全部入ります。** 推移では名前の日時の所の細い列、分布では値の軸の上のその値の所、表では行の小さな絵、図一覧ではタイル、並べるでは広い段、重ねるでは基準と比較の 2 枚が同じ所に重なります。並べると重ねるの横にフォルダの一覧（表）が出ているときは、それも並べ方の一部です。トラックでない録音は一覧の中の自分の行へ動き、トラックの録音は、段へ行く 1 枚と一覧へ行く 1 枚に分かれます。一覧の枠は静かな線で描きます。一覧を畳んでいるときは、トラックでない録音はその場で薄れます。日時や値のない録音のように、行き先に場所のない録音は、その場で薄れて消えます。どの録音も場所を持たない並べ方では、その並べ方が自分で言う理由の文を出します。
- **動く絵は写しで、図ではありません**（`src/webview/runtime/arrange/arrangeTravel.ts`）。図が描き終えた絵の写しに、表に書いてあるとおりの名前と値を添えたものです。録音ごとに見えた中でいちばん細かい絵を 1 枚、320 本まで取り置きます。チャンネルごとの行の録音は、そのチャンネルの絵だけを使い、ほかのチャンネルの絵では動きません。引き伸ばすのは動いている間だけです。動く絵から数値、軸、読み値は出しません。絵をまだ持たない録音は、名前だけの無地の札です（ふつうは R1 の「先に用意する小さな絵」があります）。並べるから重ねるへの最後は、2 枚が 1 枚の重ねた絵（R6 の「スペクトログラムを重ねる」）に溶けます。その絵の写しを使うだけで、動きのために計算はしません。まだ一度も描いていなければ、2 枚のまま着き、描けたときに替わります。
- **なぞるだけでは何も計算しません。** 通り過ぎる並べ方は開かず、バックエンドに何も頼みません。落ち着いた並べ方だけを開きます。フォルダの画面の条件の行だけは、板が半分を越えると近いほうの並べ方のものに替わります（`conditionRow.ts` の `preview`。行の高さは変えず、下は動きません）。並べると重ねるの条件の行はその画面の中にあり、開くまで無いので、着いてから替わります。
- **途中で白くなりません。** 写しは、着いた並べ方の図がそれぞれ描き終わるまでその場所に残り、描けたものから 0.15 秒で図に替わります。重ねるでは、線の図が描けて、重ねた絵がまだなら、2.5 秒だけ待って替わります。画面にない並べ方の場所は、画面の組み方の決まりから求めておき（`src/webview/runtime/arrange/arrangeGeometry.ts`）、開いたら本当の場所を読んで、着くまでの間に差をならします。
- **操作を待たせません。** 写しの層は入力を受けません。動いている途中の押下、キー、ホイールは、動きをその場で終わらせ、着いた並べ方に届きます。ボタンの列の操作だけは、いまの位置から行き先を変えます。
- 選んだ録音と役割のある録音は、いちばん上に、縁を付けて描きます。下のバーと上のボタンの列は動きません。再生中の音、スクロールの位置、絞り込みはそのままです。
- 下のバーの ▶ と空の役割、一覧のキー（0–3、Space、T、M）は、選んだ録音が一覧の行として見えているときだけ、その録音に効きます（`entryRuntime.ts` の `listedFocus`）。絞り込みで隠れている間は「先に録音を選んでください」と言い、絞り込みを解除するとまた選ばれています。推移の一覧で光る行も、ほかの並べ方で選んだ録音に合わせます（`trendPanel.ts` の `pickedElsewhere`）。
- OS が動きを減らす設定（`prefers-reduced-motion`）のときは動かしません。板は指につき、離した所の並べ方にすぐ替わります。
- 写しを描く層は、図ではないキャンバスとして `src/test/uiSmoke/plotRegistry.ts` に載せます（R13）。着いた並べ方の図は、いつもどおり自分の大きさで描き直します。

- テスト: `src/test/arrangeTravel.test.ts` › half-way between two arrangements a recording is half-way between its two places; in one it has no place in, it fades where it is
- テスト: `src/test/arrangeTravel.test.ts` › with the folder's list docked beside them, a recording that is no track goes to its place in the list, and a track's second sheet to the track's; without the list they have no place
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › beside the tracks what is no track goes to its place in the docked list, no part of the way is empty, and the two compared end as the picture of both; the row of conditions changes half-way
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › with the page at rest the recordings have their pictures before they are seen as tiles, and none is a blank sheet on its way
- テスト: `src/test/arrangeTravel.test.ts` › a stop pressed is travelled to at the motion's pace: longer the farther, the last sheet a little after the first, both exactly at their places at the ends
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › the recordings go with the switch's plate through all six arrangements, stand half-way while the hand stands, ask for nothing on the way, and settle on the stop it is let go at
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › from the press on a stop to its own figures there is no frame without the recordings, and they arrive on their places; a press on the way reaches the view
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › Enter into Compare and Esc back travel as a press on the switch does; the tiles keep their scroll and the chosen recording through a drag
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › sorted anew among the tiles, the recordings go to the rows the table has now, not to the ones it had when last seen
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › with another column of values the recordings go to their places on that column's own axis, also where the old axis holds the new values
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › a recording listed as its second channel never travels as its first one's picture
- テスト: `src/test/uiSmoke/arrangeTravel.spec.ts` › with reduced motion asked of the system nothing travels: the plate goes with the hand, and the stop it is let go at is there at once

並べ方の間をポインタで行き来する道は、上のボタンの列（`runtime/arrange/arrangeSwitch.ts`）だけです。ファイルのボタンと同じ行の右端に、推移、分布、表、図一覧、並べる、重ねるを 1 列に並べ、録音を見る 4 つと比べる 2 つの間に線を引きます。選ばれているものは、縁の付いた灰色の板に乗せます。どの並べ方でも同じ場所に出します。表を広げても、この行は隠しません（表は `--top-row-height` の下から始まります）。右端に置くのは、ファイルのボタンが増えたり消えたりしても動かないようにするためです。幅が 1200 px より狭いと絵を省き、840 px より狭いと一番上の独立した行にします。行けない並べ方は薄くし、押すと理由をボタンの下に出します。同じことをする切り替え（表とタイルの切り替え、推移のチップ、表を広げるボタン、「並べる」と「重ねる」の切り替え）は置きません。同じ行き先に 2 つの道があると、どちらが今の状態を言っているのかを見比べることになるためです。キーは前のままです（`[` と `]`、表の Enter、Esc）。ヘルプ、解析設定（⚙）、軸の範囲の窓が開いている間は、`[` と `]` は並べ方を変えません（窓が次の並べ方の上に残るためです）。トラックの横の表を広げるのは、上のボタンの「表」か「図一覧」、条件の行の空いたところのダブルクリック、表の端を幅の 60 % を越えてドラッグ、のどれかで、条件の行のヒントにそう書きます。戻すのは上のボタンの「並べる」か「重ねる」、Esc、同じダブルクリックです。UI のテストとブラウザのスクリプトは、上のボタンを押す 1 つの補助（`src/test/uiSmoke/viewSwitch.ts`）を通して並べ方を変えます。

- テスト: `src/test/viewSwitch.test.ts` › the UI tests' helper goes to every arrangement by its stop on the switch at the top, the only control by pointer
- テスト: `src/test/viewSwitch.test.ts` › no UI test or browser script presses a switch the switch replaced
- テスト: `src/test/viewSwitch.test.ts` › no control of the webview carries a switch the switch replaced
- テスト: `src/test/uiSmoke/arrangeSwitch.spec.ts` › the switch goes between the folder's arrangements and the tracks by a press or [ and ], follows Esc and a double click on the row of conditions, and the table keeps its slots and picked row
- テスト: `src/test/uiSmoke/arrangeSwitch.spec.ts` › with no folder listed the folder's stops are dimmed and say why when pressed; the plate can be dragged to a stop
- テスト: `src/test/uiSmoke/arrangeSwitch.spec.ts` › the switch stays at the top right, 32 px high, in the file buttons' row or over it, and cuts no stop's name from a wide window down to a narrow panel, in light and dark (${language})
- テスト: `src/test/uiSmoke/arrangeSwitch.spec.ts` › over the maximized table the row at the top stays: the switch is where it was, the file buttons work, and the table starts under the row; in a narrow window the row is the switch alone
- テスト: `src/test/uiSmoke/arrangeSwitch.spec.ts` › [ and ] leave the arrangement while the analysis settings are open over it

録音の情報（ヘッダから読む長さ・サンプルレート・校正）が届いても、入口の表の行は動きません（#781）。フォルダを読み込む間、ポインタの下の行が別の行に変わらないようにするためです。行の高さは中身によらず一つ（`ENTRY_ROW_HEIGHT`、行のボタンもこれより低い）で、見えている行だけを描く計算も同じ数を使います。列の幅は列の定義（`col`）が決め、値の文字では変わりません。見出しは広げた表で最初から `ENTRY_HEAD_LINES` 行の高さです。列の名前はこの行数に収まる幅にし、収まらない名前は切ってヒントで全体を見せます。トラックの横で表の上にたたんだ分布も、情報が届く前から同じ高さです（頭は 1 行で、件数、役割の凡例が並び、中身が空でも同じ高さです。ヘッダの読み取りの進みは、一覧の下の端に重ねて出すので、何も動かしません。空の行は取りません。群の帯はプールの群の数で決まる高さ）。表は行を書き直さず、まだ描いている行とそのセルをそのまま使って中身だけを替えます（`keptRows.writeKeptRows`）。値はそのセルの文字として届きます。残したボタンのヒントが変わったときは、ポインタがその上にあればフッタも新しいヒントにします（`HINT_CHANGED_EVENT`。書き直していたときは新しい要素への mouseover がこれをしていました）。▾ とその場所は ▾ の字と余白の幅だけを取ります。固定の幅にすると、字の広いフォントで「ch」が 2 行に折れます。

- テスト: `src/test/uiSmoke/entry.spec.ts` › a row's ✎ under a resting pointer: the footer says its new hint, the memo, once it is written; the button is the same one (#781)
- テスト: `src/test/keptRows.test.ts` › a file's information that arrives goes into the cells that were drawn while its header was not read: no row or cell is drawn anew (#781)
- テスト: `src/test/uiSmoke/distribution.spec.ts` › beside the tracks the distribution's head is one line right under the row of conditions, the same height with and without a role's legend, so the table under it stays

窓の幅が変わっても、「重ねる」の 2 つの図は最初の画面にそろって残ります（[design-spec.md](design-spec.md) の D02〜D04）。幅 1200 px 未満では録音の一覧を図の横に置かず、「録音 N 本」から図の上に開きます。開いても図は動きません。録音がまだ 1 本も図に出ていないときは一覧が自分で開き、サンプルのように開いた側が録音を図に出したら、自分で畳みます。手順の列はいつも 1 行で、入りきらない手順は「手順 N」の一覧から開きます。幅 840 px 未満では図の描き方の選択を「表示」に入れます。利用者が畳んだ一覧は、幅を広げても開きません。

- テスト: `src/test/layoutSettings.test.ts` › the list stands beside the figures from 1200 px; narrower it is out of sight until opened, and neither width changes what the user folded (D02)
- テスト: `src/test/uiSmoke/figureStack.spec.ts` › the two figures keep their room at every width: both in the first screen, the steps in one row, nothing past the page's side (D02–D04)
- テスト: `src/test/uiSmoke/figureStack.spec.ts` › the steps are one line of words until it is pressed: the bar then opens and stays, and folded the figures have its room (#1118)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › Tracks in a narrow window: a track's name and buttons stand over its figures, which take the width; the ruler's times stay over them (D02)
- テスト: `src/test/uiSmoke/arrangeSwitch.spec.ts` › narrower than 1200 px the list opens by itself where nothing is shown yet, and folds when the host shows tracks: they are not covered
- テスト: `src/test/uiSmoke/figureStack.spec.ts` › narrower than 1200 px the recordings' list opens over the figures, and its close, a press beside it and Esc give the keyboard back to its button (D02)
- テスト: `src/test/stepBar.test.ts` › a step's … holds what is done to it: skip and back, earlier and later (off at an end), a step after it, Remove (D04)

## R11 凡例が名指すチャンネルを描く

多チャンネルの録音は、凡例が名指すチャンネルとして、入力を含むすべての段で描きます。チャンネルを平均した線を、一つのチャンネルの名前で描きません。役割のない録音は、表でその録音の最初の行のチャンネルとして描きます。手順の図は録音ごとに一つなので、ほかのチャンネルのレーンは空のまま残さず、隠します。

- テスト: `python-backend/test_scan_service.py` › test_the_input_is_the_channel_the_chain_picks_not_the_channels_mean
- テスト: `src/test/uiSmoke/trackStage.spec.ts` › a two-channel recording is one lane in the steps view: its second channel is left out, not drawn empty

## R12 チップの設定は wandas の引数どおり

手順の「…」は、＋ に出るすべての操作について、wandas が describe() で示す引数を、その型（整数・小数・真偽・文字・選択肢）と None をとるかどうかのとおりに出します。置いたばかりの手順は wandas の既定値で動き、触らずに適用しても Recipe は変わりません。どの欄のどの値も Recipe に書かれ、同じ値として読み戻されます。None をとる引数は None にできます（アプリが値を持つ理由のあるものはテストに理由と一緒に書きます）。Enter で適用するのは入力欄の上だけで、ボタンや「その他」の上ではそのボタンの動きです。選択肢のどれを選んでも結果が描かれ、dB の時系列はレベルとして描かれます。

**設定の名前は言葉で、wandas の引数名はその横に。** ⚙ の欄は「FFT 点数 [サンプル]」のように、意味と単位を言葉で書きます。wandas の引数名（`n_fft`）は小さく添えます。書き出したレシピやコードに出るのは引数名だからです。言葉は `strings.ts` の `stepParamNames` の 1 か所にあります。

- テスト: `src/test/stepForm.test.ts` › every setting of a step is named in plain words, in both languages, beside wandas' own name
- テスト: `src/test/stepParamsContract.test.ts` › the contract reaches every kind of field wandas describes
- テスト: `src/test/stepParamsContract.test.ts` › an untouched form changes nothing: Apply writes the Recipe as it was
- テスト: `src/test/stepParamsContract.test.ts` › every value a field can hold reaches the Recipe and comes back as that value
- テスト: `src/test/stepParamsContract.test.ts` › a parameter that takes None can be set to None from its field
- テスト: `src/test/stepParamsContract.test.ts` › Enter applies a form only from one of its fields; on a button or a disclosure it does what that control does
- テスト: `python-backend/test_operation_catalog.py` › test_every_choice_a_field_offers_runs_and_a_level_it_gives_is_drawn_as_a_level
- テスト: `python-backend/test_operation_catalog.py` › test_every_operation_runs_with_the_values_its_form_shows_written_into_the_recipe

## R13 グラフは 1 つの部品で描く

どのグラフも、共通の部品（Figure、`src/webview/figure/figure.ts`）で描きます。軸、層、マウス、拡大、読み値の行、空のときの表示は部品が持ち、各グラフはデータと層の種類と軸の名前を渡すだけです。Figure のキャンバスには印（`data-figure`）が付きます。UI テスト全件で、画面に出ているキャンバスが Figure のものでも、画面が自分で描く軸のキャンバス（Tracks の時間の目盛り、`data-plot-axis-canvas`）でも、図の上に重ねる印の層（`src/test/uiSmoke/plotRegistry.ts` の一覧）でもなければ、そのテストを失敗にします（`src/test/uiSmoke/canvasAudit.ts`）。SVG で描いた図も失敗にします。Figure の図には、どれにも同じ操作を加えて確かめます（`plotContract.spec.ts` の `expectFigureContract`）。マウスを乗せると読み値がすぐ上の行に出てグラフは動かない、← / → で読み値が 1 点ずつ動く（読んだ点の番号がちょうど 1 つ進み、戻る）、Ctrl+ホイールで拡大してダブルクリックで戻る、マウスを乗せて + / − でそのグラフの横軸が真ん中を中心に拡大・縮小し R で全体に戻る、値の軸の上の Ctrl+ホイールで横軸が真ん中を中心に拡大する（軸の上にはグラフの点がないので、どのグラフも、トラックのレーンと色の帯も同じ）、ドラッグの矩形ズーム（下の軸の種類のとおり。Tracks の行とスペクトログラムでは Alt+ドラッグ）、縦軸と横軸のダブルクリックでその軸の範囲の入力が開く、両軸に名前がある、の 8 つです。グラフの上にないときの + / − / R は、その画面の共有の窓（レーンの時間、比較の窓）に効きます。0〜3 のキーはいつも役割で、マウスがどこにあっても拡大には使いません。1 つのキーの意味を、マウスの場所で変えないためです。拡大と戻すは、Figure が言う画面の範囲（`__figureInspect` の `part`）で確かめます。軸のキャンバスに、その描き手のほかが描いたもの（別のキャンバスから `drawImage` で写したものも）は失敗にします。矩形ズームは、囲んだ範囲に横軸と縦軸を合わせます。どのグラフでも普通のドラッグです。ただし Tracks の行（波形とスペクトログラム）と、ほかの画面のスペクトログラムでは、普通のドラッグが聞く範囲の枠を置き（R1、R17）、矩形ズームは Alt+ドラッグです（下の「スペクトログラムのマウス」）。普通のドラッグと Alt+ドラッグの意味が入れ替わるだけで、どちらも共通の部品が受けます（`figure.ts` の `FigureOptions.picksRange`）。Alt を使えない人のために、操作バーの「囲んで拡大」を押すと、次の普通のドラッグ 1 回が矩形ズームになります（その間は Alt+ドラッグが枠）。拡大するか、Esc か、もう一度押すと終わります（ドラッグの途中の Esc は、そのドラッグも取りやめて何も拡大しません。図の部品は押している途中の Esc で、どのドラッグも放します。1 回の Esc で閉じるのは 1 つなので、その Esc は図のものになり、画面の Esc（最大化を戻す、選んだ範囲を外す）には渡しません。「囲んで拡大」で始めたドラッグだけは画面にも渡し、モードも終えます）（`pressedSettings.ts` の `createZoomDrag`、図は `picksRange` を押すたびに聞き、拡大したら `dragZoomed` で知らせます）。押している間はポインタが拡大の形になり、操作バーの下とフッターにやり方を出します。Tracks の行の拡大は、ほかに Ctrl+ホイール、+ / −、操作バーの － ＋ があります。入口の分布図の縦軸は群ごとの件数の軸で、どの範囲の値を見ていても 0 からその群の一番多いビンの上まで、いつもすべての件数を表示する軸と決めています。件数が軸の外に出ないためです。分布図の矩形ズームは値の軸（横軸）に効き、件数の軸はいつも全体のままです。これは拡大を省いたのではなく軸の性質で、共通の部品が軸の種類として持ちます（`plotInteraction.ts` の `VerticalAxis`、分布図は `'all-counts'`、ほかのグラフは `'zoom'`）。レーンのループ（枠）は普通のドラッグ、時間ずらしは Shift+ドラッグです（Shift は Alt なしのとき、枠より先に効きます）。入口の分布図は群ごとの行を部品で描き、値の軸を下の帯に共有します。値の範囲選びは Alt+ドラッグで（分布図は Tracks の行ではないので、入れ替えません）、矩形ズームと同じ共通の部品（`plotInteraction.ts`）が修飾キーで振り分けます。グラフのマウスとキーの扱いは、共通の部品のほかには書きません。トラック表示（時間軸）のレーンも、ドラッグ（枠、Alt+ドラッグの矩形ズーム、Shift+ドラッグの時間ずらし）、ホイール、軸のダブルクリックを共通の部品で受け、全レーンで 1 つの時間の窓を共有します。グラフが新しい操作を要るときは、部品にどのグラフでも使えるオプションとして足します。グラフのクリック（入口の概観の行選び、分布図のビン選び、トリガーのイベント線の除外）も、動かずに離した押下として部品の `tap` で受けます。部品の外でマウス、ポインタ、ホイール、クリック、ダブルクリック、キーを受けるモジュールは、グラフでないもの（境目のドラッグ、ポップオーバー、ボタンなど）に限り、受けるイベントごとに理由と一緒に `src/test/plotGestures.test.ts` の一覧に置きます。部品の下の低レベルのリスナー（`trackPointerEvents.ts`）を付けるのは `plotInteraction.ts` だけです。ペアの図のように 1 本の周波数軸に縦に積んだ段は、段の上の 1 行を読み値の行として共有します。トラック表示の行も 1 本の時間軸に積んだ図で、上のツールバーの行を共有します。Tracks の行の上の時間の目盛り（`#ruler-canvas`）は、行の Figure と同じ目盛りの決まりで別のキャンバスに描き（`src/webview/runtime/tracks/timeRuler.ts` の `paintTimeRuler`）、ダブルクリックで時間の範囲の入力が開きます。

押下の調停はページに 1 つ（`src/webview/figure/pressArbiter.ts`）で、2 度押しは 1 度目のクリックを取り消し、ズームを戻すだけです。どの図がどの宣言で描かれるかは `docs/figure-list.md` にあります。
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a double click on the overlay resets its zoom only: its first press acts on nothing, and the zoom is undone (R13)
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every plot the comparison shows answers the same gestures: readout above it, ← / → step it, Ctrl+wheel zoom, double-click reset, axis range, both axes named (R13)

- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every ui-smoke test fails on a picture copied onto an axis canvas by anything but its painter (R13)
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every ui-smoke test fails on a canvas on screen that is not a Figure's, an axis canvas or a listed layer (R13)
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every plot the comparison shows answers the same gestures: readout above it, ← / → step it, Ctrl+wheel zoom, double-click reset, axis range, both axes named (R13)
- **スペクトログラムのマウスは、どの画面でも同じです。** 録音の時間を横軸にしたスペクトログラム（並べるの行、重ねるの絵、図一覧のタイルと大きく見る絵）では、同じ動かし方が同じことをします。画面を移るたびに覚え直さずに済み、枠（区間と聞く帯）がアプリに 1 つなので、どの画面で置いても同じ枠になるからです。横軸が録音の時間でない絵（推移の熱図、イベントを頭でそろえた絵）と線の図は、上の決まりのまま（ドラッグが矩形ズーム）です。

  | 操作 | 並べる・重ねる | 図一覧 |
  | --- | --- | --- |
  | ドラッグ | 枠を置く（横の幅が区間、縦の幅が ▶ で聞く帯） | 同じ。どのタイルにも同じ枠が出る |
  | 枠の中や辺をつかむ | 枠を動かす、大きさを変える | 同じ |
  | クリック | 押した時刻から鳴らす。枠の中なら枠を残して、押した時刻から枠の終わりまで鳴らし、枠をくり返す（R1） | 録音を選んで、始めから鳴らす。枠があれば枠だけ。枠の中なら押した時刻から枠の終わりまで |
  | Alt+ドラッグ | 囲んだ範囲を拡大する | 同じ。すべてのタイルを拡大する |
  | ダブルクリック | 拡大を戻す | 大きく見る |

  図一覧の 2 つの違いは、録音を選ぶ画面だからです。小さい絵の中の時刻は狙えないので、クリックは録音を始めから鳴らします（枠の中だけは別で、押した時刻から鳴らします。絵がまだないタイルは、枠の始めから鳴らします）。タイルの拡大はすべてのタイルで 1 つなので、1 枚のダブルクリックで戻さず、大きく見るほうに使います。
  - 重ねるで枠を置くと、区間が変わるので比較を計算し直します。離したときに 1 回だけです。手順バーの ↶ で戻ります。
  - 図一覧の枠の数字と解除も、下のバーの「区間」と「帯」です（R1）。枠の時間に録音がないタイルは鳴らさず、そう言います。枠があるときは、表示中の時間（範囲の入力）より枠が優先です。
  - Tracks でずらした録音のタイルには、ずらした分だけ動かして枠を描きます。区間はトラックの共通の時間で 1 つだからです。
  - 置く所は `src/webview/screens/pictureFrame.ts`（Figure の合図を、画面の区間と帯に渡す）、重ねるは `pictureTouch.ts` の `gestures`、図一覧は `tilePanel.ts` の `mouse`、`begin` と `tileHeard.ts` の `shownSpan` です。
- テスト: `src/test/stageStack.test.ts` › the mouse on the two laid over one another is a track's: a drag places the frame, a drag on it moves it, a click is heard from there, an Alt+drag zooms (R13)
- テスト: `src/test/uiSmoke/tiles.spec.ts` › a drag on a tile places the frame, drawn on every tile, and every tile then plays it alone, through its band; the frame is grabbed; an Alt+drag zooms every tile; × in the bottom bar takes the frame away (R13)
- テスト: `src/test/bandAudioSession.test.ts` › a tile of the open folder is answered too: it is listened to without being a track
- **色の帯（熱図とスペクトログラムのカラーバー）は値の軸です。** 色の帯は Figure が描きます（`src/webview/figure/imageLane.ts` の `paintColourBar`、帯の場所は `colourBarBox`）。帯の上では、ほかの値の軸と同じく、Ctrl+ホイールは横軸を真ん中を中心に拡大し（マウスの位置ではなく）、押してドラッグしても矩形ズームは始まらず、読み値はマスを読みません。+ / − / R はそのグラフの横軸に効きます。ダブルクリックは、色の範囲を入力できる図（Tracks の行のスペクトログラム）では、その範囲の入力を、帯が書いている端の数のとおりに開きます。色がデータに従う図（比較の熱図）では拡大を戻し、範囲の入力は開きません。比較の熱図に色の範囲の入力は足しません。
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every plot the comparison shows answers the same gestures: readout above it, ← / → step it, Ctrl+wheel zoom, double-click reset, axis range, both axes named (R13)
- **クリックはすぐに動きます。ダブルクリックは拡大を戻すだけです。** 動かずに離した押下はクリックで、離したときにすぐ動きます（その押下のときの絵で決めます）。ダブルクリックかどうかはブラウザが OS の設定の間隔で決め（2 回目の押下の `detail` が 2、そのあと `dblclick`）、部品は自分で時間を測りません（待つタイマーはありません）。ダブルクリックの 2 回目の押下はクリックではなく、1 回目のクリックがしたことを取り消します（あいだにほかの押下がなかったとき）。そのうえでダブルクリックが拡大を戻します（軸の上では範囲の入力を開きます）。1 回目のクリックで画面が動いて（ビンを選ぶと表が絞られる）2 回目の押下がグラフの外に落ちても、それはそのグラフのダブルクリックです（`trackPointerEvents.ts` が文書で 2 回目の押下を聞き、`plotInteraction.ts` の `secondPress` が取り消して、そのグラフの拡大を戻します）。だから、ダブルクリックは、どれほどゆっくりでも OS の間隔の中なら、選んだもの（概観の行、分布図のビンと点の行、レーンの時刻カーソルとループ、外したイベントの線）を押す前のままにし、拡大を戻すだけです。OS の間隔より遅い 2 回目の押下は、2 回目のクリックです。クリックをする側（`plotInteraction.ts` の `tap`）は、したことを取り消す関数を返します（表の選択と並びとスクロール：`entryRuntime.ts` の `tableNow`、時刻カーソルとループ、クリックが鳴らしはじめた音：`src/webview/screens/trackRowsScreen.ts` の `deps.seek`・`deps.loop` が返す取り消し（音は `pictureTouch.ts` の `touched`）、イベントの線：`stepBar.ts` の `edit` が返す取り消し。↶ の履歴にも残しません）。データを待っているクリックは、2 回目の押下が来ればまだ何もしていないので、何もせずに終わります。新しいクリックの操作を足すときも、取り消しを一緒に返します。ブラウザでは、`src/test/uiSmoke/readoutTransitions.spec.ts` の表の行（レーン、分布図の点、トリガーのイベントの線のダブルクリック）が、本物のダブルクリックで選択が残らないことを確かめます。理由：前は、クリックがダブルクリックを待って決まった 300 ms あとに動きました。それより遅いダブルクリック（OS にとってはダブルクリック）では先にクリックが動き、ダブルクリックでは残らない選択が残りました。どのクリックも遅れて感じました。
- **クリックは、読み値が読んでいる点に効きます。** クリックで何かを選ぶ・外す・戻す・移るグラフは、どれも、押したときにその場所で読み値が読んでいる点（同じ読み方、同じ点、同じもの：録音のキー、行、イベント、サンプルの時刻）に効きます。クリックが自分で当たり判定をすることはありません（自分の半径も、自分の許しもありません）。読み値が何も読まない所（「値なし」、点がない）では、クリックは何もしません。ただし、Tracks の行のクリックは、点への操作ではなく時刻へのシークです。読み値が点を読んでいるときはその点の時刻へ、何も読まないときはマウスの時刻へシークします。「触れると鳴る」がオンなら、その時刻から鳴らします（R1。枠の中のクリックは枠を鳴らし、時刻は動かしません）。読みがまだ届いていないときは、ほかのグラフと同じく届いてから決めます（`src/webview/figure/pendingClick.ts` の `waitingClick`）。押してから離すまでのあいだ（ドラッグの閾値の中で動いても）、読み値は押した所のままです。だから、クリックが効くのは押したときの読み値です。
- テスト: `src/test/plotInteraction.test.ts` › a press is read where it is pressed and holds that read until it is let go: a move within the drag threshold reads nothing new, so a click acts on what the readout read at the press (R7, R13)
- テスト: `src/test/figureBinsLane.test.ts` › where no point is read, a click tells the screen the bin the service said is under the pointer; with none said, nothing
- **ドラッグの間、窓はドラッグのものです。** 矩形ズーム、Alt+ドラッグ、Shift+ドラッグの間は（どの面のドラッグでも）、ホイール（Ctrl+ホイール、Shift+ホイール、横のスワイプ）も + / − / R も ← / → も、どのグラフの窓も読み値も変えません。描いている矩形を、描きはじめた窓の上に置くためです。離せば、どれもまた効きます。決まりを置く場所は 1 か所です（`plotInteraction.ts` の `dragUnderWay`。ホイールはすべて `wheelAt` を通ります）。新しいホイールやキーの操作を足すときも、ここを通します。
- テスト: `src/test/plotInteraction.test.ts` › a double click resets the zoom only, however slow: the selection is as before it; a second click beyond the browser's double-click interval is a second click (R13)
- テスト: `src/test/plotInteraction.test.ts` › one arbitration of a click for every plot: a click acts at once, the second press of a double click takes it back, and the next press anywhere (a drag, another plot's click) takes the place of a click still waiting for its data (R13)
- テスト: `src/test/plotGestures.test.ts` › every plot that acts on a press that stayed put (plotInteraction's tap) acts at once, and a double click's second press takes it back, with no timer of its own or of the shared gestures: one arbitration for all (R13)
- テスト: `src/test/stepHistory.test.ts` › an edit retracted is as if never made: ↶ does not go back to it and ↷ keeps what it had before it (R13: a double click takes back its first press)
- レーンのオフセットの表示（`offsetInlineEditor.ts`）も同じ決まりです。クリックすると入力欄がすぐに開きます。ダブルクリックの 2 回目の押下は、その開いたことを取り消し（入力欄は閉じ、何も確定しません）、オフセットを 0 に戻します。ダブルクリックかどうかはブラウザが決めるので、ゆっくりしたダブルクリックでも 0 に戻ります。待つタイマーはありません。
- テスト: `src/test/offsetInlineEditor.test.ts` › a click on the offset opens its editor at once, with no wait, and reports the edit (R13)
- テスト: `src/test/offsetInlineEditor.test.ts` › a double click on the offset resets it to 0 and leaves no editor, however slow: the browser decides it is one (R13)
- テスト: `src/test/offsetInlineEditor.test.ts` › a double click on the offset resets it whether its second press lands on the editor or beside it (R13)
- テスト: `src/test/offsetInlineEditor.test.ts` › the offset editor waits on no timer of its own: a click opens it, the browser tells a double click (R13)
- テスト: `src/test/plotInteraction.test.ts` › a drag under way owns the view: a wheel during it (Ctrl+wheel, Shift+wheel, a sideways swipe, on its plot or another surface's) changes no window; let go, the wheel works again (R13)
- テスト: `src/test/plotInteraction.test.ts` › during a drag on one surface the keys over another plot step and zoom nothing; let go there, it reads where it was let go without a move (R7)
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › a trigger's events plot and the lanes under it answer the same gestures as every plot (R13)
- テスト: `src/test/uiSmoke/figureDistributionKind.spec.ts` › a table column's distribution is the Figure's, in the distribution's box: its groups, counts, reads and picks are the figure service's
- **波形をほぼ真横に囲んだ拡大は、時間だけを拡大します。** 時間信号のレーンで、矩形ズーム（「囲んで拡大」、Alt+ドラッグ）の箱の、レーンの枠の中にある高さが 8 px 以下なら、振幅の範囲は変えません（端の近くから枠の外へ引いたときも、枠の中の高さで決めます）。手で真横に引いても数 px は揺れるので、その高さは振幅のつもりではないからです。スペクトログラムのドラッグが帯を選ぶときの境目と同じ数です（`src/webview/figure/figure.ts` の `RANGE_UP_MIN_PX`）。引いている間の箱も、そのときはレーンの高さいっぱいに描くので、離す前に分かります。8 px より高い箱は、振幅も拡大します。
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a box zoom drawn nearly level on a waveform zooms the time alone, its amplitudes as they were; a higher box zooms both (R13)
- テスト: `src/test/figureBandLane.test.ts` › a level zoom box begun by a waveform's edge zooms the time alone however far past the edge it goes (R13)
- テスト: `src/test/uiSmoke/allButtons.spec.ts` › an Alt+drag on a row's spectrogram zooms into its time and frequencies; a double-click shows the whole again (R13)
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › the track view's waveform and spectrogram lanes answer the same gestures as every plot: readout in the toolbar above them (R13)
- テスト: `src/test/plotGestures.test.ts` › no webview module listens for pointer or key events of a plot outside the shared plot gestures, except those listed with why (R7, R13)
- テスト: `src/test/plotGestures.test.ts` › every plot's gestures are built on plotInteraction.ts: the shared listeners are called from nowhere else, the plots' ← / → context added nowhere else (R7, R13)
- テスト: `src/test/plotInteraction.test.ts` › on a plot whose vertical axis shows all counts, a box zooms its value axis and every count stays on screen (R13)
- テスト: `src/test/uiSmoke/figureDistributionKind.spec.ts` › a table column's distribution is the Figure's, in the distribution's box: its groups, counts, reads and picks are the figure service's
- テスト: `src/test/plotInteraction.test.ts` › + / − zoom the horizontal axis of the plot under the pointer around its middle and R shows it whole; the window it set is named on the plot (R13)
- テスト: `src/test/plotInteraction.test.ts` › Ctrl+wheel over an axis zooms the horizontal axis around its middle; over the plot, around the pointer (R13)
- **UI テストが画面を読むのは、ページが答え終わってから（`settled()`）です。** 固定の時間は待ちません。`settled()`（`src/test/uiSmoke/canvasAudit.ts`）は 1 つの仕組み（`installSettleTracker`）で、ページがまだ答えていないものを全部数えます。頼んだアニメーションのフレーム、1 秒以下のタイマー、fetch とファイルの読み出し、ホストに頼んで答えの来ていない要求、そしてページが自分に送ってまだ届いていないメッセージ（`window.postMessage`）です。これが 2 フレーム続けて 0 のときに、待ち終わります。メッセージを数えるのは、ui-smoke の代わりのホストが答えをタイマーから `postMessage` で送るからです（`buildHtml.ts`：領域のピーク、スペクトルの切り口、図の要求）。`postMessage` は送ったタスクのあとの別のタスクで届き、そのあいだにフレームが進みます。タイマーは動いた時点で数えなくなるので、メッセージを数えないと、答えがまだ届いていないのにページが静かに見え、テストは答えの前の画面（全データ待ちの空の読み値、R7）を読んで、正しい動きを失敗にしていました。負荷の高いマシンほど起き、線の多いグラフ（トリガーのイベントを重ねた図：線ごとに読み出しを頼む）ほど起きました。ページが待つものを新しく足すとき（Worker、MessageChannel など）は、テストごとに待つのではなく、この仕組みに数えさせます。
- テスト: `src/test/uiSmoke/hostAnswer.spec.ts` › settled() waits for a message the page posts to itself until the page has read it: a stand-in host's answer from a timer
- テスト: `src/test/uiSmoke/hostAnswer.spec.ts` › settled() counts a host request as answered only once the page has read the answer, not when it is sent
- テスト: `src/test/uiSmokeWaits.test.ts` › ui-smoke tests wait for the page, not for a fixed time, but where the time is what they test

## R14 線は自分の軸の変換で描き、読み、印を付ける

どの段も、値の軸は 1 本です（R4。単位や基準が違う録音は段を分けます）。線を描くこと、読んだ点の印を付けること、値の軸の箱の拡大、目盛りを置くことは、どれもその段の軸の 1 つの変換で行います。

- 軸の値と画素の変換を作るのは 1 か所（`src/webview/figure/axisScale.ts` の `axisScale`・`windowedScale`・`valueScale`）だけです。線を描く位置は正確な位置で、図の外に出る線は留めずに切ります（R2「線は切り取り、留めない」）。留めるのは読んだ点の印だけです（画面の中に留める）。
- マウスが点を選ぶのは図のサービスです（R7）。Figure は、ポインターの位置と軸の単位あたりの正確な画素（軸の範囲と箱の大きさから）を送ります。描くために留めた位置の差から縮尺を作りません。留めた位置は値の本当の位置ではないので、その差は縮尺にならず、画面の上で本当に一番近い点を選べなくなるからです。
- 値の軸の箱の拡大は、軸の割合（0〜1）で窓を決めます。画素から値に直すときも、その軸の範囲を使います。
- **目盛りは、その数を絵が描く位置に置きます。** 値の軸と熱図の行の軸の目盛りは、絵を描くのと同じ変換で位置を決めます（`src/webview/figure/ticks.ts` の `valueAxisTicks`・`alongAxisTicks`）。値 v と書いた目盛りは、どの拡大でも、その軸が v を描く位置にあります。目盛りの位置を別の式で求めたり、位置を決めてから文字だけを別の数に書き換えたり（丸める、絶対値を取る、同じ文字の目盛りを間引いて残りに書く）しません。文字は、その位置の値をその軸の書き方で書いたものだけです。
- 契約表の目盛りの行があるグラフはどれも、その行に目盛りの位置を確かめるテスト（`plotContracts/model.ts` の `TICK_PLACES`）のどれかを書きます（`src/test/plotContracts.test.ts`）。
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every plot the comparison shows answers the same gestures: readout above it, ← / → step it, Ctrl+wheel zoom, double-click reset, axis range, both axes named (R13)
- テスト: `src/test/plotContracts.test.ts` › every chart with a level, value or row axis names in its ticks row a test that holds each tick label at the place its axis paints that number, at several vertical zooms (R9, R14)
- テスト: `src/test/uiSmoke/readoutTransitions.spec.ts` › the browser table holds a row for each chart the readout runs on, by its full name, and each real path R7 names

## R15 解析条件が同じかは、頼んだ領域そのもので決める

比較台が手順の絵を頼むときのキーは、Recipe、手順、そして送る領域の秒をそのまま持ちます（`compareBasics.regionKey`、`trackStageModel.stageSpec`）。秒が少しでも違う 2 つの領域は別の頼みで、同じ答えを使い回しません。領域の表示用の名前（Webview の `regionLabel`、小数 2 桁）は読むためだけのもので、同一性には使いません。以前は小数 3 桁の名前で条件を決めていたので、48 kHz で 14 サンプル離れた 0.5001 s と 0.5004 s の始まりが同じ条件になっていました（#768）。

- バックエンドは、スキャンの結果に、頼まれた領域の秒をそのまま返します（`ScanInput.region`）。手順の値を持つキー（`StageView.data`）は、読んだファイルの版、Recipe、領域、チャンネル、校正、手順、そしてオフセットのある録音ではその位置から作るので、領域が違えば別の値です（`scan_service.py`）。
- バックエンドが解析条件の ID（`conditionId`）を作っていたのは、入口の決まった解析（Leq など）の結果を見分けるためでした。その解析をなくしたので、ID もありません。ファイルが変わったかは、スキャンが返すファイルの版（`ScanInput.id`）で見分けます（`stageSource.stageBasis`）。
- テスト: `src/test/trackStageModel.test.ts` › every scan's key holds its region exactly as it is sent: a region imported from a selection and one typed to 0.01 s never share a cache
- テスト: `python-backend/test_scan_service.py` › test_scan_repeats_exactly_and_names_the_region_asked_for
- テスト: `src/test/answerFreshness.test.ts` › a rescan that failed is not the version the pictures were taken of; one still running keeps it

## R16 自動の縦の範囲は、時間のスクロールや拡大で動かない

時間信号の段（トラックの波形、比較台の波形と Δ、トリガーのイベントの段）の自動の縦の範囲は、録音の全サンプルのうち一番大きい振幅から決めます（± その値に少し余白を足し、切りのよい端へ広げる。R9）。画面に見えている部分のサンプルからは決めません。横にスクロールしたり時間を拡大したりしても、縦の範囲は変わりません。変えるのは、縦の範囲を指定したとき（範囲の入力欄、縦も囲む箱の拡大）だけで、指定しなかった端は全体の値のままです。

- 見えている部分から決めると、静かな所へスクロールしただけで縦が何十倍にも伸び、小さな音が大きく見えます。波形の大きさを見比べられなくなります。前の実装も、録音全体のピーク（`absolutePeak`）で決めていました（`waveformLayer.ts` の `waveformRange`、`figureModel.ts` の `laneAmplitudeRange`）。
- 決めるのは図のサービスの 1 か所です（`python-backend/figures/ranges.py` の `whole_band`）。全体の範囲は答えごとに 1 回だけ作って覚え（`figures/service.py` の `_whole_bands`）、スクロールのたびには全サンプルを見直しません。`band_range` は、指定された端だけをそのまま使い、残りの端はこの全体の範囲から取ります。トリガーのレベルの線は全体の範囲に入ります。「軸をそろえる」（旧スケール連動）のときは、連動するすべての録音の全サンプルで決めます（`shared_amplitude`）。
- スペクトルなどの線の段の縦の範囲も、画面の横の範囲ではなく軸の全体の値で決めます（`ranges.py` の `confirmed_range`）。Tracks の行のスペクトログラムの色の範囲は、録音全体のレベルで決めます。
- **カーソルスペクトルの縦の範囲は、カーソルを動かしても動きません。FFT でも 1/1・1/3 オクターブでも同じです。** 自動の縦の範囲は、カーソルの窓の線だけでなく、その録音全体の同じ量のレベルも入れて決めます。カーソルの答え（`cursor-answers`）がチャンネルごとに、その全体の範囲のキー（`extent`）を名指し、図の宣言はそれを `scaleWith` に入れます（`figures/service.py` が同じ単位・基準のものだけを `confirmed_range` の `shared` に渡す）。カーソルの窓だけで決めると、クリック・← / →・再生のたびに軸の上下が跳び、時間の変化を目で追えません（#1060, #1062）。全体の範囲を作るのはバックエンドの 1 か所です（`analysis_service.py` の `_whole_extent_keys`）。webview は行の答えなどから借りません。どのモードでも、行のスペクトログラムを頼んでいない録音（行が画面の外など）でも同じに効きます。
  - FFT の線は STFT の 1 列なので、その録音の STFT 全体のレベルです。行のスペクトログラムの色の範囲を決めるのと同じキー（`imageExtent`）で、どちらが先に作っても同じものです。全ビンの最小と最大に加えて、20 Hz 以上のビンの最小と最大も取り置きます（`tracks_answers.py` の `level_extent_on_log_axis`。数 2 つなので、録音が多くても取り置き場から押し出されません）。対数の周波数軸では、図のサービスは後者を使います（線の点の数え方と同じで、対数軸では 0 Hz と 20 Hz 未満を数えない）。数えないと、DC オフセットのある録音（重力を含む加速度計など）を対数軸で見たとき、描かれない 0 Hz のビンが軸の上端を決めてしまいます。
  - 1/1・1/3 オクターブの線は STFT の列ではなく、帯のフィルタの答えです。そこで、線と同じ長さの窓を録音の頭から隙間なく並べ（最後の窓は録音の終わりにそろえる）、線と同じ wandas の `noct_spectrum` で全部の窓の帯レベルを出し、その最小と最大を取り置きます（`band_window_starts`）。長い録音では窓を最大 48 個に間引き、等間隔に置きます。待つのは、そのモードでその録音を最初に出す 1 回だけです（1/3 オクターブで録音 1 分あたり約 3 秒、上限約 5 秒）。間引いた窓の間にだけある大きな音は最初の全体の範囲に入りません。そこで、カーソルの線が全体の範囲の外に出たら、その線の分だけ範囲を広げて取り置き直します（`_widened_extent`。広げるだけで、狭めません）。軸が動くのはその音に初めてカーソルを置いたときの 1 回だけで、ほかの場所へ戻っても軸はそのままです。
  - ブラウザ版で録音全体の STFT がメモリの上限を超えるとき（`MemoryBudgetError`）や、録音が STFT の窓より短いときは、全体の範囲を作らず、カーソルの線そのものから始めて、上と同じく線が外に出るたびに広げます。カーソルスペクトルの線は 1 窓の FFT なので、どちらでもいつも出ます。
  - 範囲の入力欄・表示設定の dB の範囲は今までどおりそのまま使い、「R」で戻るのはこの全体の範囲です。
- テスト: `python-backend/test_tracks_figure_ranges.py` › test_the_cursor_spectrums_level_axis_is_of_the_whole_recording_and_stays_still_as_the_cursor_moves
- テスト: `python-backend/test_tracks_figure_ranges.py` › test_the_cursor_spectrums_level_axis_leaves_out_another_references_extent_and_a_typed_range_still_wins
- テスト: `python-backend/test_tracks_figure_ranges.py` › test_a_dc_offset_off_the_log_frequency_axis_does_not_set_the_cursor_spectrums_level_axis
- テスト: `src/test/cursorSpectrumChart.test.ts` › each lane names its lines' whole-file STFT extents for its level axis, each once, and none when none is known (#1060)
- テスト: `python-backend/test_tracks_figure_ranges.py` › test_every_cursor_answer_names_its_whole_recordings_extent_and_the_level_axis_stays_still
- テスト: `python-backend/test_tracks_figure_ranges.py` › test_the_band_extent_is_of_windows_side_by_side_and_of_a_bounded_number_on_a_long_recording
- テスト: `python-backend/test_tracks_figure_ranges.py` › test_a_short_event_between_the_thinned_band_windows_widens_the_axis_once_and_it_never_narrows
- テスト: `python-backend/test_tracks_figure_ranges.py` › test_without_a_whole_stft_the_cursor_spectrum_still_answers_and_its_lines_widen_the_axis
- テスト: `python-backend/test_tracks_scroll_range.py` › test_scrolling_or_zooming_the_time_keeps_the_rows_range_up
- テスト: `python-backend/test_tracks_scroll_range.py` › test_a_range_specified_up_is_still_the_requests_while_scrolled
- テスト: `python-backend/test_figures_signal.py` › test_the_confirmed_range_is_the_signals_whole_length_and_the_largest_magnitude_of_every_sample
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a row zoomed or scrolled onto its quiet half keeps the waveform's range up: the whole recording's (R16)

## R17 行のドラッグのループは、ドラッグの間から見せる

トラックの行でドラッグすると（R13: 行では普通のドラッグ。「囲んで拡大」を押している間は Alt+ドラッグ）、動かしはじめた時点からループ区間の枠が出て、ポインタに合わせて伸び縮みします。矩形ズームの青い枠は出しません。離したところでループ区間が決まります。ループの端を押してドラッグしたときは、その端だけが動き、もう一方の端は動きません（下の「枠はつかめます」）。押した場所の近くで離した（何も選ばなかった）とき、離した知らせが届かなかったとき、ドラッグ中にその行が画面から外れて図がなくなったときは、押す前のループに戻します。

- 離すまで矩形ズームの枠に見えると、ループを作っているのか拡大しているのか分からず、区間も離すまで分かりません。前の実装も、ドラッグの間からループ区間を描いていました（`comparisonRuntime.ts` の `moveLaneDrag`）。
- スペクトログラムの上では、四角の高さが ▶ で聞く帯になるので、ドラッグの間も四角を描きます。矩形ズームの青い枠とは違う、白い破線と薄い網かけ（選んだ帯をスペクトルに描くのと同じ見え方）にして、拡大と取り違えないようにします。
- 図の部品（`src/webview/figure/figure.ts`）は、画面が `ranging` を聞いているときだけ、ドラッグの間の区間を知らせて矩形を描きません。聞いていない図（入口の分布図の値の範囲選び）は、今までどおり離したときの `range` だけです。どのループにするかは画面（`src/webview/screens/trackRowsScreen.ts`）が、押した所から毎回決めます（`loopDrag.ts` の `loopAfterDrag`）。
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a drag on a row shows the loop while it is dragged, never a zoom box; dragging an end moves that end; let go where pressed puts the loop back (R17)
- **枠はつかめます。** 置いたあとの枠（ループと聞く帯、R1）は、行の上でつかんで直せます。枠の中を押してドラッグすると、枠ごと動きます。時間と帯が一緒に動き、画面の上の大きさは変わりません（対数の周波数軸では帯の上下の比を保ちます）。ドラッグを始めてから Shift を押すと、押している間は大きく動かした向き（横か縦）だけに動きます（先に Shift を押して始めたドラッグは、枠の上でもトラックの時間ずらしです）。左右の辺はループの端、上下の辺は帯の端で、角は 2 つの辺です。動かしていない辺の値は、画面が持っている値のまま変えません。辺は両側 5 px（幅 10 px）でつかめ（`FRAME_GRIP_PX`。小さい枠では内側を狭くして、中もつかめるようにします）、9 px より狭くも低くもなりません（`FRAME_MIN_PX`）。ポインタは、押すとつかむ場所の形になります（中は移動、辺は ↔ ↕、角は斜め）。帯のないループは端だけがつかめます（中のドラッグは新しい枠）。ループのない帯は上下の線だけです。波形の段ではループの端だけです。Alt+ドラッグ（矩形ズーム）は枠の上でも拡大です。
  - どこをつかんだかと、ドラッグで枠がどうなるかは、共通の部品が決めます（`figure.ts` の `FigureOptions.frame`、`frameGripAt`、`framed`、合図は `framing`）。画面は枠を行の秒と Hz で渡し、返ってきた枠をループと帯に直します（`trackRowsScreen.ts` の `framing`、時間の端からはみ出さない決まりは `loopDrag.ts` の `loopAfterGrip`。枠ごと動かしたときは長さを保ちます）。帯は周波数軸の全体の中に収めます（枠ごと動かしたときは高さを保ちます）。サンプリング周波数の高い録音で置いた帯が、低い録音の軸の上へはみ出しているときは、押し戻さず、動かした分だけ動かします。
  - ループはドラッグの間から動きます。帯は離したときに 1 回だけ決めます。帯を通した音は wandas が作るので（R1）、動かすたびに頼むと往復が続くからです。帯を通した音が鳴っている間に枠を置いたり動かしたりしても、離すまでは元の区間のまま鳴り続け（`playbackController.ts` の `holdsLoop`）、離したところで新しい枠の音を 1 回だけ頼んで鳴らし直します。動かしている間に別の録音を鳴らしたとき、止めたときは、離しても元の録音に戻しません。待っている間、その行の ▶ と枠の取っ手は「…」です。ドラッグの間、帯が動く枠は四角で描き、時間の幅と帯の上下端を書きます（左右の辺だけのときは描きません。ループが自分で見えているからです）。Esc、離した知らせが届かないとき、図がなくなったときは、押す前に戻します。
  - **鳴る所は 1 つの枠です。** スペクトログラムの上では、ループと帯が重なる所だけを四角で囲み、その外は、横も上下も同じだけ薄くします（`canvasOverlays.ts` の `paintListened`、線の色は R5 の絵の上の線）。ループだけの青い帯は重ねません（どこが鳴るのかが 2 つに見えるためです。帯がないときと波形の段では、今までどおり青い帯です）。枠の左上に帯、右下に時間を書きます（両方が入る大きさのときだけ。タイルでは、鳴っているタイル、なければ選んだタイルだけ）。ドラッグの間は部品の四角が代わりです。
  - 鳴っているタイルは強調色（`--accent`。Web 版では緑）の太い縁で囲み、今鳴っている所を縦の線で示します（`tilePanel.ts` の `soundingAt`）。録音ごとの印なので、録音の別のチャンネルを役割から鳴らしても同じです。
  - テスト: `src/test/canvasOverlays.test.ts` › the frame over a spectrogram is one box: all outside it is dimmed, nothing is tinted, and its corners say what it spans where that fits (R17)
  - テスト: `src/test/uiSmoke/tiles.spec.ts` › the frame on a tile says its time on the tile's own axis, also of a recording moved on the tracks' time (R17)
  - 枠のそばに、枠の操作を置きます（`src/webview/runtime/common/frameControls.ts`）。✥（枠を動かす取っ手。ドラッグすると、枠の中をつかんだときと同じに枠ごと動き、押して離すとフォーカスが載ってキーで動かせます）、「⇔ 枠へ寄る」（時間をループに、スペクトログラムの周波数を帯に合わせて拡大。L キー、操作バーの「…」も同じ）、「帯 ×」（帯を解除。ループは残る）、「区間 ×」（区間を解除。帯は残る）です。下のバーの × と同じ操作です。帯がなければ「帯 ×」は出ず、ループがなければ「区間 ×」は出ません。置く場所は、枠の右上のすぐ上、入らなければ下、右、左、帯のある枠なら上の波形の段の下端の順で、枠の中に置くのはどこにも入らないときだけです（`frameControlsPlace`。辺と中をつかみ、中を押して聞けるように。帯のない枠は波形の段にも掛かるので、波形には重ねません）。枠を最後に置いたか動かした行に出し、その行が画面にないときは最初の行に出します。ドラッグの間は隠します。
  - キーでも同じことができます。✥ にフォーカスを置いて（Tab で届きます）、← → ↑ ↓ で枠ごと、Shift を足すと右端と上端だけ、Ctrl か Alt を足すと左端と下端だけが動きます。1 回で、見えている時間の 2 %、見えている周波数軸の 2 % です（`loopDrag.ts` の `frameAfterKey`、`FRAME_KEY_STEP`）。鳴っている音は、キーを放して 0.2 秒たったところで 1 回だけ新しい枠の音を頼みます（`listenedFrame.ts` の `keepKeys`）。Delete は枠を外します。枠がなくなったら、フォーカスは行の図に移ります。修飾キーが 2 通りあるのは、Alt+← を戻るに使う OS と、Ctrl+← をデスクトップの切り替えに使う OS があるからです。キーは取っ手のボタンのもので、グラフのキーではありません（`plotGestures.test.ts` の一覧）。ヘルプの「Arrows (frame handle)」の行に書きます。
- テスト: `src/test/figureImageLane.test.ts` › a drag pressed inside the screen's frame moves it whole: told at every move and at the release, its size on screen kept, its stretch up held inside the axis (R17)
- テスト: `src/test/figureImageLane.test.ts` › a frame reaching over the lane's axis (a band placed on a recording of a higher rate) moves by what it is dragged, and is not pushed back inside (R17)
- テスト: `src/test/figureImageLane.test.ts` › a drag pressed on an edge of the frame moves that edge alone, a corner its two; an edge is grabbed within 5 px on either side, and never dragged past the other (R17)
- テスト: `src/test/figureImageLane.test.ts` › a frame with a stretch across only (a loop) is grabbed by its ends, not inside; one up only (a band) by its top and foot; an Alt+drag on the frame is still the box zoom; Esc and a lost release tell null (R17)
- テスト: `src/test/figureImageLane.test.ts` › a drag from the screen's handle beside the frame moves it whole, as one from its inside does; a press let go there does nothing on the plot (R17)
- テスト: `src/test/figureImageLane.test.ts` › the pointer over the frame shows what a press there grabs, and where the frame is drawn is told to the screen (R17)
- テスト: `src/test/loopDrag.test.ts` › an end of the frame dragged moves that end and keeps the other; past the other it stops short of it, and at the whole time's end (screens/loopDrag.ts)
- テスト: `src/test/loopDrag.test.ts` › the frame moved whole keeps its length: pushed past an end of the whole time it stops there, as long as it was
- テスト: `src/test/loopDrag.test.ts` › the arrow keys on the frame's handle move it whole a step of what is on screen; with far or near they move one edge alone (R17)
- テスト: `src/test/loopDrag.test.ts` › the keys keep the frame inside the time and the frequencies there are, at its size when moved whole; a part the frame lacks is not made
- テスト: `src/test/frameControls.test.ts` › the frame's controls go over its top, right-aligned to it; with no room there under its foot, then beside it, then on the waveform over it, and inside it only as the last resort (R17)
- テスト: `src/test/frameControls.test.ts` › the frame's controls stay inside the lane whatever the frame, also one scrolled out of view
- テスト: `src/test/playbackController.test.ts` › while the loop is dragged (holdsLoop) a band clip plays on over the stretch it was made for, and the new stretch is asked for once, at the release
- テスト: `src/test/playbackController.test.ts` › a sound that arrives while the frame is being moved plays over the stretch it was made for; the new stretch is asked for once, at the release
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a recording of a lower rate and a shorter length under another: its frame moves by what it is dragged though it reaches over its axis (R17), and past its end a click plays nothing (R1)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › the frame moved by a run of arrow keys asks for its sound once, when the keys rest; Space stops what sounds whichever row has the focus, and another row played during a drag of the frame keeps playing; the focus stays with the row when the frame goes (R17)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › the frame on a row is grabbed: a drag inside moves its loop and band together, an edge alone; the controls beside it zoom to it and take its band or its loop away; its handle moves it by a drag and with the arrow keys (R17)
- テスト: `src/test/figureComponent.test.ts` › an Alt+drag where the screen listens to ranging is told at every move with no box, and ends in a range, or in null when it picks nothing, its release is lost or its Figure goes (R17)

## R18 周波数軸は 1 つの設定で、どの図も同じ目盛り

周波数の軸を対数で描くかリニアで描くかは、画面に 1 つの設定です（ツールバーと、図一覧の条件の行の周波数の範囲の隣にある「Hz 対数 / Hz リニア」。どちらを押しても同じ設定が変わり、両方のボタンの字が替わります。最初はリニアで、ビューの状態として保存します）。図一覧のタイル、トラックの行のスペクトログラム、画面下のカーソル位置のスペクトル、伝達関数の図、比較台のスペクトルと熱図、録音中のスペクトログラムの帯のどれも、この設定で描きます。

- 並べた図で同じ周波数が同じ位置に来ないと、図をまたいで見比べられません。図ごとに決めていたころは、比較台が対数、トラックと画面下がリニアでした（issue #879）。
- 設定は表示だけのものです。webview は設定を持って、どの図の要求（`figure-draw`・`figure-export`）の spec にも `frequencyScale` として入れるだけです（`src/webview/answers/figureRequests.ts`）。設定が変わると、どの Figure も同じ spec を描き直し、答えを頼み直しません。
- 図のサービスが 1 か所（`python-backend/figures/answers.py` の `on_frequency_axis`）で、周波数の上の線（`x_kind` が frequency）と行が周波数の熱図に、その目盛りとその目盛りの下の端（対数 20 Hz、リニア 0 Hz）を持たせます。値は変えません。間引き（R2）、セルの区切り、マウスが読む点、範囲は、どれも答えの目盛りに従うので、そのまま設定に従います。
- 低い行のスペクトログラムの対数の周波数軸では、ほかの数字に触れる数字を書かず、目盛りの線は残します。数字は 100・1k・10k のような 10 の累乗を先に書き、その間に入るものだけを足します（R4。`src/webview/figure/figure.ts` の `logRowTicks`）。
- 標本化周波数の低い記録（ナイキスト周波数が 20 Hz 以下）の対数の軸は、20 Hz からではなく、上の端の 2 桁下から描きます（`answers.py` の `_floor`）。
- リニアの軸で 0 Hz から指定した範囲（下端を残したズームも）は、対数の軸では下端を「指定なし」として軸の下端（20 Hz）から描きます。対数の軸に 0 Hz の位置はないからです（`python-backend/figures/ranges.py` の `_ends`）。
- 図の場所ごとに、自分の目盛りを持てます（issue #882）。周波数の軸をダブルクリックして開く範囲の設定に「目盛り: 共通 / 対数 / リニア」があり、「共通」はツールバーの設定に従い、「対数」「リニア」はその場所の図をその目盛りに固定します。場所は、トラックの行（全部の行で 1 つ。並べた行どうしは同じ目盛りで見比べるため）、画面下のカーソル位置のスペクトルと伝達関数の図（R8 で周波数の軸を共有するので 1 つ）、比較台の 3 つです。自分の目盛りを持つ場所は、ツールバーを押しても動きません。選んだ目盛りはビューの状態として保存します（`frequencyScaleOwn`）。
- 場所の目盛りも表示だけのものです。webview は図の要求の spec に、その場所の目盛り（なければ共通の設定）を `frequencyScale` として入れるだけで、図のサービスは変わりません（`src/webview/answers/figureRequests.ts` の `figure(place)`）。
- 自分の目盛りを持つ場所の周波数軸は、軸名の量のあとにそう書きます（「周波数（対数・この図）[Hz]」、英語は "Frequency (log, this plot) [Hz]"。issue #1049）。ツールバーの「Hz リニア」と食い違って見えても、その図だけの目盛りだと分かるようにするためです。単位の前に書くので、短い行でも R4 の軸名の縮め方がそのまま効きます。目盛りが変わらず選択だけが変わったとき（ツールバーがリニアのときに「リニア」を選ぶなど）も、その場所の図は軸名を描き直します。書き出す表の列名には書きません。
- 1/N オクターブの帯はいつも対数の軸です（棒は帯の幅で描くため）。ケフレンシーや時間など、周波数でない軸は設定に関わりません。
- 推移の画面の 1/3 オクターブの熱図（録音ごとの列、`x_kind` が date の絵。`python-backend/services/summary_trend.py`）も、設定にかかわらずいつも対数の縦軸です。行の 1 本 1 本が 1/3 オクターブの帯で、対数の軸でだけ同じ高さに並びます。リニアにすると低い帯が下の数ピクセルにつぶれ、高い帯だけが広がります（`answers.py` の `on_frequency_axis`）。
- テスト: `python-backend/test_figures_frequency_scale.py` › test_a_spectrum_is_drawn_on_the_setting_whatever_scale_it_was_kept_with
- テスト: `python-backend/test_figures_frequency_scale.py` › test_a_spectrogram_s_rows_are_drawn_on_the_setting
- テスト: `python-backend/test_figures_frequency_scale.py` › test_octave_bands_and_other_axes_are_not_changed_by_the_setting
- テスト: `python-backend/test_figures_frequency_scale.py` › test_the_long_term_trend_s_band_rows_stay_on_their_log_axis
- テスト: `python-backend/test_figures_frequency_scale.py` › test_a_range_from_0_hz_drawn_on_a_log_axis_starts_at_the_axis_s_own_low_end
- テスト: `python-backend/test_figures_frequency_scale.py` › test_a_low_rate_recording_s_log_axis_spans_two_decades_under_its_nyquist_frequency
- テスト: `src/test/figureRequests.test.ts` › the frequency axis is one setting of the page: every draw and export carries it, and a change tells every Figure (R18)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › the frequency axis button draws the row's spectrogram on a log axis and back on a linear one, the same STFT levels (R18)
- テスト: `src/test/uiSmoke/tiles.spec.ts` › the tiles' own frequency axis button draws every tile on a log axis: it is the page's one setting, the toolbar's button says it too (R18)
- テスト: `src/test/figureRequests.test.ts` › a place may have a frequency scale of its own: its Figures draw on it, the shared setting no longer moves them, and Shared gives it back (R18, #882)
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › the rows' frequency axis may have a scale of its own, chosen where its range is typed: the toolbar no longer moves it, and Shared follows it again (R18, #882)
