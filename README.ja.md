# WaveGaze Audio Analyzer

[English](https://github.com/kasahart/audio-wandas-analyzer/blob/main/README.md) | **日本語**

**2 つの録音の、どこがどれだけ違うか。ブラウザーで聴いて確かめ、根拠ごと渡せます。**

録音を比べて、違いを人に説明する人のためのツールです。音や振動の録音をフォルダごと開くと、全部が絵で並びます。気になる 1 本を選んで基準と重ね、図で違いを探します。差が最大の点は、ボタン 1 つで両方の値と差（dB）を読めます。その帯だけを聴き比べて納得したら、図、数値、条件をまとめて書き出せます。

**[▶ ブラウザーで試す](https://kasahart.github.io/audio-wandas-analyzer/)**：サンプル付き、無料、インストール不要。音声は端末の外に出ません。長い録音や、録音が増え続けるフォルダには、[VS Code 拡張](https://marketplace.visualstudio.com/items?itemName=audio-wandas-analyzer.audio-wandas-analyzer) があります。

![サンプル「検査」の 12 台をスペクトログラムのタイルで同じ色の範囲に並べ、fan-09 のカチカチと fan-04 のうなりが見える → fan-09 のタイルを押すと鳴り、基準の fan-01 と比べる相手になる → 上のボタンの列で「重ねる」へ移ると、何と何の比較かが図の上に出る → 「差が最大の点を読む」を押すと 3.5 kHz に印が付き、両方の値と差 25.8 dB が出る → 2 本のスペクトログラムを重ねた図では、違いのある 3.5 kHz 付近だけ色が残る](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-hero.ja.gif)

*合成したファンの音 12 本を絵で見比べ、「3.5 kHz で 25.8 dB」という数値にたどり着くまで。校正していない録音なので、録音の感度に違いがあれば、それも差に入ります。*

## できること

### 見えている所を、そのまま聴く

スペクトログラムの上をドラッグして枠を置くと、横の幅をくり返し、縦の幅の帯だけが鳴ります。逆に、その帯 **以外** を聴くこともできます。ピークを押すと、その整数倍の位置に線が引かれ、ほかのどの山が重なるかを確かめられます。

![並べる: 歯車の回転上昇を波形とスペクトログラムで表示し、回転とともに次数の線が上がる → 下のスペクトルの 500 Hz のピークを押すと 1×〜10× の線が引かれ、次数の山とそろう → 時刻をクリックするとそこから鳴る → ドラッグで置いた枠の横幅をくり返し、縦の幅の帯だけを鳴らす → 下のバーの「以外」で、その帯を消した残りを鳴らす](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-tracks.ja.gif)

### 差の大きさを、録り直しのばらつきと並べて見る

設計案ごと、条件ごと、日ごとに何本か録ったなら、フォルダ、ファイル名、CSV の列で組に分けられます。組の平均を太い線で、1 本ずつを細い線で描き、平均の差を 95 % 区間付きで示します。

![「重ねる」で 3 つの設計案を 3 本ずつ比べた図。太い線が A・B・C それぞれの平均、細い線が 1 本ずつの録音。B は 500 Hz 付近で下がり、C は 2 kHz 付近で上がる。下の図では、B と A の差が 500 Hz 付近で約 −6 dB になり、そこでは 95 % 区間が 0 を含まない。ほかの周波数では 0 の近くにある](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-groups.ja.png)

*サンプル **設計案**：B は、A より 500 Hz 付近を 6 dB 低く作り、ほかは同じにしてあります。*

### 違いを、根拠ごと渡す

**この結果を書き出す** を押すと、1 つのフォルダができます。最初のページには、あなたや AI が書いた気づき、図、比べた録音、区間、手順、校正したかどうかが載ります。ふつうのブラウザーで開けるので、受け取る人に WaveGaze は要りません。図の線のすべての値の CSV と、スクリプトや AI が読める条件のファイルも入ります。同じ値を録音から計算し直して、合うかを表示する小さなプログラム（`recompute.py`）も入るので、受け取った人は Python と wandas だけで確かめられます。録音そのものは入りません。

![書き出したフォルダの最初のページ。見出しは「fan-01.wav と fan-09.wav の比較」。その下に、未校正という注意、解析者が書いた気づき（3.5 kHz 付近に 0.25 秒おきのカチカチ）、平均スペクトルの図、比べた録音の表、区間・手順・校正の説明が続く](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-report.ja.png)

### 決めた手順を、Python で続ける

フィルタを足し、スペクトルの上で曲線をドラッグすると、全部の録音が計算し直されます。手順は 1 段ずつ見えていて、どの段の結果も確かめられます。

![手順バー: 入力 → 平均スペクトル。＋ でハイパスフィルタを平均スペクトルの前に足す → 設定から、フィルタの曲線をスペクトルに重ね、20 Hz から 2 kHz までドラッグすると、平均スペクトルが計算し直される → フィルタの段を押すと、フィルタ後の波形が録音ごとに重なり、fan-09 のカチカチが見える](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-steps.ja.gif)

手順の計算は、Python ライブラリの [wandas](https://github.com/kasahart/wandas) が行います。画面で決めた手順をレシピとして保存すれば、同じ手順が WaveGaze なしで動きます。Notebook の中でも、フォルダいっぱいのファイルにも使えます。

```python
import wandas as wd
from wandas.pipeline import RecipePlan

spectrum = RecipePlan.load("my-analysis.recipe.json").apply(wd.read("fan-09.wav"))
```

### ほかにも

- **同じ機械や場所を、何か月も追う**：日時の付いた録音のフォルダから、レベルと 1/3 オクターブ帯域の移り変わりを描きます。
- **入力と応答を測る**：チャンネルや録音のあいだの伝達関数とコヒーレンス。
- **実際の単位で読む**：Pa、m/s²、V に校正し、dB SPL などで表示します。
- **気づきを書く、プログラムやほかの人の気づきを確かめる**：自分の言葉で、名前を添えて残せます。ほかの人のものは 1 件ずつ比較が開き、採用するかどうかの判断を残せます（[書き方](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.ja.md#気づきを書くプログラムや同僚の気づきを-1-件ずつ見る)）。

操作ごとの説明は [使い方](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/user-guide.ja.md) にあります。

## サンプルを選んで試す

どれも合成した音です。何を入れたかが分かっているので、見つけられたかを答え合わせできます。名前を押すと、そのサンプルがブラウザーで開きます。リンクは変わらないので、記事にも貼れます。

| サンプル | 試せること |
| --- | --- |
| **[検査](https://kasahart.github.io/audio-wandas-analyzer/?sample=inspect)**（最初はここから） | ファン 12 台のうち 4 台に音を足してあります。絵で見つけ、聴いて、比べて、書き出すまで、次にすることが上の 1 行に出ます |
| **[はじめて](https://kasahart.github.io/audio-wandas-analyzer/?sample=start)** | ファンの音 2 本。片方に足した高い音を、聴いて見る |
| **[設計案](https://kasahart.github.io/audio-wandas-analyzer/?sample=designs)** | A・B・C を 3 本ずつ、平均で比べる |
| **[開発](https://kasahart.github.io/audio-wandas-analyzer/?sample=run-up)** | 加速する歯車箱。回転とともに上がる音と、共振を見る |
| **[振動試験](https://kasahart.github.io/audio-wandas-analyzer/?sample=shaker)** | 加振器の入力と応答から、伝達関数とコヒーレンスを見る |
| **保全**（VS Code 版） | 1 台のファンの 4 か月分と校正器。校正と推移を試す |

**[▶ ブラウザーでサンプルを開く](https://kasahart.github.io/audio-wandas-analyzer/)**。自分の録音で試すときは、[録り方と名前の付け方](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.ja.md) をどうぞ。

## ブラウザー版と VS Code 版

| | ブラウザー版 | VS Code 版 |
| --- | --- | --- |
| 準備 | 不要（ページを開くだけ） | Python 3.11+（3.10 でも動きますが、正式な対応ではありません） |
| ファイル | [ブラウザー版の制限](#ブラウザー版の制限) まで | 大きく長いファイル |
| 校正 | 対応（このブラウザーに保存） | 対応（ワークスペースに保存） |
| 何か月もの推移 | 対応。録音は 1 本ずつ読み、増えた録音はフォルダを開き直すと見つける | 対応。何本かを同時に読み、増えた録音は開いたままで見つける |
| レシピ | 同梱レシピと手元の `.recipe.json`。ブラウザーにない Python パッケージを使う処理は実行できません | Python 環境で動くものすべて |

**形式**：WAV、FLAC、OGG、OGA、Opus、MP3、AIFF、AIF、AU、SND、CAF、W64、RF64、CSV（M4A は非対応）。再生できる形式と CSV の書き方は [使い方](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/user-guide.ja.md#そのほかの機能) にあります。表示は日本語と英語です。

## VS Code で始める

1. [Python 3.11+](https://www.python.org/downloads/) とこの拡張機能を入れます。Python 3.10 でも動きますが、正式な対応ではありません。一部のパッケージに、安全性の修正が届かなくなっているためです。
2. エクスプローラで音声ファイルかフォルダを右クリックし、**Audio Analyzer で解析** を選びます。
3. Python パッケージが足りないときは **環境を作る（約 570 MB）** を選びます。拡張機能の保存場所に Python の環境を 1 回だけ作り、どのフォルダでも使います。拡張機能を消しても残ります。要らなくなったら、`python-env` という名前のフォルダを消してください。場所は、この環境を選んでいる間、設定 `audioWandasAnalyzer.pythonCommand` に出ています。

ほかの環境は **Audio Analyzer: Python 環境を選択** で選べます。開いているフォルダに `.venv` を作ることも、自分の環境を使うこともできます。自分の環境には、先に次のパッケージを入れてください。

```bash
pip install "wandas[psychoacoustic,effects]>=0.19.0,<0.20.0" "numpy>=2.0.2" "scipy>=1.13" "soundfile>=0.12" --prefer-binary
```

マイクからの録音（フォルダ表示の **● 録音**）には、解析には要らない `sounddevice` も必要です。**● 録音** がインストールを案内します（`pip install sounddevice` でも可）。Ubuntu では PortAudio ライブラリをシステムから入れます：`sudo apt install libportaudio2`。Remote-SSH・WSL・開発コンテナーで開いたウィンドウでは拡張機能がそのマシンで動くので、**● 録音** はそのマシンのマイクで録音します（押したときに表示します）。

アクティビティバーの **Audio Analyzer** ビュー（ドロップも可）や、コマンド **Audio Analyzer: ファイル・フォルダを解析** からも開けます。

手元に音がなければ、合成のサンプルを試せます。インストールのあとに VS Code が開く **WaveGaze をはじめる**（あとからは VS Code の「ようこそ」ページ）か、同じビューの **サンプルを開く** を押し、セットと、書き込むフォルダを選びます。フォルダを開いたあとは、上の行の **＋ 追加** からも開けます。

## リファレンス

### 設定

| 設定キー | 既定値 | 説明 |
| --- | --- | --- |
| `audioWandasAnalyzer.pythonCommand` | 未設定 | バックエンドに使う Python 環境フォルダまたは実行ファイル。未設定なら Python 拡張の環境、次に `VIRTUAL_ENV`、なければ `py -3`, `python`（Windows）または `python3`, `python`（その他）のうち最初に起動できたもの |
| `audioWandasAnalyzer.cacheMemoryMb` | `1024` | 読み込んだ音声のキャッシュに使うメモリの上限（MB） |

信頼していないワークスペースでは機能を限定して動きます。解析はできますが、`audioWandasAnalyzer.pythonCommand` はユーザー設定の値だけを読むため、フォルダの `.vscode/settings.json` から起動するプログラムを選ぶことはできません。音声をローカルのファイルシステムから読むため、仮想ワークスペース（ブラウザーで開いた GitHub リポジトリなど）には対応していません。

フォルダの一覧では、隠しフォルダ（`.git`、`.venv` など）、`node_modules`、フォルダへのシンボリックリンクを読み飛ばし、50,000 項目で打ち切ります。残りはサブフォルダを開いてください。

### トラブルシューティング

- **Python が見つからない:** [Python 3.11 以降](https://www.python.org/downloads/)（64 ビット版）を入れ、VS Code を起動し直してから、録音をもう一度開いてください。入っているのに見つからないときは、コマンド **Audio Analyzer: Python 環境を選択** の **参照...** で、Python を入れたフォルダを選びます。試したものはメッセージに並びます。
- **パッケージを入れられない:** 理由が分かるとき（通信がない、ディスクの空きがない、その Python 用に配られていない）は、メッセージに出ます。直してから **もう一度** を押してください。
- **解析に失敗する:** **Output: WaveGaze Audio Analyzer** で Python 側のエラーを確認してください。
- **ファイルが読み込めない:** 上の形式か確認してください。M4A は非対応です。
- **大きなファイルが重い:** 波形は表示範囲だけを取得します。スペクトログラムは FFT 長やオーバーラップを小さくしてください。

### ブラウザー版の制限

音声は端末の中で解析され、送信されません。表示設定は次回も残りますが、ファイル・カーソル・時間ずらしは残らないため、再読み込み後はファイルを選び直してください。

<!-- browser-limits:start (generated by scripts/check-single-sources.mjs --write) -->
| 制限 | ブラウザー版 |
| --- | --- |
| 形式 | WAV、FLAC、OGG、OGA、Opus、MP3、AIFF、AU、SND、CAF、W64、RF64、CSV |
| 1 ファイル | WAV・RF64・W64・AIFF・FLAC は 2 GiB まで、CSV は 48 MiB まで。ほかの形式は全体を読むので、メモリに入る長さまで（48 kHz ステレオで約 30 分） |
| フィルタなど、録音全体にかける手順 | 48 kHz ステレオで約 20 分まで。より長い録音は区間を選ぶ |
| サンプリング周波数 | 1–96 kHz |
| 比較 | 最大 8 トラック |
| WAV 出力 | 校正を適用しない音声（16 bit のファイルは 16 bit PCM、ほかは 32 bit float）。パソコンの Chrome・Edge は選んだファイルへ直接書き、4 GiB まで。ほかのブラウザーはダウンロードで、合計 64 MiB まで |
<!-- browser-limits:end -->

長い WAV・RF64・W64・AIFF・FLAC（メモリ上のサンプルが 32 MiB を超えるもの。48 kHz ステレオで約 90 秒から）は、ファイルに置いたまま使います。メモリに持つのは波形の輪郭だけで、拡大・値の読み取り・再生のたびに必要な範囲をファイルから読みます。値は同じです。CSV・MP3・OGG・Opus・AU・CAF・`.wdf` は一部だけを読めないので、全体をメモリに持ちます。長い録音は WAV か FLAC が向いています。

マウス操作をすべて使うにはデスクトップのブラウザーを使ってください。書き出した Notebook は音声をファイル名で参照するので、Notebook の横に音声のコピーを置いてください。

ブラウザー版は Pyodide と Python のパッケージを一緒に配布しています。[それぞれのライセンスとソース](https://kasahart.github.io/audio-wandas-analyzer/runtime/licenses/)。

## リンク

*WaveGaze Audio Analyzer の旧名は Audio Wandas Analyzer です。拡張機能はそのままで、用途が伝わる名前に変えました (読み: ウェーブゲイズ)。*

- [Issue・機能要望](https://github.com/kasahart/audio-wandas-analyzer/issues)
- [wandas](https://github.com/kasahart/wandas)：すべての手順を動かしている信号解析ライブラリ
