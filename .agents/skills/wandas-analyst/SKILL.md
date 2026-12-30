---
name: wandas-analyst
description: Use when analyzing audio or vibration signals end-to-end, generating Jupyter Notebook analysis reports, comparing multiple measurement conditions, evaluating noise or sound quality, detecting anomalies in sensor data, or performing adaptive signal investigation driven by hypothesis and findings with wandas.
---

# wandas-analyst

**目標**: 録音について聞かれたことに答え、その根拠を最初から最後まで計算し直せる Notebook（`analysis_report.ipynb`）で渡す。
何をどの順で調べるか、報告の章立て、サブエージェントに分けるかは、問いとデータを見て決める。問いに答えられたら終える。

計算は wandas で行う。呼び方は `wandas-getting-started`、`wandas-signal-processing`、`wandas-spectral-analysis`、`wandas-visualization` にある。wandas にない計算だけ numpy で書く。

## 渡すときに成り立っていること

1. **信号の質を先に確かめてある。** クリッピング、DC、レベル、長さを解析の前に見て、結論に響くものは報告に書く。クリップは校正の前のデータで見る（整数 PCM は最大値が 1.0 の 99% 超。浮動小数点の WAV と物理量の CSV には上限がないので、波形の頭が平らか）。クリップした録音からは、ピーク値、歪み、高域のレベルを結論しない。
2. **文章の数値は、コードが書いたファイルから入っている。** 測った値、見つけた周波数・帯域・時刻・回数を、出力から手で写さない。自分で決めた設定値は除く。
3. **主な主張は、設定を 1 つ変えて計算し直してある。** 残ったとみなす幅は、変える前に決めて書く。主張ごとに、変えた設定、前後の値、印（確かめた・一部だけ・まだ）を表にし、結論にも印を付ける。残らなかった主張は、言える範囲まで弱めるか「未解決の問い」に移す。結論に載せる数値は、確かめた数値そのものにする。
4. **Notebook は最初のセルから最後まで実行してある。** 実行できなかったときは、報告の冒頭に書く。
5. **結論が最初にあり、言えないことも書いてある。** データから分かる事実と、そこからの推測を分ける。答えられなかった問いは、理由を付けて残す。

## 数値を入れて実行する

解析のセルは、文章で使う値を `results/<名前>.json` に書く。

```python
import json
from pathlib import Path

results = {"peak": {"value": float(abs(signal.data).max()), "unit": "FS"}}
Path("results").mkdir(exist_ok=True)
Path("results/round_1.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
```

[`scripts/report_kit.py`](scripts/report_kit.py) を解析のフォルダに写し、組み立てのスクリプトから使う（`nbconvert` と `ipykernel` が要る）。

- `text("最大値は {round_1.peak:2}。")` は文章のセル。`{ファイル.名前}` を値と単位に、`:2` は小数 2 桁に替える。
- `code("...")` は解析のセル。実行したコードをそのまま入れる。
- `write([...])` が `analysis_report.ipynb` を作り、`run()` が最初から実行する。`results/` を退けて実行し、Notebook だけで同じ値になるかも見る。

直すときは Notebook のセルではなく、組み立てのスクリプトを直して作り直す。

## 間違えやすいところ

- **純音と雑音の差を 1 点の周波数で比べない。** `n_fft` を変えると差も変わる。その音を含む帯域のレベルで比べる。
- **帯域の幅を変えると、差がなくてもレベルは変わる**（広帯域の雑音は 1/1 オクターブのほうが 1/3 より約 5 dB 大きい）。計算し直して比べるのは、レベルではなく条件間の差や向き。
- **条件間の差は、同じ条件の中のばらつきと比べる。** 同じ条件の録音が複数あればそれらの差、1 本なら区間ごとの差を見る。
- **回転数が違うと、回転に伴うピークがずれる。** 同じ周波数どうしの引き算は、見かけの大きな差を作る。
- **Leq は A 特性をかけた信号の実効値から求める。** Fast の出力の平均は、短い区間では低く出る。L90 などの統計量は、Fast が立ち上がる始めの 1 秒を除いて求める（[例](examples/workflows.md)）。
- **校正していない録音のレベルを dB(A) や基準値との比較に使わない。** 差だけなら、録音の条件が同じと言えるときに使える。

設定の変え方の例: 周波数のピークや差は `n_fft` を半分と 2 倍に、レベルの差は使う区間を前半と後半に、時刻は `hop_length` を、帯域の差は帯域の幅を、しきい値を超えるかはしきい値か区間を変える。
