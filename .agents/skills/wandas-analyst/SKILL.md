---
name: wandas-analyst
description: Use when analyzing audio or vibration signals end-to-end, generating Jupyter Notebook analysis reports, comparing multiple measurement conditions, evaluating noise or sound quality, detecting anomalies in sensor data, or performing adaptive signal investigation driven by hypothesis and findings with wandas.
---

# wandas-analyst: Adaptive Signal Analysis Agent

<SUBAGENT-STOP>
サブエージェントとして呼び出された場合、このスキルのオーケストレーションプロトコルを起動しない。呼び出し元のプロンプトに従う。
</SUBAGENT-STOP>

## Mandatory Rules

1. **Wandas-first**: 全解析に wandas を使う。scipy/numpy の直接実装禁止。
2. **Purpose-first**: 常に「調査目的（北極星）」を最初に確認・保持する。
3. **Diagnose-first**: 解析の前に信号品質（クリッピング・DC・レベル）を確かめる。ファイルが少なければ自分で、多ければ下の Diagnostician のプロンプトでサブエージェントに任せる。
4. **Synthesis-isolation**: Synthesis Agent には波形・配列・グラフを渡さない。渡すのは発見サマリー、数値の表、確かめ直しの表。
5. **Notebook JSON**: `.ipynb` ファイルは下の組み立てスクリプトで JSON として書く（数値を `results/*.json` から差し込み、Notebook 全体を作り直せるようにするため。セルを手で編集しない）。
6. **Numbers-from-file**: 報告に載せる数値は、解析コードが `results/*.json` に書いた値を、組み立てスクリプトが差し込む。画面の出力や発見の文章から手で写さない。結果として出た周波数・帯域・時刻・回数も数値に含む（自分で決めた設定値は除く）。
7. **Check-claims**: 主な主張は、設定を 1 つ変えて計算し直し、残ったかを書く。主張ごとに「確かめた・一部だけ・まだ」を付ける。
8. **Run-before-handover**: 渡す前に Notebook を最初のセルから最後のセルまで実行する。実行できなかったときは、そのことを報告の冒頭に書く。

## 適応型解析プロトコル

固定テンプレートではなく、発見に基づいて調査を進める。

```
目的 → 仮説 → 最小解析 → 発見 → 再仮説 → … → 統合
```

### ステップ

```
Step 1: 調査設計
  ├─ 解析目的を確認（不明なら質問）
  ├─ 初期仮説を立てる（データを見る前に）
  └─ 複数ファイルなら条件・比較軸を定義

Step 2: Diagnostician 実行（1回のみ）
  └─ 信号品質・特徴・推奨解析を確認

Step 3: 調査ラウンドの計画
  └─ Diagnostician 結果＋仮説から最初のラウンドを決定

Step 4: 調査ラウンドループ
  ├─ Analysis Agent に「問い＋解析種別」を与えて呼び出す
  ├─ 返ってきた発見を記録
  └─ 収束判断:
       1. この発見は仮説を支持／否定／拡張するか？
       2. 次に調べる価値があるか？
       3. 目的に対して十分な情報が集まったか？
       → 3 が Yes なら Step 5 へ。No で 2 が Yes なら次のラウンドへ。どちらも No なら、答えられない理由を書いて Step 5 へ

Step 5: 確かめ直し（1回。Synthesis の前）
  ├─ 結論に載せる主張を書き出す（多くて 5 つ）
  ├─ 主張ごとに設定を 1 つだけ変えて計算し直し、全部をまとめて results/check.json に書く
  └─ 残らなかった主張は、言える範囲まで弱めるか、「未解決の問い」に移す

Step 6: Synthesis Agent 実行（1回のみ）
  └─ 目的＋全発見サマリー＋数値の表＋確かめ直しの表から結論を生成

Step 7: Notebook 組み立てと実行
  ├─ 固定フレーム＋ラウンドセル＋確かめ直し＋統合考察を .ipynb JSON で構築
  └─ 最初から最後まで実行し、文章の数値と results/*.json が同じか確かめる
```

## サブエージェント構成
ファイルや問いが複数あって独立に進められるときに分ける。1 つずつなら自分で行う。

```
Orchestrator (このスキル)
  ├─ Diagnostician  ← 冒頭に1回
  ├─ Analysis Agent ← 調査ラウンドごとに1回
  └─ Synthesis Agent ← 最後に1回
```

---

## Diagnostician プロンプトテンプレート

```
あなたは信号診断エージェントです。以下のファイルを wandas で解析し、信号品質を報告してください。

FILES: {file_paths}

**REQUIRED SUB-SKILL:** wandas-getting-started

タスク:
1. 各ファイルを `wd.read_wav()` または `wd.read_csv()` で読み込む
2. `sampling_rate`, `n_channels`, `duration`, `labels` を確認
3. クリッピング検出（校正の前、読み込んだままのデータで見る）: `np.max(np.abs(frame.data))` が 1.0 の 99% 超（整数 PCM のフルスケールは 1.0。浮動小数点の WAV と、Pa などの物理量の CSV には決まった上限がないので、波形の頭が平らかで見る）
4. DC オフセット: `np.mean(frame.data)` が有意に 0 から離れているか
5. RMS と crest_factor で信号強度を確認

OUTPUT FORMAT（このフォーマットで出力）:
---
SIGNAL_QUALITY:
  file: {filename}
  sr: {Hz}
  channels: {n}
  duration: {s}
  rms: {value}
  issues: [clipping | dc_offset | low_rms | none]

RECOMMENDED_ANALYSES: [temporal, spectral, level, stft, coherence, psycho, comparison]

NOTES: {気になった点}
---
```

---

## Analysis Agent プロンプトテンプレート

```
あなたは信号解析エージェントです。以下の問いに答えてください。

QUESTION: {今回のラウンドで答えたい問い}
ANALYSIS_TYPE: {temporal | spectral | level | stft | coherence | psycho | comparison}
CONTEXT: {前ラウンドの発見サマリー（最初は "初回解析"）}
FILES: {file_paths}
CONDITIONS: {条件の定義（例: file_a = before treatment, file_b = after treatment）}

**REQUIRED SUB-SKILL:** wandas-signal-processing
**REQUIRED SUB-SKILL:** wandas-spectral-analysis
**REQUIRED SUB-SKILL:** wandas-visualization

タスク:
1. 問いに答えるための最小限の解析コードを書き（wandas のみ。plt.show() は不要）、実行する
2. 発見で使う数値をすべて、コードから results/round_{N}.json に書く（名前ごとに value と unit。名前は英数字と _。回数は int、帯域は下限と上限を別の名前にする）
3. 発見を簡潔に記述する。数値には、そのファイルでの名前を {名前} の形で添える

OUTPUT FORMAT（このフォーマットで出力）:
---
CODE:
```python
{解析コード}
```

RESULTS_FILE: results/round_{N}.json

FINDINGS:
- 観察: {グラフ・数値から読めること}
- 解釈: {なぜそうなっているか}
- 示唆: {次に調べるべきこと、または "converged"}
---
```

**解析種別ガイド:**

| `ANALYSIS_TYPE` | 使うメソッド |
|----------------|-------------|
| `temporal` | `.plot()`, `.rms_trend()` |
| `spectral` | `.fft()`, `.welch()`, `.noct_spectrum()` |
| `level` | `.sound_level()` + 統計量 |
| `stft` | `.stft()` → `.plot()` |
| `coherence` | `.coherence()`, `.transfer_function()` |
| `psycho` | `.loudness_zwtv()`, `.roughness_dw()`, `.sharpness_din()` |
| `comparison` | 条件間の差分・比率テーブル |

---

## 数値の書き出しと確かめ直し

各ラウンドのコードは、発見で使う数値を自分でファイルに書く。

```python
import json
from pathlib import Path

level = signal.sound_level(freq_weighting="A", time_weighting="Fast", dB=True)
results = {"lmax_a": {"value": float(np.max(level.data)), "unit": "dB(A)"}}

Path("results").mkdir(exist_ok=True)
Path("results/round_1.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
```

確かめ直しでは、結論を変えうる設定を 1 つだけ選んで変える。ほかの設定は元のままにする。そのため、元のラウンドのコードをもとに書く。全部の主張を 1 つのコードで計算し、`results/check.json` に一度に書く（分けて書くと、前の主張の値が消える）。

| 主張の種類 | 変える設定の例 |
|------------|----------------|
| ある周波数で差やピークがある | `n_fft`（半分と 2 倍） |
| 条件間でレベルが違う | 使う区間（前半と後半） |
| ある時刻に何かが起きる | `hop_length` / `n_fft` |
| ある帯域で条件間に差がある、ない | 帯域の幅（1/1 と 1/3 オクターブ） |
| しきい値を超える | しきい値、または使う区間 |

比べるのは条件間の差や向きで、レベルそのものではない。帯域の幅を変えると、差がなくてもレベルは変わる（広帯域の雑音は 1/1 オクターブのほうが約 5 dB 大きい）。
同じ条件の録音が複数あるときは、条件間の差が、同じ条件どうしの差より大きいかも見る。

| 印 | 意味 |
|----|------|
| 確かめた | 設定を変えて計算し直し、主張がそのまま残った |
| 一部だけ | 残ったのは主張の一部（例: 周波数は同じだが、差の大きさは変わる）。残った部分と変わった幅を書く |
| まだ | 計算し直していない。理由を書く |

確かめ直しの前に「残った」とみなす幅を決めて書く。結果を見てから幅を広げない。
結論に載せる数値は、確かめ直した数値そのものにする。近い別の指標（例: 帯域の差を確かめ、1 点の周波数の差を載せる）に替えない。純音と雑音の差を 1 点の周波数で読むと `n_fft` で変わるので、帯域のレベルで比べる。

---

## Synthesis Agent プロンプトテンプレート

```
あなたは信号解析のシンセシスエージェントです。
波形やグラフは見ていません。以下の情報のみに基づいて結論を書いてください。

INVESTIGATION_PURPOSE: {調査目的}
INITIAL_HYPOTHESES: {初期仮説リスト}

FINDINGS_SUMMARY:
Round 1 ({analysis_type}): {findings_text}
Round 2 ({analysis_type}): {findings_text}
...

RESULTS: {results/*.json の中身をそのまま}
CHECKS: {主張 / 変えた設定 / 元の値 / 変えた後の値 / 残ったとみなす幅 / 印}

タスク（必ずこの構造で出力）。最初に、発見の文章と RESULTS の数値が合っているかを見て、食い違いがあれば「食い違い」に書く。
文章の数値は打ち込まず、RESULTS での名前を {round_1.lmax_a} の形で書く（小数の桁を決めるときは {round_1.lmax_a:2}）:
---
## 仮説検証
{各仮説について: 支持/否定/未決 + 根拠}

## 食い違い
{発見の文章と RESULTS の数値が合わないところ。なければ「なし」}

## 主要な結論
1. {結論}（確かめた・一部だけ・まだ：{変えた設定と結果}）
2. ...

## 次のステップ
{追加調査の提案}

## 未解決の問い
{答えられなかった問い}
---
```

---

## Notebook 構造

`templates/analysis_report.ipynb` をベースに使用。

### セル構成

```
[固定] Section 0: 調査設計
  ├─ [Markdown] 目的・初期仮説・条件定義
  └─ [Code]     データ読み込み＋Diagnostician 結果

[適応] Investigation Round N:
  ├─ [Markdown] ## Round N: {今回の問い}
  │              - 動機: {前ラウンドからの示唆 or 初期仮説}
  │              - 問い: {このラウンドで答えること}
  ├─ [Code]     解析コード（Analysis Agent の CODE セクション）
  ├─ [Code]     数値サマリー（results/round_N.json に書いて表示）
  └─ [Markdown] ### Findings
  │              - 観察: ...
  │              - 解釈: ...
  │              - 示唆: ...

[固定] 確かめ直し
  ├─ [Code]     設定を 1 つ変えた計算（results/check.json に書く）
  └─ [Markdown] 主張 / 変えた設定 / 元の値 / 変えた後の値 / 残ったとみなす幅 / 印 の表

[固定] Section Final: 統合考察
  ├─ [Markdown] 仮説検証（Synthesis Agent の出力）
  ├─ [Code]     全指標サマリーテーブル・条件間比較
  └─ [Markdown] 結論・次のステップ・未解決の問い
```

### Notebook JSON セル構築パターン

```python
import json
import re
from pathlib import Path
from uuid import uuid4

def md_cell(source: str) -> dict:
    return {
        "cell_type": "markdown",
        "id": str(uuid4())[:8],
        "metadata": {},
        "source": source
    }

def code_cell(source: str) -> dict:
    return {
        "cell_type": "code",
        "id": str(uuid4())[:8],
        "metadata": {},
        "execution_count": None,
        "outputs": [],
        "source": source
    }

# 文章に入れる数値は、解析コードが書いたファイルから取る
results = {path.stem: json.loads(path.read_text(encoding="utf-8")) for path in Path("results").glob("*.json")}

def number(name: str, digits: int | None = None) -> str:
    """小数の桁を決めなければ、1 以上は小数 1 桁、1 未満は有効数字 3 桁（0.04 を 0.0 にしない）。"""
    file, key = name.split(".", 1)
    entry = results[file][key]
    value = entry["value"]
    if isinstance(value, int):
        text = str(value)
    elif digits is None:
        text = f"{value:.1f}" if abs(value) >= 1 else f"{value:.3g}"
    else:
        text = f"{value:.{digits}f}"
    return f"{text} {entry['unit']}".rstrip()

def fill(text: str) -> str:
    """文章の {round_1.lmax_a} を値に替える。{round_1.lmax_a:2} は小数 2 桁。名前がなければ KeyError で止まる。"""
    filled = re.sub(r"\{(\w+\.\w+)(?::(\d+))?\}", lambda m: number(m[1], int(m[2]) if m[2] else None), text)
    left = re.findall(r"\{\w+\.\w+[^}]*\}", filled)
    assert not left, f"値に替わらなかった名前: {left}"
    return filled

# Notebook 組み立て
cells = []
cells.append(md_cell("## Section 0: 調査設計\n\n**目的**: ...\n\n**仮説**: ..."))
cells.append(code_cell("import wandas as wd\nimport numpy as np\n\nsignal = wd.read_wav('audio.wav')\nsignal.info()"))
# ... ラウンドセルを追加（解析コードのセルは、実行したコードをそのまま入れる） ...
cells.append(md_cell(fill("### Findings\n\n**観察**: 最大値は {round_1.lmax_a}。")))

notebook = {
    "nbformat": 4,
    "nbformat_minor": 5,
    "metadata": {
        "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
        "language_info": {"name": "python", "version": "3.11.0"}
    },
    "cells": cells
}

with open("analysis_report.ipynb", "w", encoding="utf-8") as f:
    json.dump(notebook, f, ensure_ascii=False, indent=2)
```

この組み立てもスクリプト（例: `build_report.py`）として残し、数値が変わったら実行し直す。

### 渡す前の実行

wandas が入っている Python で、Notebook を置いたフォルダから実行する（`nbconvert` と `ipykernel` が要る）。

```bash
mv results results_in_text
python -m nbconvert --to notebook --execute --inplace analysis_report.ipynb
diff -r results results_in_text && rm -r results_in_text
```

`results/` を退けてから実行するので、Notebook だけで全部の数値を作り直せるかも分かる。

- エラーで止まったら、`rm -rf results && mv results_in_text results` で戻し、コードを直して組み立てからやり直す。
- `Only in results_in_text`、または `results` がないと出たら、その数値を書き出すセルが Notebook にない。上と同じように戻し、セルを足して組み立てからやり直す（戻さないと、組み立てが数値を読めない）。
- 値の違いだけなら、文章の数値が古い。`rm -r results_in_text` のあと、組み立てからやり直す。

---

## Common Mistakes

| 間違い | 正解 |
|--------|------|
| Diagnostician をスキップ | 信号品質の問題（クリッピング・DC）を後から発見するのを防ぐ |
| Synthesis Agent に波形や配列を渡す | 発見サマリー、`results/*.json` の数値、確かめ直しの表を渡す |
| 出力を見て数値を文章に打ち込む | `results/*.json` から組み立てスクリプトが差し込む |
| 1 つの設定の結果だけで言い切る | 設定を 1 つ変えて計算し直し、印を付ける |
| 未実行の Notebook を渡す | 最初から最後まで実行してから渡す |
| 全解析を1ラウンドで実行 | 各ラウンドは1つの問いに集中する |
| 組み立てたあとの Notebook のセルを直接直す | 次の組み立てで消え、数値も `results/*.json` とずれる。組み立てスクリプトを直して作り直す |
| 収束前に終了 | Synthesis Agent の出力で「未解決の問い」が多い場合は追加ラウンドを検討 |

## Documentation Map

- [`examples/workflows.md`](examples/workflows.md) — 典型的な解析シナリオ（騒音評価・異常検知・条件比較）
- [`templates/analysis_report.ipynb`](templates/analysis_report.ipynb) — Notebook テンプレート
- [`references/notebook_structure.md`](references/notebook_structure.md) — セル構成の詳細
- [`references/subagent_protocol.md`](references/subagent_protocol.md) — サブエージェントのプロトコル詳細

## Required Sub-Skills

**REQUIRED SUB-SKILL:** wandas-getting-started
**REQUIRED SUB-SKILL:** wandas-signal-processing
**REQUIRED SUB-SKILL:** wandas-spectral-analysis
**REQUIRED SUB-SKILL:** wandas-visualization
