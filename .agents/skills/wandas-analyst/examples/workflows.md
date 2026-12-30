# wandas-analyst: Workflows

3つの典型的な解析シナリオ。各シナリオは「目的→Diagnostician→調査ラウンド→確かめ直し→Synthesis→Notebook の組み立てと実行」の流れで進む。例は読みやすさのため `print` で示す。報告に載せる数値は、同じコードから `results/*.json` に書く（シナリオ 3 の確かめ直しを参照）。

---

## Scenario 1: 環境騒音評価

### 調査設計
- **目的**: 工場周辺の騒音レベルが環境基準を満たしているか評価する
- **仮説**: 昼間（条件A）は基準値 60 dB(A) に近く、夜間（条件B）は 45 dB(A) を超えている可能性がある
- **ファイル**: `day.wav`（昼間）、`night.wav`（夜間）
- **比較軸**: 時間帯（昼 vs 夜）

### Diagnostician 結果（例）
```
SIGNAL_QUALITY:
  file: day.wav  → sr: 44100, ch: 1, duration: 60s, issues: none
  file: night.wav → sr: 44100, ch: 1, duration: 60s, issues: none
RECOMMENDED_ANALYSES: [level, spectral, temporal]
```

### Round 1: 音圧レベルの全体評価（ANALYSIS_TYPE: level）
**問い**: 昼夜の平均音圧レベルと統計分布はどの程度違うか？

```python
import wandas as wd
import numpy as np

# dB(A) を基準値と比べるには、単位を Pa にしておく。factor は録音の値 1 が何 Pa か（校正音の録音から求める。20.0 は例）
calibration = [wd.ChannelCalibration(factor=20.0, unit="Pa")]

# どの値も 1 チャンネル目から求める
day = wd.read_wav("day.wav").get_channel(0).with_calibration(calibration)
night = wd.read_wav("night.wav").get_channel(0).with_calibration(calibration)


def leq(signal):
    # 1 チャンネル目の Leq。A 特性をかけた信号の実効値から求める。Fast の出力の平均は、短い区間では低く出る
    return 20 * np.log10(signal.a_weighting().rms[0] / signal.channels[0].ref)


def l90(spl):
    # Fast の出力は 0 から立ち上がるので、始めの 1 秒を除く。1 秒以下の録音では求めない（nan）
    settled = spl.data[..., int(spl.sampling_rate):]
    return np.percentile(settled, 10) if settled.size else np.nan


# dB(A) 時系列
spl_day = day.sound_level(freq_weighting="A", time_weighting="Fast", dB=True)
spl_night = night.sound_level(freq_weighting="A", time_weighting="Fast", dB=True)

print("=== 昼間 ===")
print(f"Leq: {leq(day):.1f} dB(A)")
print(f"Lmax: {np.max(spl_day.data):.1f} dB(A)")
print(f"L90:  {l90(spl_day):.1f} dB(A)")

print("=== 夜間 ===")
print(f"Leq: {leq(night):.1f} dB(A)")
print(f"Lmax: {np.max(spl_night.data):.1f} dB(A)")
print(f"L90:  {l90(spl_night):.1f} dB(A)")
```

**Findings:**
- 観察: 昼間 Leq 58 dB(A)、夜間 Leq 51 dB(A)
- 解釈: 夜間基準を超過している可能性。周波数特性を調べる必要あり
- 示唆: 1/3 オクターブで卓越周波数を確認する

### Round 2: 周波数特性（ANALYSIS_TYPE: spectral）
**問い**: 昼夜で卓越する周波数帯域はどこか？

```python
noct_day = day.noct_spectrum(fmin=25, fmax=8000, n=3)
noct_night = night.noct_spectrum(fmin=25, fmax=8000, n=3)

import matplotlib.pyplot as plt
ax = noct_day.plot(overlay=True, label="Day", Aw=True)
noct_night.plot(ax=ax, overlay=True, label="Night", title="1/3 Oct: Day vs Night (A-weighted)")
plt.legend()
```

---

## Scenario 2: 機械異常検知

### 調査設計
- **目的**: モーターに異常振動が発生しているか検知する
- **仮説**: 異常時（条件B）では特定の回転周波数（50 Hz の倍音）のエネルギーが増加している
- **ファイル**: `normal.wav`、`abnormal.wav`
- **比較軸**: 正常 vs 異常

### Round 1: 時間波形で全体把握（ANALYSIS_TYPE: temporal）

```python
import wandas as wd

normal = wd.read_wav("normal.wav")
abnormal = wd.read_wav("abnormal.wav")

import matplotlib.pyplot as plt
ax = normal.plot(overlay=True, label="Normal", alpha=0.7)
abnormal.plot(ax=ax, overlay=True, label="Abnormal", title="Waveform Comparison")
plt.legend()
```

### Round 2: FFT で卓越周波数を特定（ANALYSIS_TYPE: spectral）

```python
import numpy as np

spec_n = normal.fft()
spec_a = abnormal.fft()

ax = spec_n.plot(overlay=True, label="Normal", alpha=0.7)
spec_a.plot(ax=ax, overlay=True, label="Abnormal", title="FFT Comparison")
plt.legend()

# 上位5周波数
top5_idx = np.argsort(np.abs(spec_a.data))[-5:][::-1]
for i in top5_idx:
    print(f"{spec_a.freqs[i]:.1f} Hz: {np.abs(spec_a.data[i]):.4f}")
```

### Round 3: STFT で異常の時間的発生を特定（ANALYSIS_TYPE: stft）

```python
spec_abnormal = abnormal.stft(n_fft=1024, hop_length=128)
spec_abnormal.plot(
    cmap="inferno",
    fmax=1000,
    title="Abnormal: Time-Frequency Map"
)
```

---

## Scenario 3: 施工前後の条件比較

### 調査設計
- **目的**: 防音壁設置前後で室内騒音がどの程度改善されたか評価する
- **仮説**: 施工後は全帯域で 5 dB(A) 以上の低減が期待される
- **ファイル**: `before.wav`、`after.wav`
- **比較軸**: 施工前 vs 施工後

### Round 1: 全体音圧レベルの差分（ANALYSIS_TYPE: level）

```python
import wandas as wd
import numpy as np

# ラウドネスは音圧 [Pa] を入力とする。factor は録音の値 1 が何 Pa か（校正音の録音から求める。20.0 は例）
calibration = wd.ChannelCalibration(factor=20.0, unit="Pa")
before = wd.read_wav("before.wav")
before = before.with_calibration([calibration] * before.n_channels)
after = wd.read_wav("after.wav")
after = after.with_calibration([calibration] * after.n_channels)


def leq(signal):
    # 1 チャンネル目の Leq。A 特性をかけた信号の実効値から求める。Fast の出力の平均は、短い区間では低く出る
    return 20 * np.log10(signal.a_weighting().rms[0] / signal.channels[0].ref)


leq_b, leq_a = leq(before), leq(after)
reduction = leq_b - leq_a
print(f"Before Leq: {leq_b:.1f} dB(A)")
print(f"After  Leq: {leq_a:.1f} dB(A)")
print(f"Reduction:  {reduction:.1f} dB")
```

### Round 2: 周波数帯域別の低減量（ANALYSIS_TYPE: comparison）

```python
noct_b = before.noct_spectrum(fmin=25, fmax=8000, n=3)
noct_a = after.noct_spectrum(fmin=25, fmax=8000, n=3)

# 差分（施工前 - 施工後 = 低減量）
import numpy as np
reduction_db = noct_b.dBA - noct_a.dBA

print("帯域別低減量 (dB(A)):")
for f, r in zip(noct_b.freqs, reduction_db[0]):
    print(f"  {f:6.1f} Hz: {r:+.1f} dB")
```

### Round 3: 心理音響的な改善の評価（ANALYSIS_TYPE: psycho）

```python
loudness_b = before.loudness_zwtv(field_type="free")
loudness_a = after.loudness_zwtv(field_type="free")

loudness_b_st = before.loudness_zwst(field_type="free")
loudness_a_st = after.loudness_zwst(field_type="free")

print(f"Before loudness: {loudness_b_st} sone")
print(f"After  loudness: {loudness_a_st} sone")
```

### 確かめ直し

**主張**: 施工後は Leq が下がった。**変える設定**: 使う区間（全体 → 前半と後半）。
**残ったとみなす幅**: 前半も後半も下がっていて、低減量が全体の値から 1 dB 以内。

```python
import json
from pathlib import Path


def halves(signal):
    middle = signal.duration / 2
    return signal.trim(0, middle), signal.trim(middle, signal.duration)


check = {"reduction_whole": {"value": float(reduction), "unit": "dB"}}
for name, b, a in zip(("first_half", "second_half"), halves(before), halves(after)):
    check[f"reduction_{name}"] = {"value": float(leq(b) - leq(a)), "unit": "dB"}
Path("results").mkdir(exist_ok=True)
Path("results/check.json").write_text(json.dumps(check, ensure_ascii=False, indent=2), encoding="utf-8")
```

3 つの値が幅に収まれば「確かめた」。下がったことは同じでも量が 1 dB を超えて変われば「一部だけ」とし、変わった幅を書く。どちらかで下がっていなければ、残らなかった主張として「未解決の問い」に移す。
