# WaveGaze Audio Analyzer

[English](https://github.com/kasahart/audio-wandas-analyzer/blob/main/README.md) | **日本語**

**違って聞こえる録音を見つけて、どこが違うかを確かめる。** 騒音・振動の検査、開発、保全で録音を比べる技術者向けの、無料のブラウザーアプリと VS Code 拡張です。同じ時間軸で聴いて見比べ、スペクトルなどの解析結果を重ねて、違いが出る時刻と周波数を確かめられます。

**[▶ ブラウザーで試す](https://kasahart.github.io/audio-wandas-analyzer/)**：サンプルのセットを選ぶだけ（最初は **はじめて**）。ファイルもインストールも要りません。音声は端末の外に出ません。長い録音や校正には [VS Code 拡張](https://marketplace.visualstudio.com/items?itemName=audio-wandas-analyzer.audio-wandas-analyzer) を使います。

![サンプル「検査」の 12 台をスペクトログラムのタイルで同じ色の範囲に並べ、fan-09 のカチカチと fan-04 のうなりが目立つ → 比較解析で CSV のスコアが一番高い fan-09 を正常な fan-01 と重ね、3.5 kHz 付近の余分な山を囲んで拡大](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-hero.ja.gif)

*デモは同梱の合成サンプルです。異常スコアは、手元の検査システムから出したものと同じように CSV で渡しています。サンプルは、やりたいこと別のセットです：はじめて（ふつうのファンとうなるファン）、検査（ファン 12 台と異常スコアの CSV。4 台に不具合：うなり、アンバランス、カチカチ音、こすれ）、開発（ギアボックスの回転上昇）、振動試験（加振器の入力と応答）、VS Code 版の **サンプルを開く** だけの保全（校正器の音と 1 台のファンの 4 か月分、推移で見る）。自分の録音で同じことをするには、[揃え方](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.ja.md) を見てください。*

## 使い方

1. **開く**：ファイルかフォルダごと開きます。全ファイルが表に並び、☐ でトラックに出します。
2. **聴いて見る**：トラックごとに波形とその下のスペクトログラムを同じ時間軸で表示し、さらにその下にカーソル位置のスペクトル。再生・ループ・時間ずらしで揃えます。
3. **比べる**：基準と、比べる録音を 3 本まで選びます（キー `0`〜`3`）。結果は役割ごとの色で重ねて描かれます（基準は青、比較は黄・紫・マゼンタ）。
4. **手順で解析する**：手順バーは [wandas](https://github.com/kasahart/wandas) のメソッドチェーンです（例：*入力 → ハイパス 20 Hz → 平均スペクトル*）。**＋** で wandas の処理を好きな位置に足し、手順を押すとその段の結果を全録音で見られます。
5. **持ち出す**：PNG・CSV・WAV・Markdown / Notebook のレポートを書き出し、手順は wandas だけで実行できる `.recipe.json` として保存できます。

**トラック**：好きな瞬間のスペクトルを見て、ピークの倍音を確かめる。

![トラック: 歯車の回転上昇を波形とスペクトログラムで表示し、回転とともに次数の線が上がる → 時刻をクリックすると下にその瞬間のスペクトル → 500 Hz のピークを押すと 1×〜10× の線が引かれ、次数の山とそろう](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-tracks.ja.gif)

**手順バー**：同じ解析を全部の録音にかけ、段ごとの結果を見比べる。

![手順バー: 入力 → ハイパス 20 Hz → 平均スペクトル。＋ で A 特性を差し込むと、その段で全部の録音の重み付け後の波形が見え、後ろの平均スペクトルも計算し直される](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-steps.ja.gif)

## ほかにも

- **大量のファイル**：表にファイルごとの長さ・サンプルレート・校正の有無を出して並べ替え・絞り込み・群分け。属性 CSV（異常スコアや条件など）を読み込んで候補を絞れます。比べる録音を選ぶまで、解析は走りません。
- **基準トラック**：基準から他のトラックへの伝達関数とコヒーレンス。
- **ピークと高調波**：カーソル位置のスペクトルにピークの印が付き、クリックするとその整数倍（1×〜10×）に線を引きます。
- **帯域だけを聞く**：カーソル位置のスペクトルを Alt+ドラッグすると、▶ がその周波数の帯だけを再生します（音は wandas で作ります）。
- **校正**：Pa、m/s²、V に換算し、dB SPL などで表示（VS Code 版）。**まとめて校正** で、表に出ている録音のチャンネルに同じ校正を一度に入れられます（ファイルの中に校正を持つ `.wdf` はそのままです）。
- **タイル**：**表 | タイル** で、一覧の録音を同じ色の範囲の小さなスペクトログラムで並べ、目で違うものを見つけてそのまま聴けます。
- **推移**（VS Code 版）：日時を名前に入れた録音のフォルダ（1 台の機械を毎朝録ったものなど）を、何か月にもわたるレベルの線（LAeq と LZeq、チャンネルごとに 1 本）と、その下の 1/3 オクターブ帯域レベルのヒートマップで見せます。[長い期間の変化を見る](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.ja.md#5-長い期間の変化を見るサンプル保全vs-code-版) を見てください。
- **● 録音**：マイクから録って 32 bit float の WAV に保存し、トラックに出します。
- **同梱レシピ**：ラウドネス、ラフネスなど。
- **形式**：WAV、FLAC、OGG、OGA、Opus、MP3、AIFF、AIF、AU、SND、CAF、W64、RF64、CSV（1 列目が時刻）。再生は WAV、FLAC、OGG、OGA、Opus、MP3。VS Code 版は wandas の `.wdf`（時間信号）も、保存されている校正ごと開けます（`pip install "wandas[io]"` が必要）。
- 表示は VS Code やブラウザーの言語に合わせて日本語 / 英語。キー操作は **? ヘルプ** から。

**[▶ ブラウザーでサンプルを試す](https://kasahart.github.io/audio-wandas-analyzer/)**：**はじめて** を選ぶと、ふつうのファンとうなるファンを比べられます。

## ブラウザー版と VS Code 版

| | ブラウザー版 | VS Code 版 |
| --- | --- | --- |
| 準備 | 不要（ページを開くだけ） | Python 3.11+ |
| ファイル | 短いファイル（[ブラウザー版の制限](#ブラウザー版の制限)） | 大きく長いファイル |
| 校正 | 未対応 | 対応 |
| 何か月もの推移 | 未対応 | 対応 |
| レシピ | 同梱レシピと手元の `.recipe.json`。ブラウザーにない Python パッケージを使う処理は実行できません | Python 環境で動くものすべて |

## VS Code で始める

1. [Python 3.11+](https://www.python.org/downloads/) とこの拡張機能を入れます。
2. エクスプローラで音声ファイルかフォルダを右クリックし、**Audio Analyzer で解析** を選びます。
3. Python パッケージが足りないときは **.venv を作成してインストール** を選ぶと、ワークスペースに仮想環境を作ってインストールします。

このボタンが出ないとき（信頼していないワークスペースや、`.venv` がすでにあるとき）や自分の環境を使うときは、次のパッケージを入れてから **Audio Analyzer: Python 環境を選択** で選びます。

```bash
pip install "wandas[psychoacoustic,effects]>=0.15.0,<0.16.0" "numpy>=2.0.2" "scipy>=1.13" "soundfile>=0.12"
```

マイクからの録音（フォルダ表示の **● 録音**）には、解析には要らない `sounddevice` も必要です。**● 録音** がインストールを案内します（`pip install sounddevice` でも可）。Ubuntu では PortAudio ライブラリをシステムから入れます：`sudo apt install libportaudio2`。Remote-SSH・WSL・開発コンテナーで開いたウィンドウでは拡張機能がそのマシンで動くので、**● 録音** はそのマシンのマイクで録音します（押したときに表示します）。

アクティビティバーの **Audio Analyzer** ビュー（ドロップも可）や、コマンド **Audio Analyzer: ファイル・フォルダを解析** からも開けます。

## リファレンス

### 設定

| 設定キー | 既定値 | 説明 |
| --- | --- | --- |
| `audioWandasAnalyzer.pythonCommand` | 未設定 | バックエンドに使う Python 環境フォルダまたは実行ファイル。未設定なら Python 拡張の環境、次に `VIRTUAL_ENV`、なければ `py -3`, `python`（Windows）または `python3`, `python`（その他）のうち最初に起動できたもの |
| `audioWandasAnalyzer.cacheMemoryMb` | `1024` | 読み込んだ音声のキャッシュに使うメモリの上限（MB） |

信頼していないワークスペースでは機能を限定して動きます。解析はできますが、`audioWandasAnalyzer.pythonCommand` と `audioWandasAnalyzer.debugFilePath` はユーザー設定の値だけを読むため、フォルダの `.vscode/settings.json` から起動するプログラムを選ぶことはできません。音声をローカルのファイルシステムから読むため、仮想ワークスペース（ブラウザーで開いた GitHub リポジトリなど）には対応していません。

フォルダの一覧では、隠しフォルダ（`.git`、`.venv` など）、`node_modules`、フォルダへのシンボリックリンクを読み飛ばし、50,000 項目で打ち切ります。残りはサブフォルダを開いてください。

### トラブルシューティング

- **Python インタープリターを起動できない / 見つからない:** メッセージに試したインタープリターと失敗の理由が並びます。パッケージを入れた環境を選ぶか、`audioWandasAnalyzer.pythonCommand` を設定してください。
- **解析に失敗する:** **Output: WaveGaze Audio Analyzer** で Python 側のエラーを確認してください。
- **ファイルが読み込めない:** 上の形式か確認してください。M4A は非対応です。
- **大きなファイルが重い:** 波形は表示範囲だけを取得します。スペクトログラムは FFT 長やオーバーラップを小さくしてください。

### ブラウザー版の制限

音声は端末の中で解析され、送信されません。表示設定は次回も残りますが、ファイル・カーソル・時間ずらしは残らないため、再読み込み後はファイルを選び直してください。

<!-- browser-limits:start (generated by scripts/check-single-sources.mjs --write) -->
| 制限 | ブラウザー版 |
| --- | --- |
| 形式 | WAV、FLAC、OGG、OGA、Opus、MP3、AIFF、AU、SND、CAF、W64、RF64、CSV |
| 1 ファイル | 80 MiB まで（動作を確かめたのはモノラルとステレオ） |
| サンプリング周波数 | 1–96 kHz |
| 比較 | 最大 8 トラック、入力ファイルの合計 256 MiB・48 kHz ステレオで合計約 17 分まで |
| WAV 出力 | 校正を適用しない PCM16 音声、合計 32 MiB まで |
<!-- browser-limits:end -->

マウス操作をすべて使うにはデスクトップのブラウザーを使ってください。書き出した Notebook は音声をファイル名で参照するので、Notebook の横に音声のコピーを置いてください。

## リンク

*WaveGaze Audio Analyzer の旧名は Audio Wandas Analyzer です。拡張機能はそのままで、用途が伝わる名前に変えました (読み: ウェーブゲイズ)。*

- [Issue・機能要望](https://github.com/kasahart/audio-wandas-analyzer/issues)
- [wandas](https://github.com/kasahart/wandas)：すべての手順を動かしている信号解析ライブラリ
