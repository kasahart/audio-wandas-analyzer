# 開発者ガイド

[English](./developer-guide.md) | **日本語**

このガイドは、このリポジトリに初めて入る開発者が、最短でセットアップして安全に変更できるようにするためのものです。

## 1. このプロジェクトは何か

WaveGaze Audio Analyzer は VS Code 拡張機能です。

- **TypeScript の extension host** がコマンド登録、ファイル選択、VS Code 連携、Webview メッセージ処理を担当します。
- **Python バックエンド** が `wandas` を使って重い音声解析を担当します。
- **Webview UI** が波形・スペクトログラム・パワースペクトルを表示する ComparisonPanel を描画します。

全体像の把握には次を参照してください。

- プロダクト概要・利用者向け説明: [`README.ja.md`](../README.ja.md)
- アーキテクチャ詳細: [`docs/architecture.md`](./architecture.md)
- リポジトリのガードレールと標準コマンド: [`AGENTS.md`](../AGENTS.md)

## 2. 対応する開発環境

- **Node.js**: 22
- **Python**: 3.11。アプリは 3.10 でも動きますが、正式な対応ではありません。ruff と pyright が 3.10 で検査し（`pyproject.toml`）、CI の `python-3-10` が Python のテストを 3.10 で動かします。やめるときは、先にメンテナーに確かめてください。
- **推奨環境**: このリポジトリの devcontainer

初回セットアップ:

```bash
npm install
python -m venv .venv
source .venv/bin/activate
pip install -c python-backend/constraints.txt -e ".[dev]"
```

## 3. 日常の開発フロー

通常のループは次のとおりです。

1. `src/` または `python-backend/` を編集する
2. 途中では影響範囲に応じた最小限のチェックを回す
3. 最後に `npm run verify` を通す
4. Webview の実行時挙動に関わる変更なら `npm run test:ui` も回す

標準コマンド:

```bash
npm run compile
npm test
npm run verify
npm run test:ui
npm run verify:e2e
```

通常開発の完了条件は `npm run verify` です。TypeScript ビルド、Webview の静的チェック、ユニットテスト、Ruff、Pytest がここに含まれます。

## 4. よくある変更ごとの編集先

| 作業内容 | 主なファイル |
| --- | --- |
| コマンド登録 / VS Code 連携 | `src/extension/extensionContributions.ts`（コマンド・メニュー）、`src/extension/index.ts`（起動と結線） |
| ComparisonPanel の外枠 / HTML コンテナ | `src/webview/panels/ComparisonPanel.ts` |
| Webview の操作ロジック | `src/webview/runtime/` |
| 図を描く | `src/webview/figure/figure.ts`、`src/webview/charts/`、`python-backend/figures/` |
| 共有データ契約 | `python-backend/transport/protocol_schema.py`（`src/shared/protocol/generated/` に生成）、`src/shared/analysis/analysisTypes.ts` |
| 全体解析バックエンド | `python-backend/services/analyzer.py` |
| 描く点の間引き | `python-backend/figures/thinning.py` |
| Tracks の図のために取り置く答え | `python-backend/services/analysis_service.py`、`python-backend/services/tracks_answers.py` |
| TypeScript ユニットテスト | `src/test/` |
| Webview ブラウザスモークテスト | `src/test/uiSmoke/` |
| VS Code E2E | `src/e2e/` |

## 5. ブラウザプレビューと UI 作業

Webview 作業では、毎回フルの extension host を起動しなくても進められることが多いです。

VS Code タスク:

- **Preview ComparisonPanel (Results)**
- **Preview ComparisonPanel (Selection)**

これらは `dist/tools/openComparisonPreview.js` からスタンドアロンのブラウザプレビューを生成します。

次のようなときに使います。

- ComparisonPanel のレイアウトや操作を変更するとき
- VS Code 外で素早く再現したいとき
- プレビュー専用の挙動を確認したいとき

波形やグラフの動きを見るなら **results** プレビュー、ファイル選択状態を見るなら **selection** プレビューを使ってください。

### 静的ブラウザー版のビルド

開発用依存関係をインストールした後、ブラウザー用ランタイムを準備してアプリをビルドします。

```bash
npm run prepare:browser
npm run build:browser
python3 -m http.server 8080 --directory browser-dist
```

`http://localhost:8080` を HTTP 経由で開いてください。ランタイムの準備ではハッシュ固定のアセットとライセンス表記を取得し、`runtime/lock.json` からライセンスの一覧ページを作ります。wheel が持つライセンス文は自動で見つかります。wheel や Pyodide の中に組み込まれたライブラリは、`runtime/lock.json` の `notices` に項目を、`runtime/licenses/` に本文を足してください。ビルドでは相対 URL を使った `browser-dist/` を生成します。

準備後に `AWA_VERIFY_BROWSER=1 npm run verify` を実行すると、ブラウザー用アセットの整合性と native / Worker 間の数値一致も検証します。Chromium の UI テストは `npm run test:ui`、VS Code extension host のテストは `npm run verify:e2e` を使用します。

[CI](../.github/workflows/ci.yml) の `first start` は、パッケージ済みの拡張機能とその日のパッケージを、初めての人と同じように何もない所へ入れて試します（`src/e2e/runFirstStart.ts`：Python がない、ボタン 1 つ、フォルダを選ぶ、通信がない）。毎週、手動、版を公開する前に動きます。Python やパッケージの新しい版が、こちらの変更なしに初めての人を止めることがあるためです。

[Pages workflow](../.github/workflows/pages.yml) は PR をビルドし、main の CI が成功したコミットを公開します。公開対象は、公開ランタイムとライセンス表記を含む `browser-dist/` のみです。共通ホスト契約とランタイムの管理は [architecture.md](./architecture.md) を参照してください。

## 6. リポジトリ上の重要ルール

- `dist/` の生成物は **編集しない**
- `node_modules/`, `.venv/`, `.vscode-test/`, `.worktrees/` のような vendored / 環境ローカルな場所は **編集しない**
- 新規ファイルを増やす前に、既存ファイルの編集で済まないかを考える
- TypeScript は strict を維持し、外部境界以外で安易に `any` を入れない
- Python の整形・Lint は Ruff を使う
- 挙動変更は場当たり的な確認ではなく、既存のテスト層で担保する

## 7. Webview 周りの注意点

- どの図も、1 つの部品 Figure（`src/webview/figure/figure.ts`）が、図のサービス（`python-backend/figures/`）の絵から描きます。
- `npm run compile` で `scripts/build-webview.js` が走り、`dist/webview/comparisonRuntime.js` が再生成されます。
- ユーザー向け GUI アクションを追加・変更したら、`src/shared/gui/guiTriggerabilityInventory.ts` の在庫定義と対応する回帰カバレッジも合わせて更新します。
- 実ブラウザでしか出ない不具合は、jsdom だけに頼らず `npm run test:ui` を使って確認します。

## 8. Python / バックエンドのメモ

- DSP ロジックを作り直す前に、`python-backend/services/` (`analyzer.py`, `analysis_service.py`, `analysis_engine.py`) の既存の `wandas` ベース実装を優先してください。
- Python テストは `python-backend/test_*.py` としてモジュールの近くにあります。
- extension host とバックエンドの境界は、子プロセスの標準入出力を使う JSON 通信です。境界は小さく、明示的に保ちます。

## 9. PR を出す前

次を確認してください。

1. `npm run verify`
2. Webview の実行時挙動に関わる変更なら `npm run test:ui`
3. extension host 全体の導線に関わる変更なら `npm run verify:e2e`
4. 生成物や read-only 扱いの場所を変更していないこと
5. 挙動やワークフローが変わったならドキュメントも更新したこと（画面の言葉や操作が変わったら [通しシナリオ](./e2e-scenarios.ja.md) の手順と期待も）

## 10. 版を公開する

版は、短い間だけ使う枝 `release/vX.Y.Z` から公開します。その間も `main` への合併は続けます。`develop` の枝はありません。

**`main` にあるものを版にするとき**

1. `package.json` と `package-lock.json` の版を上げ、[CHANGELOG.md](../CHANGELOG.md) の **Unreleased** をその版の見出しに変える PR を `main` に合併します。そのあとの PR は、新しい **Unreleased** を作ります。
2. その合併コミットから `release/vX.Y.Z` を作ります。
3. その枝を確かめます。Actions > CI > Run workflow をその枝で動かし（macOS も含みます）、[通しシナリオ](./e2e-scenarios.ja.md) を本物の VS Code で行って結果を記録します。機能ごとの細かい手動確認は [手動確認の手順](./manual-check.ja.md) にあります。[初見の確認](./first-use-check/README.md) も行います。WaveGaze を知らない AI エージェントに、違いの分かっている録音 2 本を比べてもらうものです。
4. この版で直すものが見つかったら、先に `main` で直し、CHANGELOG の行はこの版の見出しの下に書きます。次に、そのコミットを `git cherry-pick -x` で公開用の枝へ移す PR を出し、触ったところを確かめ直します。ほかの変更は入れません。
5. 公開が決まったら、公開用の枝の先端に `vX.Y.Z` のタグを打ちます。タグを打つと GitHub と Marketplace に公開されるので、試しに打ってはいけません。
6. [リリースの workflow](../.github/workflows/release.yml) が緑になったら、枝を消します。コミットはタグに残ります。

**公開済みの版を急いで直すとき**（`main` に、まだ出せない変更があるとき）: `main` で直し、公開済みの版のタグから `release/vX.Y.Z` を作ります。その枝への PR で、直しと、新しい版の番号と CHANGELOG の節を入れ、手順 5 へ進みます。公開したら CHANGELOG の節を `main` にも入れ、その行を **Unreleased** から外します。版の番号も、`main` のほうが進んでいなければ合わせます。

タグが `release/vX.Y.Z` の先端にないとき、またはそこの `package.json` の版が違うときは、何も作らないうちに workflow が止まります（`scripts/check-release-tag.mjs`）。タグで動くのはそのコミットにある workflow なので、v0.4.1 以前のタグから作った枝にはこの検査がありません。検査を足したコミット（#1328）も一緒に移します。

## 11. どこから読めばよいか迷ったら

次の順で見るのがおすすめです。

1. [`README.ja.md`](../README.ja.md) でプロダクトと利用者向け導線を把握する
2. [`AGENTS.md`](../AGENTS.md) でリポジトリのルールと標準コマンドを把握する
3. [`docs/architecture.md`](./architecture.md) で責務分割を把握する
4. そのうえで、セクション 4 の対象ファイルを見る
