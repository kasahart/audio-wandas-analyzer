# WaveGaze Audio Analyzer Architecture

## 概要

このプロジェクトは、VS Code 拡張機能のフロントエンドと Python 製の解析バックエンドを分離した三層構成です。現在のユーザー導線は次の 2 系統に分かれています。

- 単一ファイル解析: ファイルを 1 件選択して即座に解析し、1 トラック状態の ComparisonPanel で確認する
- 比較ビュー: ディレクトリ選択または複数ファイル再選択のあと、対象を絞り込んで順次解析し、複数トラック状態の ComparisonPanel で比較する

各層の役割:

- Extension Host 層: コマンド登録、設定取得、ファイル選択、Python プロセス起動を担当
- Python Backend 層: 音声解析、数値計算、JSON 形式の結果生成を担当
- Webview UI 層: 比較パネル描画、ズームやホバーなどのインタラクションを担当

設計上の主眼は、VS Code 固有処理と信号処理ロジックを切り離し、UI と解析処理を疎結合に保つことです。

## Desktop / static Web の共通境界

Comparison UI と DSP は同じソースを使う。解析コマンドの型・応答検証は
`src/shared/protocol/backendProtocol.ts`、UI から host への型・入力検証は
`src/shared/protocol/panelMessages.ts` に置く。Worker の正常応答も native IPC と同じ
validator を通す。Web の load/unload/clear/export-plan は Worker 専用であり共通コマンド（`transport/command_dispatch.py` の `COMMANDS`）と混同しない。
その応答は `src/webview/runtime/web/workerProtocol.ts` が検証し、共通コマンドは `parseBackendResult` に渡す。
Web host（`staticHost.ts`）は port 実装と組み立てを持ち、Worker の起動・再読込・再起動・予備 Worker への交代は
`staticWorker.ts`、ソースの一覧・上限・フォルダ鍵は `staticSources.ts`、ダウンロードと ZIP は `staticDownloads.ts`、
選択肢と Recipe 結果の枠は `staticDialogs.ts`、フッターの操作部と Python 表示は `staticFooter.ts` に置く。

- `AnalysisClient` は analyze/detail/slice/range/export/recipe の要求を組み立てる。
  `executeLazyAnalysis` は detail/slice/range の UI 結果へ変換する。host は
  型付き request transport と表示中の calibration/STFT context を提供する。
- `runAnalysisBatch` は逐次処理、`SessionRequests` は世代・request ID・dispose 後の応答排除を担当する。
  Web の clear は世代を進めて再利用し、native Panel dispose は閉鎖する。再生成 Panel は別 session。
- 解析結果はどの holder も `createLatestAnswers` に置く (docs/plot-layers.md)。native の folder cache (`panelSession.ts`) は
  選択解除では残し、作った条件 (STFT とディスク上の版) か校正 revision の不一致、別 folder、detach、dispose で手放す。Web (`staticHost.ts`) は `OpenSources` が
  所有する source の drop/clear 時に、その解析結果と Blob を解放する。Worker unload/terminate、許可パス、native 取消は adapter の責務。
- `AnalysisContextPolicy.current/discardStale` は校正 store を注入する（両 host）。
  lazy request の明示 revision（0 を含む）は表示済み context として優先する。analyze は現 store の
  context を使い、一致した stale profile の破棄後だけ1回再試行する。取消 token は初回と再試行で共通。
  校正の決まり（revision・変更 listener・書込み順序・聞く順番、まとめて校正）は `src/shared/calibration/` の 1 か所で、
  host が渡すのは保存先、録音の名前（`fileKey`）、質問の出し方（`CalibrationDialogs`）だけ。Web は `staticCalibration.ts`：
  localStorage に、録音の名前・サイズ・更新日時を鍵にして保存し、質問はページ内の `staticDialogs.ts` で出す。
  計算は native と同じ Python（`calibration_profile.py`、`calibration_survey.py`）が行う。
  native の校正 store は activate（`bootstrap.ts`）が1つ作り、backend の policy、
  `PanelController`、校正コマンドへ渡す。トラックの校正ボタン（`configure-calibration`）も `parsePanelMessage` を
  通り、`PanelController` の port が表示中の結果で store を呼ぶ。校正コマンドは表示 hook で前面の Panel を追うだけで、
  Panel に別の message listener を登録せず、prototype や show メソッドも書き換えない。
- `ComparisonSessionController`（`src/shared/session/`）は panel message の解釈を一度だけ持つ。
  設定保存、再解析の start/update/end 包絡と世代ゲート、lazy 結果への変換と公開判定、
  WAV 区間・レポートの書き出し手順、未対応操作の通知経路はここにある。host は
  `ComparisonSessionPorts` で scope（公開可否）、transport、設定ストア、ダイアログ、
  ソース所有を注入する。native `PanelController` と Web `staticHost` は port 実装だけを持ち、
  同期的な port は同一 tick で backend command に到達する。active source が 0 件の再解析は
  設定保存のみで包絡を送らない。
- `OrderedSelection` は順序・重複排除・再追加の規則を担当する。native の tree による
  パス許可検証を UI 側の選択状態で代替しない。
  native host は Webview が名指ししたパスを `PanelSession.allowsFile`（表示中のトラックか、
  フォルダが列挙した・追加したファイルだけを許す）で確かめてから disk や backend に渡す。
  入口のヘッダの読み取り、比較の走査、WAV 書き出しがこれを通る（`panelController.ts`）。
- `exportWavRegions` は区間計画・順序・衝突しない名前を共有する。sink は書込み先と
  失敗方針を提供する。native は個別失敗後も継続し、Web は予算検証後に失敗で中断する。
  Web でファイルを選べるブラウザー（Chrome、Edge）では、`staticWavFile.ts` が選ばれたファイルへ少しずつ書く。WAV の
  バイト列は Python の `services/wav_pieces.py` が作り（一度に作ったものと同じ）、ページは 1 つ書き終えてから次を頼む。
  失敗や中止は `WavExportPlan.abandon` で書きかけを捨てる。native も同じ `region_pieces` で一時ファイルに書く。
- spectrogram 設定は `SpectrogramSettingsStore.get/update` を通す。
  workspaceState と localStorage、校正の realpath と永続化、保存ダイアログと Blob/ZIP は adapter に残す。
- Python の `command_dispatch.py` は検証と service 呼出しだけを持つ。
  `backend_server.py` は native 起動・heartbeat・NDJSON、`browser_service.py` は
  virtual source と Web 上限を担当する。Web の Worker は選んだファイルを複製せず、`browser/audio.worker.js` の
  `placeFile` が Python のファイルとして見せて、wandas が読む所だけをブラウザーから取り出す（長い録音のファイルは、
  閉じるまで見せたままにする）。
  計算できるかはファイルの大きさでなく、計算の前に、要るメモリと Python に残っているメモリ（`services/free_memory.py`）を比べて決める。
  WebAssembly のメモリは減らないので、使われていない分が 1 GiB を超えて 5 秒何も頼まれなければ、`staticWorker.ts` の `renew` が
  裏で新しい Worker に同じファイルを読ませ、そろってから入れ替える。途中で何か頼まれたり失敗したりすれば、いまの Worker を使い続ける。
  答えの鍵とファイルの版は中身で決まるので、画面はそのまま残る。Web 配布物には native transport を含めない。
- 推移の要約は、行（`summary_index.summarize_read`）も線（`summary_trend.trend_of`）も両版で同じ Python が計算し、違うのは
  行の置き場だけ。native は SQLite の表（`summary_index.py`、`src/extension/summaryHost.ts`）、Web は IndexedDB
  （`web/staticSummary.ts`、録音の中身を鍵にする）。Web の更新は専用の Worker で録音を 1 本ずつ読むので、画面の Worker を
  待たせず、「止める」はその Worker を終わらせる。読めない録音やメモリの不足で失うのもその Worker だけで、
  次の録音は新しい Worker が読む。線は画面の Worker に行を渡して作り、その Worker が替わったら（`summary-gone`）作り直す。

- Recipe は wandas の `RecipePlan` JSON（`*.recipe.json`）。比較台の手順バーのレシピメニュー（▾）の最後の項目「レシピを開く…」は Webview 内で
  ファイルを読み、`src/shared/recipe/recipeOpen.ts` が手順バーの一本の手順にする（入力 1 つはそのまま、
  基準と応答の channel を `concat_frame` で組にする 2 入力は、その cross-channel step を基準スロットに参照させる）。
  開いた手順は手順バーで組んだ手順と同じく `scan` で各録音に適用し、比較台に描く。結果専用のパネルや backend command は持たない。
- 「解析の設定をレシピとして保存」は webview が下のパネルの内容（スペクトルのファイルと帯域、または基準チャンネルと応答チャンネル）を
  `save-recipe` で送り、共通 session controller が STFT 設定を足して `build-recipe` を呼ぶ。Python 側の `recipe_builder.py` は
  表示中のファイルと同じ形の無音 frame で wandas の処理を実行し、`RecipePlan.from_frame()` で Recipe JSON にする。
  native は保存ダイアログ、Web はダウンロードで `<名前>.recipe.json` を渡す。

- 録音（マイクから取って比較に加える）は、帯（経過時間・入力・レベル・「止めて一覧に入れる」・取り消し）と
  録音の決まり（開く前に上限を聞く、読めないサンプリング周波数は閉じる、上限で自動停止、終わらせている間は
  取り消しと入力変更を待たせる、入力を変えたら録った分を残して続ける）を `src/webview/runtime/recording/recordingSession.ts`
  の 1 か所に置く。host が違うのは音の受け口 `RecordingPort`（`unavailable` / `budget` / `inputs` / `open` →
  `Capture.keep` / `discard`）だけで、port は画面に出すことを何も決めない。
  Web は `browserCapture.ts`（getUserMedia を通話向け処理なしで開き、AudioWorklet `browser/recorder.worklet.js`
  で 32-bit float のまま受けて WAV にし、ダウンロードしてから追加）。VS Code の Webview にはマイクが渡されない
  （VS Code の permissions policy）ので、VS Code 版の port `panelCapture.ts` は各段階を `recording` メッセージで
  拡張へ送り、`src/extension/recordingHost.ts` が Python backend の `record-*` コマンド
  （`python-backend/services/recorder.py`、python-sounddevice / PortAudio。任意の依存で、無ければ入れるか案内する）で
  音を取り、開いているフォルダへ保存して「＋ファイルを追加」と同じく加える。録音は入力であって答えではないので
  wandas は通らない。両 host の WAV は同じバイト列で、`src/test/fixtures/recording-wav-parity.json` の 1 つの
  ハッシュに TS（`recordingWav.ts`）と Python（`recording_wav.py`）の両方を合わせる。
  VS Code 版の音は一時ファイルに書き、その横の覚え書き（`recorder.py` の `_Note`）を録音中のプロセスが OS のロックで持つ。
  録音中に Python が落ちたら、port が `ended` で知らせ、次のプロセスが同じ `record-stop` でそこまでを保存する。VS Code ごと
  落ちたときは、次の録音の前に `record-inputs` の `left` を見て保存する。保存していない録音は消さない。
  保存先に書けないとき `record-stop` は `notWritten` に理由を返して音を持ち続け、拡張が別の保存先を聞く。捨てるのは人が選んだときだけ。
  帯の文言と決まりを host ごとに複製しない。決まりの検査は `src/test/recordingSession.test.ts`（偽の port）、
  port ごとの検査は `browserCapture.test.ts`、`panelCapture.test.ts`、`recordingHost.test.ts`、
  `python-backend/test_recorder.py`（偽の sounddevice）と `src/test/uiSmoke/recording.spec.ts`（本物の Chromium と偽マイク、
  VS Code は偽の拡張）。
  録音中の帯（#874）：バーの下に録音の直近 10 秒の波形とスペクトログラムを出す。数値はすべて wandas が作り
  （`python-backend/services/live_answers.py`：Tracks の行と同じ 2 つの答え、同じ STFT の決め方）、鍵で
  `answer_store` に置く。画面は `screens/recordingLiveFigure.ts` が Tracks の行と同じ Figure（`charts/trackRow.ts`）で
  描くだけ。帯の決まり（前の絵が描けてから次を、多くて約 3 回/秒、折りたたみの記憶）は `recordingSession.ts` の
  `followLive`。host が違うのは `Capture.live` だけで、VS Code は `record-live`（録音中の段階を止めない別レーン）。
  Web は `browserCapture.ts` がページの持つ録音の直近 12 秒を Worker へ送り（`cmd: 'live'`、録音の終わりに
  `live-end`）、Worker の `browser_service.keep_live_json` が同じ `live_answers.keep_live` を呼ぶ。録音そのものはページだけが持つ。

新しい共通処理は両 host が実際に参照する。host 名による分岐で共通ファイルを膨らませない。

### 共有率の測り方と目標

`python3 scripts/audit-runtime-sharing.py --baseline 277bdd7a9a92b63a6e8820368ca29ea3bb44b745 --output test-results/runtime-sharing.json`
で、基準と作業中の全 production source の到達元・ファイル数・非空行数を比較できる。
型 import と build の明示 root を含む source closure であり、全行実行や機能同等性の割合ではない。
HTML/CSS は所在する TS に含め、tests、vendor、生成物、docs、build/dev tools、設定とデータ asset は除外する。
CI（`.github/workflows/ci.yml`）が shallow checkout でも動く現状監査を実行する（`npm run verify` には入っていない）。

基準は共有 31 / 全体 61 ファイル (50.82%)、非空行 10,394 / 15,960 (65.13%)。
80% は目標であり達成済みではない。native 専用の Python 環境管理、コマンド登録、Panel、
ファイル権限は adapter として残るため、ファイル数での 80% は同じ分母では保証できない。
行数ベースは Recipe の Web 対応と共通 session controller で 80% 近傍に達する。
独立した adapter を合併して数を減らす、共通 file を細分化する、未使用 import を追加する方法は採らない。
率と併せて、同じコマンド変換・区間計画・選択規則を一度の変更で両版へ反映できるかを評価する。

## 全体構成

```mermaid
flowchart LR
  User[User] --> Command[VS Code Command]
  Command --> Extension[Extension Host\nsrc/extension/index.ts]

  Extension -->|1 file| Single[単一ファイル解析導線]
  Extension -->|directory or 2+ files| Compare[比較ビュー導線]

  Single --> Client[AnalysisClient]
  Compare --> Client
  Client --> Server[PythonBackendServer\nsrc/extension/pythonBackendServer.ts]
  Server -->|stdin NDJSON| Backend[backend_server.py]
  Backend --> Dispatch[command_dispatch.py]
  Dispatch --> Service[AnalysisService\nanalysis_service.py]
  Service --> Engine[AnalysisEngine\nanalysis_engine.py]
  Service --> Analyzer[analyzer.py]
  Backend -->|stdout NDJSON| Server
  Server --> Client
  Extension --> Panel[ComparisonPanel\nsrc/webview/panels/ComparisonPanel.ts]
  Panel --> User
  Panel -->|request-track-detail / figure-request| Extension
  Extension --> Client
```

## ユーザーフロー

### 1. 単一ファイル解析

1 件の音声ファイルを選択し、その場で解析して表示する最短導線です。内部では `runAnalysisBatch`（`src/shared/analysis/analysisCoordinator.ts`、`src/extension/analysisOrchestrator.ts` から呼ぶ）を 1 ファイルで呼び、返ってきた `AnalysisResult` を `AnalysisResultWithError[]` の 1 要素配列として `panelController.ts` が `ComparisonPanel.show()` に渡します。したがって UI 上は比較パネルでも、実際には単一トラックの詳細閲覧として振る舞います。

### 2. 比較ビュー

複数ファイルを対象に解析して、共通タイムライン上で比較する導線です。開始点は 2 通りあります。

- フォルダを選択し、配下の対応音声ファイル群をツリーから選択して対象を確定する
- フォルダを選択し、配下の対応音声ファイル群をツリーから逐次チェックして比較対象を増減させる
- 単一ファイルを開いたあと、ツールバーから別のファイルまたはフォルダを開いて同じパネルを再利用する

ディレクトリ入力では、まず extension 側が `DirectoryTreeNode[]` を構築し、ComparisonPanel を選択モードで開きます。初期状態ではトラックは空です。Webview から返った選択済みファイル一覧を extension 側で再検証したあとに 選択したファイルで `runAnalysisBatch` を呼び、成功トラックと失敗トラックを含む `AnalysisResultWithError[]` を同じ選択モード panel に再注入します。これによりツリーを閉じずに、右側の比較トラックだけを即時更新できます。

## コンポーネント責務

### 1. Extension Host

対象: [src/extension/index.ts](../src/extension/index.ts)（`activate` で各部品を組み立てる）、コマンド登録は [src/extension/extensionContributions.ts](../src/extension/extensionContributions.ts)

責務:

- `package.json` の VS Code コマンド（`analyzeFile`、`analyzeThisTarget`、`selectPythonEnvironment`、`configureCalibration`）を登録する
- 対象の音声ファイルまたはディレクトリを選択または解決する
- 受け取った対象を単一ファイル解析導線または比較ビュー導線へ振り分ける
- Webview から `select-target`、`open-samples`、`analyze-selected-files`、`request-track-detail`、`figure-request` を受け取る
- 設定値 `pythonCommand`、`cacheMemoryMb` を読み込む
- 常駐の `PythonBackendServer` を起動し、`AnalysisClient` 経由で解析要求を送る（詳細は 2 節）
- Python は遅延起動する。ウィンドウを開いただけでは環境確認も backend 起動もせず、コマンド・ウェルカムビュー・
  パネルが必要とした時点で `index.ts` の `preparePython` がインタープリターを決め、依存確認と warmup を行う
- `AnalysisClient` から返った `AnalysisResult` を受け取り、失敗時は `error` 付きの結果へ変換して `AnalysisResultWithError[]` に蓄積する
- ディレクトリ指定時は `ComparisonPanel` を選択モードで開き、チェック変更のたびに同じ panel 内のトラック表示を更新する
- 失敗時は VS Code 通知にエラーを表示する

特徴:

- バックエンドとの境界は `AnalysisClient` に限定されている。request ID で応答を対応付ける NDJSON のやり取りは `PythonBackendServer` が受け持つ
- 解析ロジックを TypeScript 側に持たないため、UI 修正と数値処理修正を独立して進めやすい
- 単一ファイルと複数ファイルの差は主に入力本数だけで、描画面は共通化されている

### 2. PythonBackendServer

対象: [src/extension/pythonBackendServer.ts](../src/extension/pythonBackendServer.ts)

責務:

- `python-backend/backend_server.py` を常駐子プロセスとして起動・管理する
- `AnalysisClient` の要求を request ID 付きの改行区切り JSON で送信し、応答を対応する Promise に返す
- ready、heartbeat、started、タイムアウト、取消、終了時の pending request を管理する。command ごとの timeout は、Python が request の実行を始めたと知らせる started から数え、同じファイルの barrier (scan など) の後ろで待つ時間は数えない

同じプロセスで初期解析と遅延解析を扱い、`AnalysisEngine` のファイル・STFT キャッシュを再利用する。

### 3. Python Backend Entry Point

対象: [python-backend/backend_server.py](../python-backend/backend_server.py) / [python-backend/transport/command_dispatch.py](../python-backend/transport/command_dispatch.py)

責務:

- stdin の NDJSON リクエストを検証し、`AnalysisService` に渡す
- `transport/protocol_schema.py` の `COMMANDS` にあるコマンド（analyze、scan、track-answers、figure-draw などの図のサービスの命令を含む）を検証して dispatch する
- request ID 付きの結果または error を stdout に返す
- 起動通知・heartbeat・request ごとの実行開始通知 (started) と stderr の診断を提供する

検証と dispatch は Web の `browser_service.py` からも使う。

### 4. Audio Analyzer

対象: [python-backend/services/analyzer.py](../python-backend/services/analyzer.py)

責務:

- `AnalysisEngine` で読み込み・校正された frame から表示用の結果を生成する
- チャンネル向きの正規化
- ピーク値の算出
- 録音の要約（長さ、サンプリング周波数、チャンネルごとのピークと校正）への整形

設計上のポイント:

- 画面に描く絵はここでは作らない。Tracks の行、カーソルスペクトル、2 本を比べる図は、処理部が全解像度の答え（サンプル、スペクトログラムのレベル、全ビンの線）を鍵つきで取り置き（`tracks_answers.py`）、図のサービス（`python-backend/figures/`）が画面の幅に合わせた 1 枚の絵と読み値をその答えから作る
- チャンネルごとに独立した要約を返すため、多チャンネル音声でも同じ形を再利用できる

### 5. フォルダと依存の向き

対象: [python-backend/](../python-backend/)

責務:

- 入口は `backend_server.py` と `browser_service.py` の 2 つで、`python-backend/` の直下に置く（Python は起動したスクリプトのフォルダから import を探すので、直下に置けば 4 つのフォルダをそのまま見つけられる）
- 4 つのフォルダは一方向にだけ import する：入口 → `transport/` → `figures/`・`services/` → `frames/`。`scripts/check_figure_imports.py`（verify が実行）が、逆向きの import を名前で止める
- 描くために間引いた点（`Drawn`、`DrawnImage`）を作るのは `figures/thinning.py`、送るのは `figures/picture.py` だけ。範囲・読み値・見出し・件数は答え（間引く前）から作る

設計上のポイント:

- 図の絵の間引きは図のサービスの `figures/thinning.py` だけが行う（表示の規則 R2）。フォルダの表と層の説明は [plot-layers.md](plot-layers.md) にある

### 6. AnalysisService / AnalysisEngine

対象: [python-backend/services/analysis_service.py](../python-backend/services/analysis_service.py) / [python-backend/services/analysis_engine.py](../python-backend/services/analysis_engine.py)

責務:

- `AnalysisEngine`: `wandas.read()` で読み込んだ frame と設定別 STFT をメモリ上限付き LRU キャッシュに保持する。ファイル更新時はキャッシュを無効化する
  - サンプルが 32 MiB を超える WAV・RF64・W64・AIFF・FLAC は、サンプルをメモリに持たず、ファイルを開いた frame だけを持つ（`left_in_file`）。
    Tracks の行の波形は 256 サンプルごとの最小・最大の輪郭だけを持ち（`services/file_samples.py`）、描く・読む・鳴らす・書き出すときに、
    その範囲を wandas がファイルから読む。読んだ値はいつもサンプルそのもので、輪郭から推定しない。1 つの答えの途中でファイルが
    書き換わったら、一度だけ読み直す（`services/steady_read.py`）
  - 推移の表の行（`services/summary_index.py`）と、まとめて校正する前の確認も同じ決まりで読む。長い録音のレベルと帯域は、
    wandas が全チャンネルを一度に、少しずつ読みながら計算する
  - 短い録音と、範囲だけを速く読めない形式（CSV、MP3、OGG、Opus、AU、CAF、WDF）は、全体をメモリに持つ
- `AnalysisService`: 初期要約、Tracks の行・カーソルスペクトル・ペアの図の答えの取り置き、領域のピーク、WAV 区間書き出し、Recipe を処理する

### 7. ComparisonPanel

対象: [src/webview/panels/ComparisonPanel.ts](../src/webview/panels/ComparisonPanel.ts)

責務:

- `AnalysisResultWithError[]` を HTML とインラインスクリプトへ埋め込む
- 1 件のときは単一トラック解析ビュー、2 件以上のときは比較ビューとして描画する
- 表示モードは縦積み（stacked）のみ
- 共通タイムルーラー、ズーム、パン、カーソル同期、トラックごとの再生操作を処理する
- 行ごとに `request-track-detail` で答えの鍵を取り寄せ、行の Figure が図のサービスに絵を頼む（`figure-request`）。ズームのたびに、その範囲の絵を頼み直す
- 解析失敗トラックをエラー表示のまま比較対象に残す

設計上のポイント:

- 単一ファイル、ディレクトリ選択、複数ファイル比較のすべてで `ComparisonPanel` に統一されている
- 比較件数に応じてタイトルとレイアウト密度だけが変わり、基本的な描画パイプラインは共通である
- 図を描くのは 1 つの部品（`src/webview/figure/figure.ts`）で、行の図の宣言は `src/webview/charts/trackRow.ts`

### 7.1 入口の表（entry table）

対象: [src/webview/runtime/entry/entryRuntime.ts](../src/webview/runtime/entry/entryRuntime.ts) / [entryTableHtml.ts](../src/webview/runtime/entry/entryTableHtml.ts) / [src/shared/analysis/entryScan.ts](../src/shared/analysis/entryScan.ts)

入口は録音の一覧です。録音を選んで比較へ渡すだけで、解析はしません。レベルやスペクトルなどの答えは持たず、自分では何も数えません（`src/test/entryNoAnalysis.test.ts` が、入口のファイルが送るメッセージと import を確かめます）。`entryRuntime.ts` の `createEntryScreen` は画面の配線だけを持ちます。描き直しは [entryRedraw.ts](../src/webview/runtime/entry/entryRedraw.ts) がまとめ、クリック・キー・変更ごとに 1 回だけ描きます。部品: スロットと役割 [entrySlots.ts](../src/webview/runtime/common/entrySlots.ts)、ヘッダの読み取り（チャンネル数・長さ・サンプルレート。音は復号しない）と読む時間の見積もり [entryHeaders.ts](../src/webview/runtime/entry/entryHeaders.ts)、諸元表の数値列の分布（図のサービスが数えて描く Figure） [distributionFigure.ts](../src/webview/screens/distributionFigure.ts)、列の絞り込み [entryFilterPopover.ts](../src/webview/runtime/entry/entryFilterPopover.ts)、比較する行の基準（スロット 0 か群） [entryBase.ts](../src/webview/runtime/entry/entryBase.ts)、フォルダのセッション [entrySession.ts](../src/webview/runtime/entry/entrySession.ts)。

フォルダを開くと（VS Code はディレクトリ解析、Web はフォルダ選択）、レーン表示の上に 1 行 1 ファイルの表が開きます。Webview は `entry-open` を 1 回送り、共通 controller が `entry-conditions`（標準の Recipe、保存したセッション、諸元表の CSV）を返します。スキャンは 1 件も走りません。表の列は、ファイル・条件・長さ・サンプルレート・校正の有無で、長さとサンプルレートはヘッダの読み取り（`entry-probe`）から書きます。条件は諸元表から取ります: フォルダ直下（VS Code は 1 つ上も）の CSV/TSV のうち、音源の 50% 以上に対応するものを自動で読み（`src/shared/analysis/entryMetadata.ts`: 区切りはタブとカンマの多い方、音声列 audio_file 等は開いたフォルダ直下からの相対パスで完全一致、ファイル名だけなら候補が 1 つのときだけ、無ければ sample_id 等に拡張子を補う、大小区別、1 音源に複数行なら最初の行、128 列・20 MiB まで）、表を貼る・表にドロップしても同じ規則で読みます。サブフォルダの階層も条件列になります。諸元表もサブフォルダも無いときだけファイル名（`_`/`-` 区切りで最後のトークンの前の 2 つ）から取ります。キーは 0（基準）、1–3（スロット）、Enter（比較へ）、Esc（ファイルツリーへ）。入口が開いている間、レーン表示のショートカットは働きません。

### 7.2 比較台（comparison bench）

対象: [src/webview/runtime/compare/trackStageMode.ts](../src/webview/runtime/compare/trackStageMode.ts) / [trackStageModel.ts](../src/webview/runtime/compare/trackStageModel.ts) / [src/webview/screens/compareOverlay.ts](../src/webview/screens/compareOverlay.ts)

入口の表でスロット（0 が基準、1–3 が比較）に入れた録音が Tracks になります。押しただけの録音にスロットは付きません（`entryCompared.ts`、番号のますは `common/roleCells.ts`）。フォルダを開き直して戻ってきたスロットの録音も、同じく Tracks になります（`entryRuntime.ts` の `showSlotted`。多くて 4 ファイル）。比較台は、手順バーで選んだ手順の絵を録音ごとに取り寄せ（`compare-scan`。scan は「Recipe の 1 つの手順を 1 つのファイルにかける」だけ）、重ねて描きます。重ね描き、基準の群の中央値、Δ は図のサービス（[python-backend/figures/](../python-backend/figures/)）が 1 枚の絵として作り、画面はそれを描くだけです。基準はスロット 0 の録音、無ければ比較中の録音と同じ群の録音です（`entryBase.ts`）。スロットには条件（録音の組）も入ります。スロットが持つのは条件のキー（群の分け方と名前。`src/shared/dataset/conditions.ts`）だけで、どの録音かは、そのつど表の絞り込みから引きます（`entryLines.ts`）。条件の録音は Tracks にはならず、比較台が 1 本ずつ `compare-scan` を頼み、平均は図のサービスが作ります（`comparedSets.ts`）。30 本を超える基準の群は、ボタンを押すまで解析しません。トラックに時間オフセットがあれば、`compare-scan` にその秒を付け（`placedSpec`）、scan が共通の時間軸の上の絵を返します（[display-rules.md](display-rules.md) の R6）。どの図がどの経路で描かれているかは [figure-list.md](figure-list.md) にあります。

名前を付けて残した比べ方（上の行の「比べ方」）は、フォルダごとのセッションに入ります（`entrySession.ts` の `kept`）。役割、基準、群の分け方は `runtime/entry/entryKept.ts`、メニューと、区間・帯・時間のずれ・手順を戻すのは `runtime/compare/keptComparisons.ts` が持ちます。戻すのは手順バーの履歴の 1 回分で、↶ と ↷ は役割や帯も一緒に動かします。録音が足りないときは何も変えません（[design-spec.md](design-spec.md) の D20）。

比べる録音、基準、区間、帯、時間のずれ、除外を手で変えたときも、同じ履歴に 1 回分ずつ入ります。変える側は、変える前に `state/comparison.ts` の `changing` を呼びます（役割、基準、区間は `comparison` が自分で呼びます）。`runtime/compare/comparedEdits.ts` が、1 回の操作の前と後を比べて、変わったものだけを手順バーの履歴に渡します（`stepBar.ts` の `noticed`）。アプリが自分で変えるときは `quietly` の中で変えます。決まりは [display-rules/R06.md](display-rules/R06.md) の「区間は一つ」にあります。

### 7.4 手順バー（PR 5）

対象: [src/webview/runtime/steps/stepBar.ts](../src/webview/runtime/steps/stepBar.ts) / [src/shared/recipe/recipeSteps.ts](../src/shared/recipe/recipeSteps.ts)

`stepBar.ts` は状態とイベントの配線だけを持ち、中身は同じフォルダのモジュールに分かれる: `stepBarModel.ts`（StepBarState・scan が走らせるレシピ・チェーンの並び）、`stepLabels.ts`（チップ名と走れない理由）、`stepChips.ts`（チップの行と、入りきらないときの手順の一覧）、`stepMenu.ts`（＋のメニューと絞り込み。打つたびに描き直すのは一覧だけ）、`stepForm.ts`（「…」のフォーム: 設定とその検査、飛ばす・移す・足す・外す）、`stepHistory.ts`（↶ ↷）、`stepGestures.ts`（タップ・長押し・ドラッグ）、`filterStep.ts`（設定を開いているフィルタの遮断周波数。曲線とつまみを描くのは `runtime/compare/filterCurve.ts`、値を頼むのは `runtime/common/filterResponses.ts` で、答えは `services/filter_response.py` が wandas から取る）。トラック表示の「ステップ」モードも同様に `trackStageMode.ts` が配線、`trackStageModel.ts` が状態と scan の指定、`trackStagePainter.ts` が描画を持つ。

手順バーは scan の Recipe の手順をチップで並べる。標準の Recipe はホストが `entry-conditions` で送る（`python-backend/recipes/entry-scan.recipe.json`）。「…」のフォームの設定は `recipeSteps.ts` の `STEP_PARAMS`（wandas の操作の一覧 `WANDAS_OPERATIONS` から作る）。標本化周波数に対して走れない手順のチップは赤くなり、理由を書く（`stepLabels.ts`）。編集した Recipe はフォルダのセッションに残る（`entrySession.ts`）。

### 7.5 報告の出口（PR 6）

対象: [src/webview/runtime/compare/compareReport.ts](../src/webview/runtime/compare/compareReport.ts)

比較台の「報告に」で、1 つのフォルダに 報告.csv、定義.json、`<レシピ名>.recipe.json`、図.png、図.csv を書き出す。報告.csv と 定義.json は言葉だけ（録音、条件、区間、基準、メモなど。列は [docs/plot-contracts.md](plot-contracts.md) の報告の行）で、解析の値の欄は持たない。図.png と 図.csv は、比較台に出ている図を図のサービスが書き出したもの（[figure-list.md](figure-list.md)）。フォルダと Recipe ファイルの名前は、レシピのボタンに出ている名前（[recipeFileName.ts](../src/shared/recipe/recipeFileName.ts) が、ファイル名に使えない文字を `_` にする）。一括実行の書き出しとレシピの保存も同じ。Webview が中身を作り、`save-report-folder` でホストに渡す: VS Code は選んだフォルダの下にフォルダを作って書き、Web はフォルダ名の zip を 1 つダウンロードさせる。ホストは書き終えてから `save-file-result` で名前を返し、画面はそれを受けてから「保存しました」と言う（取り消しなら何も言わない）。定義.json には、録音の始めと終わりの 0.15 秒を比較が使わないことも書く（Recipe ファイルはそこを切らない）。また、比べた録音と基準の録音の校正（チャンネルごとの係数、単位、0 dB の基準値）を `calibrations` に書く。Recipe は校正を持たないので、これが無いと、受け取った人の値がアプリと違う。

同じフォルダの `wavegaze-compare.json`（[compareManifest.ts](../src/webview/runtime/compare/compareManifest.ts)）は、スクリプトや AI エージェントが読む条件ファイル。名前と項目名は画面の言語で変わらない。録音は、開いたフォルダからのパスと、解析が読んだ中身の SHA-256（`contentId`）で名指す。伝達関数のように基準の録音と組にして計算する手順では、基準だけの scan は無いので、組の答えの `ScanInput.base` から写す。ほかに、チャンネル、長さ、時間のオフセット、校正、0 dB の基準、条件（条件として比べた録音だけ。`condition` に条件の名前、1.1 から）、図.csv の各線がどの録音の何か（`figureLines`。1.2 から）、標本を読む精度（`readAs`。1.2 から。値は 32 ビットの計算で、32 ビットに収まらない形式だけ 64 ビット）、基準の録音、区間、手順、図に出した手順、除いたイベント、図から外れた録音とその理由、アプリと wandas の版を書く。分からないものは `null`。値は、比較台が持っている各録音の scan の答え（`linesRead`）と表の言葉から写すだけで、このモジュールは数を作らない。項目を足すときは `version` の小数の側を、意味を変えたり消したりするときは整数の側を上げる。

`recompute.py`（[python-backend/batch/recompute.py](../python-backend/batch/recompute.py)）は、受け取った人がこのフォルダと録音と wandas だけで同じ値を計算し直すプログラム。条件はすべて `wavegaze-compare.json` から読み、自分では持たない。使う録音がすべてあり中身が同じ（SHA-256）ことを先に確かめ、違えばファイル名を挙げて、何も計算せずに止まる。そのあと図.csv の線を 1 つずつ計算し直し、合うか、合わないか、調べられないかを言う（終了コードは順に 0、1、2）。合うとみなす幅は 0.01 dB（画面に出す 0.1 dB の 10 分の 1）で、dB でない値は線の最大の絶対値の約 0.1 %。線の最大（2 つの音を組にして測る手順では、どちらかの音の最大）より 120 dB 以上小さいところは計算の丸めだけなので、数に入れずにそう書く。計算はバックエンドのコードを写さず、wandas の公開 API で書き直してある。アプリの値と同じことは `python-backend/test_recompute.py` が条件を変えて守る。調べられないのは、オフセットのある録音の時間の線、役割のない録音の線、表の無い図（時間波形、画像、トリガーのイベント）。フォルダに計算し直せる値が無いときは、プログラムも実行のしかたも書かない。コードは `scripts/generate-run-recipe-script.mjs` が Webview に写す。CSV の録音があるときは、読むための `csv_source.py` も入れる。

フォルダ表の「レシピをまとめて書き出す」（[batchBundle.ts](../src/shared/batch/batchBundle.ts)）も、同じ校正を targets.csv の factor、unit、reference の列に、校正したときのファイルの中身を content_id の列に書き、`run_recipe.py` が Recipe の前に `with_calibration` で与える（中身が変わったファイルはエラーにする）。校正の値は、ホストがフォルダ表の印と一緒に送る（`entry-probe-result`、`entry-calibration-changed`、`entry-calibration-mark` の `calibrated`）。.wdf が自分で持つ校正は、ファイルと一緒に渡るので列は空にする。README は、校正していない録音の名前と、Recipe に要る wandas の追加の部品（`run_recipe.py` の `EXTRAS`）を書く。

### 7.6 気づき（wavegaze-findings.json）

対象: [src/shared/findings/](../src/shared/findings/) / [src/webview/runtime/findings/](../src/webview/runtime/findings/) / [src/extension/findingsFile.ts](../src/extension/findingsFile.ts)

フォルダに置かれた気づきの一覧を 1 件ずつ見て判断を返し、比べている 2 つの録音についての気づきを画面で書く（#1531）。書き方は [own-data.ja.md](own-data.ja.md)。読むのと、判断や気づきを書き足すのは `shared/findings/findings.ts` だけで、知らない項目は残す。`ComparisonSessionController` がフォルダを開いたあとに `findings` を送り、`finding-verdict` と `finding-note` を順に、毎回ファイルを読み直してから書く。VS Code は開いているフォルダのファイルに書き、Web はブラウザーの保存領域に判断と、フォルダのファイルと違うところ（`notesApart`）を置いて、ファイルは利用者が保存する（`runtime/web/keptFindings.ts`）。録音は、気づきのファイルがあったフォルダ（`findings` の `folder`）からのパスと完全に一致するものだけを開く。

気づきの文は引用するだけで、画面が言うのは自分で求めた値だけ。値は、印の範囲だけを見る 2 つ目の `DeltaHeadline`（`screens/compareOverlay.ts`）が図のサービスから受け取る。印（`screens/markedPlace.ts`）は図の上の層で、図の宣言にも PNG と CSV にも入らない。

誰が書いたかは `author` と `authorKind`（`person` か `program`）で持つ。文を変えられるのは `person` のものだけで、プログラムのものには判断だけを付ける。フォルダのファイルで名指せない録音どうし（VS Code でフォルダを開いていないとき、フォルダの外の録音）の気づきは、`findingsPanel.ts` が画面を閉じるまで持つ。書き出しの最初のページ（`compare/reportPage.ts`）には、その比較の気づき（`about`）を書いた人と一緒に載せる。

### 8. Figure（図の部品）と図のサービス

対象: [src/webview/figure/figure.ts](../src/webview/figure/figure.ts) / [python-backend/figures/](../python-backend/figures/)

責務:

- 図の宣言（`src/webview/charts/`）を図のサービスへ送り、返った 1 枚の絵を描く。軸の変換、目盛り、軸の名前、読み値の書式、拡大の操作を持つ
- 図のサービスは、絵に載せるものと件数、確定した範囲、描く用の点、読む点、見出しの点を、間引く前の答えから決める

設計上のポイント:

- 画面は絵のほかに値を持たない。読み値と ← / → は図のサービスへの問い合わせで、描いた点からは読まない（表示の規則 R1、R7）
- 設計は [figure-design.md](figure-design.md)、図の一覧は [figure-list.md](figure-list.md)

### 10. Shared Analysis Types

対象: [src/shared/analysis/analysisTypes.ts](../src/shared/analysis/analysisTypes.ts)

責務:

- `AnalysisResult` など Python バックエンドの JSON 契約の型は `python-backend/transport/protocol_schema.py` から `src/shared/protocol/generated/` に生成され（verify が生成物のずれを止める）、ここは再公開するだけ
- `AnalysisResultWithError`、`DirectoryTreeNode`、校正の型など、Extension Host と Webview の境界で共有する残りの型を定義する

設計上のポイント:

- UI 実装から型定義を分離し、表示層の入れ替えや削除が型契約へ波及しないようにしている
- `src/extension/index.ts` と `src/webview/panels/ComparisonPanel.ts` の両方が同じ型を参照することで、単一ファイル解析と比較ビューのデータモデルを統一している

## 実行シーケンス

### Tracks の行の絵（開いたときとズーム時）

```mermaid
sequenceDiagram
    participant W as Webview JS
    participant E as Extension Host
    participant WS as AnalysisClient / PythonBackendServer
    participant P as backend_server.py / AnalysisService / figures

    W->>E: postMessage("request-track-detail", {file, answers})
    E->>WS: track-answers
    WS->>P: JSON request via stdin
    P->>P: サンプルとスペクトログラムのレベルを鍵つきで取り置く
    P-->>W: track-answers-result（鍵だけ。値は入らない）
    W->>E: postMessage("figure-request", {draw, 図の宣言, 範囲, 大きさ})
    E->>P: figure-draw
    P-->>W: figure-result（1 枚の絵）
    W->>W: Figure が絵を描く
```

## データフロー

### 入力

- ユーザーが選択した音声ファイルパス、またはディレクトリ選択 UI で確定した音声ファイルパス群
- VS Code 設定値

### 中間データ

- Python 側で `wandas` が返す音声信号オブジェクト
- NumPy 配列に変換したチャンネル別サンプル列
- 鍵つきで取り置いた全解像度の答え（サンプル、スペクトログラムのレベル）と、図のサービスが作る 1 枚の絵

### 出力

Python 側の正常系レスポンスは `AnalysisResult` として解釈し、Extension Host 側では失敗時の `error` を含めて `AnalysisResultWithError[]` に正規化して扱います。

正常系の `AnalysisResult` は概ね以下の構造です。

```ts
interface AnalysisResult {
  filePath: string;
  fileName: string;
  sampleRateHz: number;
  durationSeconds: number;
  channelCount: number;
  sampleCount: number;
  channels: ChannelSummary[];
}
```

各 `ChannelSummary` は以下を保持します。

- ラベル
- Peak absolute value
- 校正とレベルの基準（画面に描く絵は入らない）

この構造により、バックエンドと UI の依存関係は明確で、互いの内部実装を知らなくても境界契約だけで接続できます。

失敗を含む UI 側の結果モデルは以下です。

```ts
interface AnalysisResultWithError extends AnalysisResult {
  error?: string;
}
```

この形により、比較対象の一部だけが解析失敗しても、パネル全体は閉じずに他トラックを表示し続けられます。

## ディレクトリ構成

```text
src/
  extension/
    bootstrap.ts            package.json の main。校正 store とコマンドを作り index.ts を呼ぶ
    index.ts                activate: 各部品の組み立て
    extensionContributions.ts コマンド・エクスプローラーメニュー・Welcome ビューの登録
    analysisOrchestrator.ts 解析要求の発行と進捗表示
    panelController.ts      ComparisonPanel の表示・ディレクトリ選択・結果の再注入
    panelSession.ts         パネルと Webview の間のポートと選択状態
    targetDiscovery.ts      対象ファイル／ディレクトリの選択とツリー構築
    exportFlows.ts          WAV / PNG / CSV の書き出し
    soundFiles.ts           Python が作る音（帯域の再生、WAV の書き出し）の一時ファイル。長い音は base64 の 1 行では Node が読めない
    calibrationStore.ts     CalibrationStore: 校正プロファイルを workspaceState に保存（決まりは shared/calibration/）
    calibrationDialogs.ts   校正の質問を VS Code の QuickPick・入力欄・通知で出す
    calibrationPanelRuntime.ts CalibrationPanels: 前面パネルへの校正コマンド（configureCalibration）
    folderStore.ts          フォルダ単位のスキャン索引・セッションの保存
    pythonEnvironment.ts    Python 実行環境の検出と依存パッケージの確認
    pythonBackendServer.ts  解析要求用の永続 Python 子プロセス
    backendIpc.ts           NDJSON IPC の要求管理と診断
    analysisRequestError.ts 解析要求の失敗の型
  shared/
    analysis/
      analysisTypes.ts      共有型定義
    calibration/
      calibrationStore.ts   CalibrationProfileStore: 校正プロファイル・revision・変更通知・入力の質問（両 host 共通）
      calibrateAll.ts       まとめて校正
      calibrationDialogs.ts CalibrationDialogs: 質問の出し方として host が渡すもの
    utils/
      audioTarget.ts        Webview メッセージ判定・音声拡張子判定
      directorySelection.ts ディレクトリ選択の純粋関数
      webviewEscaping.ts    Webview 埋め込み文字列のエスケープ
  webview/
    panels/
      ComparisonPanel.ts    単一ファイル表示と比較表示の Webview UI
    charts/                 図の宣言（どの答えを、どの段に）
    figure/                 Figure（図の部品）
    screens/                図を載せる画面
  test/
    *.test.ts               node:test の単体テスト（npm run verify）
    uiSmoke/                Playwright Chromium のスモークテスト（npm run test:ui）
    fixtures/, helpers/     テスト用データと共通ヘルパー
  e2e/
    suite/index.ts          VS Code E2E スモークテスト
python-backend/
  backend_server.py         入口：拡張機能の常駐 NDJSON サーバー
  browser_service.py        入口：ブラウザ版（Pyodide）のサービス
  transport/                通信の形と入口の振り分け
    protocol_schema.py        プロトコルの定義（TypeScript の型はここから生成）
    command_dispatch.py       コマンドの入力検証と dispatch
    figure_answers.py         取り置いた答えを図のサービスに渡す
  figures/                  図のサービス（答えから 1 枚の絵を作る。間引きは thinning.py だけ）
  services/                 走査、解析、取り置いた答え、Recipe
    analysis_service.py       解析コマンドの実装
    scan_service.py           scan: 1 ファイルの区間に Recipe の 1 つの手順をかけ、その値を図のために持つ
    analysis_engine.py        音声 frame と STFT のキャッシュ
    analyzer.py               frame から録音の要約を生成（チャンネルのピークも）
    timeline.py               共通の時間軸。オフセットは Frame の source_time_offset（wandas）が運び、ここは wandas に無い分だけ（重なる範囲、列の刻みのそろえ方）
    stage_combine.py          手順の結果を全解像度のまま取り置く
    tracks_answers.py         Tracks の図のために取り置く答えの鍵
  frames/                   wandas の Frame の読み方
    stage_view.py             Frame を読む 1 か所（read_frame）と、手順の結果の説明（describe）
    level_identity.py         レベルが比べられるか（単位・基準値・基準の名前）
    analysis_spec.py          scan と図が共有する固定値（版付き。端の保護、スペクトルの下限、無音の床）
dist/webview/               compile による生成物
  comparisonRuntime.js      比較ビューの runtime バンドル
media/
  debug/
    sine-440.wav            デバッグ用の単一音声ファイル
    (複数 wav)              マルチトラックテスト用
docs/
  architecture.md           本資料
  developer-guide(.ja).md   開発手順
```

## 依存関係

### TypeScript / VS Code 側

- VS Code Extension API
- Node.js `child_process`
- Node.js `path`

### Python 側

- `wandas`: 音声読み込み、FFT、STFT などの信号処理
- `numpy`: チャンネル整形、可視化向け集約、データ圧縮

## 設定と実行境界

プロジェクト設定の主要な境界は以下です。

- `audioWandasAnalyzer.pythonCommand`: Python 実行コマンド
- `audioWandasAnalyzer.cacheMemoryMb`: 常駐 Python バックエンドの音声キャッシュ上限

この構成により、実行環境の違いは主に Python コマンド解決へ閉じ込められます。

## 例外処理方針

- リクエスト処理中の Python 例外は request ID 付きの error 応答として返す
- TypeScript 側は error 応答、起動失敗、タイムアウト、プロセス終了を対応する要求の失敗として扱う
- JSON 解析失敗も Extension Host で検出し、ユーザーへ通知する

この方針により、UI 層に Python 例外の詳細を持ち込まず、障害点を Extension Host で集約できる設計になっています。

## 拡張ポイント

将来的な拡張は主に次の 3 箇所に集約できます。

1. 解析の演算の追加
   数の答えを出す演算は wandas（無ければ wandas-extras）に足し、Recipe の手順として使う。処理部に計算を足さない（[plot-layers.md](plot-layers.md)）
2. 図の種類の追加
   図の宣言（`src/webview/charts/`）、図のサービス（`python-backend/figures/`）、Figure 部品（`src/webview/figure/`）の順に足す。手順は [figure-kinds-guide.md](figure-kinds-guide.md)
3. コマンド追加
   `src/extension/index.ts` で別の入力導線やバッチ解析導線を定義できる。現状でも単一ファイルとディレクトリの両方を受け付ける

## 現状の制約

- Webview は解析結果を一括注入する方式なので、超大規模データを段階読み込みする構成ではない
- 常駐 backend は要求ごとに処理し、継続的なストリーミング解析には未対応
- 入力フォーマットの取り扱いは現状 `wandas.read()` に依存しているため、README 上の拡張子一覧と実際のデコード対応範囲は Python ライブラリ側の能力に左右される

## 開発時の判断基準

- VS Code API に触れる変更は Extension Host に閉じ込める
- 数値処理や信号処理は Python 側へ寄せる
- UI 用のデータ圧縮はバックエンドで済ませ、Webview には描画に必要な粒度だけ渡す
- TypeScript と Python の境界変更時は、`AnalysisResult` と JSON 出力の整合性を最優先で確認する
