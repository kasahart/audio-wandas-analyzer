# 表示の規則

アナライザーのグラフが守る規則です。新しいグラフや描き方を足すとき、レビューするとき、バグを直すときはこの規則に照らします。この文書は、規則ごとに「何を守るか」と「なぜか」だけを書きます。画面ごとの細かい決まりと例外、確かめるテストの全部は、規則ごとの詳しい文書（`docs/display-rules/`）にあります。ここの短い文は例外を書き切っていないので、直す図に関わる規則は、詳しい方も読みます。食い違って見えるときは、詳しい方が正しいです。

細かい決まりを足すときは、直す PR で詳しい文書とテストを一緒に足します。この文書も直すのは、規則を足すときと、規則そのものが変わるときだけです（長さの上限は `src/test/displayRules.test.ts` が見ます）。

## 重大度

この規則に照らした問題は、次の 3 つの重さで数えます。

- P1: 画面に出る数（読み値、見出し、軸やカラーバーの端の数、レポートや CSV の数）が全データ（Frame の丸める前の値）から求めた値と違う、または違う点や違う版のデータ（別の解析条件・ファイル・チャンネル・校正）を指す。
- P2: この規則に反する経路に、実際の操作やデータで到達できる。または規則に反する実装でもテストが通る。軸やカラーバーの名前から量の名前か単位が消えるのは P2 です。
- P3: 数・点・データの版・軸の量と単位のどれにも影響しない見た目の問題。

各規則の「テスト」は、その規則を確かめているテストです。`src/test/displayRules.test.ts` が、この文書と詳しい文書に書いたファイルとテスト名が実在すること、そのテストが飛ばされず（skip や todo でない）、中で何かを確かめていること（assert や expect がある）を確かめます。「未」（まだテストが効いていない画面や種類）の行が 1 つでもあれば、同じテストが失敗します。規則を足すときは、それが効く画面と種類を確かめるテストを一緒に足します。

どのグラフのどの数を、どこで、何から計算し、どのテストが確かめているかは [グラフの数の契約表](plot-contracts.md) にあります。

## R1 計算は全データ、間引きは描くときだけ

数はすべて Frame の全ビン・全サンプルから、丸める前の値で計算します。間引きと丸めは、計算した結果を描くとき・書くときだけです。聞く帯を通した音も wandas が作り、画面は計算しません。頼まれずに録音の中身を読むのは、30 本までです。

- 理由: 間引いた点から計算すると、細いピークや谷が消えた数が出ます。
- テスト: `python-backend/test_numpy_reference.py` › test_the_drawn_difference_keeps_the_notch_and_every_bump_at_their_own_bins_depth_and_height
- 詳しく: [R01](display-rules/R01.md)

## R2 線の間引きは区間ごとの最小と最大

点が画面より多い線は、区間ごとに最小と最大の点を、その点自身の x に残します。平均しません。値のない所はつながず、枠の外へ出る線は、縁に留めずに枠で切り取ります。長い録音の全体のスペクトログラムは、1 列に、その列の時間の中で一番大きい値を残します。

- 理由: 平均や最大だけの線では、谷や短い音が見えなくなります。
- テスト: `python-backend/test_figures_thinning.py` › test_more_bins_than_the_screen_shows_keep_each_buckets_lowest_and_highest_bin_at_every_zoom
- 詳しく: [R02](display-rules/R02.md)

## R3 拡大しても同じ規則で、範囲の中を全解像度で作り直す

拡大やパンでは、見えている範囲を元の解像度から作り直します。新しい絵が届くまでは前の本当の絵を出し、代わりの絵を作りません。失敗した答えを出し直す時刻は answer store だけが持ちます。

- 理由: 粗い絵を引き伸ばすと、ない形が見えます。
- テスト: `python-backend/test_figures_thinning.py` › test_a_zoomed_spectrum_is_its_own_bins_in_the_range_on_screen
- 詳しく: [R03](display-rules/R03.md)

## R4 両軸に量・単位・基準

どの図も、両方の軸と色に、量の名前・単位・基準を書きます。1 つの段の値の軸は 1 つの単位と基準だけです。違う録音は段を分けるか外し、外したら本数と理由を書きます。

- 理由: 単位の違う値を 1 つの軸に置くと、差に意味がなくなります。
- テスト: `src/test/toolbarHtml.test.ts` › the pair figure's header starts with its name, in both languages; the panel's heading is the power spectrum's (R4)
- 詳しく: [R04](display-rules/R04.md)

## R5 色は役割を表し、役割のない録音は録音ごとの色

基準は青、比較 1 は黄、比較 2 は紫、比較 3 はマゼンタ、差は緑です。オレンジは、置いた手順のうち動かないものと、読めない録音です。役割の色は、赤と緑を見分けにくい人にも、どの 2 つも見分けられます。レベルの絵の色見本はテーマごとに 1 つです。使える字は地との明るさの比 4.5 以上、押すものの縁は 3 以上です。

- 理由: 同じ色がどの画面でも同じ意味なら、覚え直さずに読めます。
- テスト: `src/test/roleColors.test.ts` › any two roles are told apart, also by those who do not tell red from green, in either theme (R5, #1292)
- 詳しく: [R05](display-rules/R05.md)

## R6 比較は重ね描き、線の順は決まった順

比較は重ね描きです。下から、役割のない録音、基準、比較 1、2、3 の順に描き、レベルでは並べ替えません。時間オフセットと区間は、並べると重ねるで同じ 1 つです。

- 理由: 線の上下が拡大のたびに変わると、比べられません。
- テスト: `src/test/compareOverlayFigure.test.ts` › the overlay's spec declares its lines in the order they are drawn: no role, the base, compare 1, 2, then the Δ lane of compare 1 − the base (仕様 1)
- 詳しく: [R06](display-rules/R06.md)

## R7 ポインタの動きはどのグラフでも同じ

ポインタは、線の図では 20 px 以内で一番近い点を読みます。どの点を読むかは図のサービスが選び、読んだ点に十字の線を引きます（棒の図には引きません）。← / → は読む点を 1 つずつ進めます。ただし、フォーカスのあるトラックのレーンでは再生のカーソルを動かします。

- 理由: 図ごとに動きが違うと、読み値を信用できません。
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a hover reads a real bin at its exact value, the mark on it, and the arrow keys step one bin per key (R7)
- 詳しく: [R07](display-rules/R07.md)

## R8 ＋ で選べる操作は結果を描く

＋ に出る操作は、選ぶと必ず結果の図が出ます。その録音で動かないもの、意味のある結果にならないものは灰色にし、理由を書きます。

- 理由: 押しても何も出ない操作は、壊れているように見えます。
- テスト: `src/test/uiSmoke/trackStage.spec.ts` › a step that cannot run on these recordings says why: ＋ greys a 48 kHz-only step out, and a step failing on a file is marked with wandas' reason on the plot
- 詳しく: [R08](display-rules/R08.md)

## R9 自動の範囲は切りのよい値

自動で決めた範囲は、端を切りのよい値へ広げます。手で入れた値は変えません。見比べる絵は、同じ 1 つの色の範囲で描きます。

- 理由: 端の数を読めるようにし、同じ色を同じレベルにするためです。
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a range typed in the axis's popover is the confirmed range today's rule makes, taken by the figure service as given (R9)
- 詳しく: [R09](display-rules/R09.md)

## R10 レイアウトが変わったら描き直す

大きさが変わったら描き直し、引き伸ばした絵を残しません。図は重ならず、値が届いたりボタンが出たりしても、行は動きません。並べ方の間を移る動きは、操作を待たせず、動きのためには何も計算しません。

- 理由: 押そうとしたものが動くと、別のものを押します。
- テスト: `src/test/uiSmoke/visibility.spec.ts` › a row's Figure follows layout changes without a window resize event
- 詳しく: [R10](display-rules/R10.md)

## R11 凡例が名指すチャンネルを描く

凡例が名指すチャンネルを、すべての段で描きます。平均した線を 1 つのチャンネルの名前で描きません。

- 理由: 名前と違う線を読むことになります。
- テスト: `python-backend/test_scan_service.py` › test_the_input_is_the_channel_the_chain_picks_not_the_channels_mean
- 詳しく: [R11](display-rules/R11.md)

## R12 チップの設定は wandas の引数どおり

手順の設定は、wandas の引数を、その型と既定値のとおりに出します。名前は言葉で書き、引数名を横に添えます。

- 理由: 画面と、書き出したレシピが同じ計算になるようにするためです。
- テスト: `src/test/stepForm.test.ts` › every setting of a step is named in plain words, in both languages, beside wandas' own name
- 詳しく: [R12](display-rules/R12.md)

## R13 グラフは 1 つの部品で描く

どの図も Figure（`src/webview/figure/figure.ts`）で描きます。押下の調停はページに 1 つです。録音の時間を横軸にしたスペクトログラムでは、どの画面でも同じドラッグが同じことをします。

- 理由: 部品が 1 つなら、直すのも 1 か所で済みます。
- テスト: `src/test/uiSmoke/figureOverlay.spec.ts` › a double click on the overlay resets its zoom only: its first press acts on nothing, and the zoom is undone (R13)
- 詳しく: [R13](display-rules/R13.md)

## R14 線は自分の軸の変換で描き、読み、印を付ける

線を描くのも、点を読むのも、目盛りを置くのも、拡大するのも、その段の軸の 1 つの変換（`src/webview/figure/axisScale.ts`）で行います。

- 理由: 変換が 2 つあると、線と目盛りがずれます。
- テスト: `src/test/uiSmoke/plotContract.spec.ts` › every plot the comparison shows answers the same gestures: readout above it, ← / → step it, Ctrl+wheel zoom, double-click reset, axis range, both axes named (R13)
- 詳しく: [R14](display-rules/R14.md)

## R15 解析条件が同じかは、頼んだ領域そのもので決める

解析の答えのキーは、頼んだ区間の秒をそのまま持ちます。画面に書く丸めた秒で見分けません。

- 理由: 丸めると、違う区間に同じ答えを出します。
- テスト: `src/test/trackStageModel.test.ts` › every scan's key holds its region exactly as it is sent: a region imported from a selection and one typed to 0.01 s never share a cache
- 詳しく: [R15](display-rules/R15.md)

## R16 自動の縦の範囲は、時間のスクロールや拡大で動かない

時間信号の自動の縦の範囲は、録音の全サンプルで一番大きい振幅から決めます。見えている部分からは決めません。

- 理由: 静かな所へスクロールしただけで、小さな音が大きく見えます。
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a row zoomed or scrolled onto its quiet half keeps the waveform's range up: the whole recording's (R16)
- 詳しく: [R16](display-rules/R16.md)

## R17 行のドラッグのループは、ドラッグの間から見せる

トラックの行のドラッグは、動かしはじめから区間の枠を見せます。枠は、離したあともつかんで直せます（どこをつかめるかは段で違います）。

- 理由: 離すまで、拡大なのか区間なのか分かりません。
- テスト: `src/test/uiSmoke/trackRowFigures.spec.ts` › a drag on a row shows the loop while it is dragged, never a zoom box; dragging an end moves that end; let go where pressed puts the loop back (R17)
- 詳しく: [R17](display-rules/R17.md)

## R18 周波数軸は 1 つの設定で、どの図も同じ目盛り

周波数軸の対数とリニアは、画面に 1 つの設定で、どの図もそれに従います。図の場所ごとに別の目盛りも選べます。オクターブの図はいつも対数です。設定は表示だけで、値は変わりません。

- 理由: 同じ周波数が同じ位置に来ないと、図をまたいで比べられません。
- テスト: `python-backend/test_figures_frequency_scale.py` › test_a_spectrum_is_drawn_on_the_setting_whatever_scale_it_was_kept_with
- 詳しく: [R18](display-rules/R18.md)
