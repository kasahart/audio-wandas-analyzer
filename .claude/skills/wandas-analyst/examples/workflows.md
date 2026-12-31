# wandas-analyst: Examples

## 2 つの条件の Leq、Lmax、L90

```python
import numpy as np
import wandas as wd

# dB(A) を基準値と比べるには、単位を Pa にしておく。factor は録音の値 1 が何 Pa か（校正音の録音から求める。20.0 は例）
calibration = [wd.ChannelCalibration(factor=20.0, unit="Pa")]

# どの値も 1 チャンネル目から求める
before = wd.read_wav("before.wav").get_channel(0).with_calibration(calibration)
after = wd.read_wav("after.wav").get_channel(0).with_calibration(calibration)


def leq(signal):
    # A 特性をかけた信号の実効値から求める。Fast の出力の平均は、短い区間では低く出る
    return 20 * np.log10(signal.a_weighting().rms[0] / signal.channels[0].ref)


def l90(spl):
    # Fast の出力は 0 から立ち上がるので、始めの 1 秒を除く。1 秒以下の録音では求めない（nan）
    settled = spl.data[..., int(spl.sampling_rate):]
    return np.percentile(settled, 10) if settled.size else np.nan


for name, signal in (("before", before), ("after", after)):
    spl = signal.sound_level(freq_weighting="A", time_weighting="Fast", dB=True)
    print(f"{name}: Leq {leq(signal):.1f}, Lmax {np.max(spl.data):.1f}, L90 {l90(spl):.1f} dB(A)")
```

## 主張を計算し直す

主張: `after` は Leq が下がった。変える設定: 使う区間（全体 → 前半と後半）。
残ったとみなす幅（先に決める）: 前半も後半も下がっていて、下がった量が全体の値から 1 dB 以内。

```python
import json
from pathlib import Path


def halves(signal):
    middle = signal.duration / 2
    return signal.trim(0, middle), signal.trim(middle, signal.duration)


check = {"reduction_whole": {"value": float(leq(before) - leq(after)), "unit": "dB"}}
for name, b, a in zip(("first_half", "second_half"), halves(before), halves(after)):
    check[f"reduction_{name}"] = {"value": float(leq(b) - leq(a)), "unit": "dB"}
Path("results").mkdir(exist_ok=True)
Path("results/check.json").write_text(json.dumps(check, ensure_ascii=False, indent=2), encoding="utf-8")
```

3 つの値が幅に収まれば「確かめた」。下がったことは同じでも量が 1 dB を超えて変われば「一部だけ」とし、変わった幅を書く。どちらかで下がっていなければ、残らなかった主張として「未解決の問い」に移す。
