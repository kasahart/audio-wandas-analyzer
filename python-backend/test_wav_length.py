"""A WAV that ends before the length its header says (issue #1240): the track says both lengths."""

from __future__ import annotations

import struct
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from browser_service import create_service
from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.wav_length import declared_seconds

RULE = "Rule: a file that ends early is not told as whole. Fix: services/wav_length.py, AnalysisService.analyze"
RATE = 8000


def _wav(tmp_path: Path) -> bytes:
    path = tmp_path / "whole.wav"
    sf.write(path, 0.1 * np.sin(np.arange(2 * RATE)), RATE, subtype="PCM_16")
    return path.read_bytes()


def _said(size: int, whole: bytes) -> bytes:
    at = whole.index(b"data") + 4
    return whole[:at] + struct.pack("<I", size) + whole[at + 4 :]


@pytest.mark.parametrize("version", ["VS Code", "browser"])
def test_a_track_of_a_file_cut_to_half_says_both_lengths(tmp_path: Path, version: str) -> None:
    whole = _wav(tmp_path)
    start = whole.index(b"data") + 8
    for name, content, expected in (
        ("whole", whole, (2.0, None)),
        ("half", whole[: start + 2 * RATE], (1.0, 2.0)),
        ("piped", _said(0x7FFFFFFF, whole), (2.0, None)),
    ):
        if version == "browser":
            service: AnalysisService = create_service()
            service.engine.load(f"{name}.wav", content)  # type: ignore[attr-defined]
            result = service.analyze(f"/sources/{name}.wav")
        else:
            path = tmp_path / f"{name}.wav"
            path.write_bytes(content)
            result = AnalysisService(AnalysisEngine()).analyze(path)
        assert (result["durationSeconds"], result.get("declaredSeconds")) == expected, f"{name}: {RULE}"


def test_a_whole_compressed_file_is_not_told_as_cut(tmp_path: Path) -> None:
    # (Its byte rate is rounded: the header's bytes over it come to more than the samples that are there.)
    path = tmp_path / "adpcm.wav"
    sf.write(path, 0.1 * np.sin(np.arange(10 * RATE)), RATE, subtype="IMA_ADPCM")
    whole = path.read_bytes()
    assert "declaredSeconds" not in AnalysisService(AnalysisEngine()).analyze(path), RULE
    path.write_bytes(whole[: len(whole) // 2])
    assert AnalysisService(AnalysisEngine()).analyze(path)["declaredSeconds"] == pytest.approx(10, abs=0.1), RULE


def test_the_length_said_is_none_where_the_header_says_none(tmp_path: Path) -> None:
    whole = _wav(tmp_path)
    cut = len(whole) - 2
    assert declared_seconds(whole, cut) == 2.0
    assert declared_seconds(whole, len(whole)) is None, f"nothing is missing. {RULE}"
    for untold in (0xFFFFFFFF, 0xFFFFFFFE, 0x7FFFFFFF, 0x7FFFFFFE, 0x7FFFF000):
        assert declared_seconds(_said(untold, whole), cut) is None, hex(untold)
    assert declared_seconds(_said(3 * 2**30, whole), cut) == 3 * 2**30 / (2 * RATE), f"a real length over 2 GiB. {RULE}"
    assert declared_seconds(b"fLaC" + whole[4:], cut) is None
    assert declared_seconds(whole[:20], cut) is None and declared_seconds(b"", 0) is None
    for size in (6 * 2**30, 3 * 2**30):
        ds64 = b"ds64" + struct.pack("<IQQQI", 28, 0, size, 0, 0)
        long = b"RF64" + whole[4:12] + ds64 + _said(0xFFFFFFFF, whole)[12:]
        assert declared_seconds(long, cut) == size / (2 * RATE)
