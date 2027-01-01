"""A region's WAV made a piece at a time is, byte for byte, the one made at once (#1476)."""

from __future__ import annotations

import base64
import json
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from services import wav_pieces
from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.wav_pieces import WavPieces

RULE = "Rule: a region exported a piece at a time has the bytes of the one exported at once (#1476). Fix: "


@pytest.fixture(autouse=True)
def _short_pieces(monkeypatch: pytest.MonkeyPatch) -> None:
    """So that a region has many."""
    monkeypatch.setattr(wav_pieces, "PIECE_BYTES", 4096)


def _same(made: bytes, at_once: bytes) -> bool:
    """Byte for byte, but for the second a float WAV's PEAK chunk was made in."""
    at = at_once[:200].find(b"PEAK")
    if at < 0:
        return made == at_once
    return made[: at + 12] + made[at + 16 :] == at_once[: at + 12] + at_once[at + 16 :]


def _recording(path: Path, subtype: str, channels: int) -> Path:
    samples = np.random.default_rng(1).normal(size=(9001, channels)) * 0.2
    samples[[700, 8000]] = 0.99  # A peak met twice: the header names the first.
    sf.write(path, samples, 8000, subtype=subtype)
    return path


@pytest.mark.parametrize("channels", [1, 2, 3])
@pytest.mark.parametrize("subtype", ["PCM_16", "PCM_24", "DOUBLE"])
def test_the_pieces_of_the_page_and_the_file_of_vs_code_are_the_wav_made_at_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, subtype: str, channels: int
) -> None:
    import browser_service as browser

    path = _recording(tmp_path / "a.wav", subtype, channels)
    service = AnalysisService(AnalysisEngine())
    at_once = base64.b64decode(service.export_wav_loop(path, start_norm=0.05, end_norm=0.95)["wavBase64"])
    service.export_wav_loop(path, start_norm=0.05, end_norm=0.95, wav_path=str(tmp_path / "out.wav"))
    assert _same((tmp_path / "out.wav").read_bytes(), at_once), RULE + "AnalysisService.export_wav_loop"

    monkeypatch.setattr(browser, "service", service)
    file = bytearray()
    asked = json.dumps({"filePath": str(path), "startNorm": 0.05, "endNorm": 0.95})
    shares = []
    while True:
        part = json.loads(browser.export_part_json("one", asked))
        asked, taken, at = "", browser.export_part_bytes(), 0
        assert len(taken) <= wav_pieces.PIECE_BYTES + 400, "Rule: no piece is the whole region. Fix: region_pieces"
        for write in part["writes"]:
            file[write["position"] : write["position"] + write["length"]] = taken[at : at + write["length"]]
            at += write["length"]
        assert at == len(taken)
        shares.append(part["share"])
        if part["ended"]:
            break
    assert _same(bytes(file), at_once), RULE + "WavPieces"
    assert len(shares) > 3 and shares == sorted(shares) and shares[-1] == 1
    assert part["startSeconds"] == int(0.05 * 9001) / 8000
    assert "ended" in json.loads(browser.export_part_json("one", ""))["error"]["message"]


def test_an_export_given_up_or_of_a_cleared_list_is_let_go(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import browser_service as browser

    service = browser.create_service()
    monkeypatch.setattr(browser, "service", service)
    service.engine.load("a.wav", _recording(tmp_path / "a.wav", "PCM_16", 1))
    region = json.dumps({"filePath": "/sources/a.wav", "startNorm": 0, "endNorm": 1})
    for let_go in (lambda: browser.end_export_json("one"), browser.release_all_sources):
        assert json.loads(browser.export_part_json("one", region))["ended"] is False
        let_go()
        assert browser._exports == {}
        assert "error" in json.loads(browser.export_part_json("one", ""))


def test_a_region_no_wav_can_hold_is_refused_before_anything_is_written(tmp_path: Path) -> None:
    from services.backend_errors import InputError

    frame = AnalysisService(AnalysisEngine()).engine.get_file(_recording(tmp_path / "a.wav", "PCM_16", 2)).frame
    with pytest.raises(InputError, match="4 GiB"):
        WavPieces(frame, 0, 2**30, 8000, "PCM_16")
