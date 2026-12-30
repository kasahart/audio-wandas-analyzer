from __future__ import annotations

import base64
import json
from pathlib import Path

import numpy as np
import pytest
from jsonschema import validate

from services.analysis_engine import AnalysisEngine, read_source
from services.backend_errors import CsvRecordingError, error_payload
from services.csv_source import HEAD_BYTES, CsvFaultError, read_csv
from transport.protocol_schema import DEFINITIONS

#: Files of loggers and of Excel, each with what the folder table (csvSignal.test.ts) and this reader make of it.
FORMS = json.loads((Path(__file__).parents[1] / "src/test/fixtures/csvForms.json").read_text(encoding="utf-8"))
FIX = "Fix: python-backend/services/csv_source.py"


def _bytes(form: dict) -> bytes:
    return base64.b64decode(form["cp932Base64"]) if "cp932Base64" in form else form["text"].encode()


@pytest.mark.parametrize("form", FORMS, ids=lambda form: form["name"])
def test_a_csv_of_each_form_is_read_or_says_which_row_to_change(form: dict, tmp_path: Path) -> None:
    path = tmp_path / "x.csv"
    path.write_bytes(_bytes(form))
    expected = form["read"]
    if "fault" in expected:
        for read in (read_source, AnalysisEngine().get_file):
            with pytest.raises(CsvRecordingError) as raised:
                read(path)
            payload = error_payload(raised.value)
            assert payload["csv"] == expected, FIX
            validate(payload, DEFINITIONS["BackendErrorPayload"])
        return
    for frame in (read_source(path), AnalysisEngine().get_file(path).frame, read_csv(_bytes(form), file_type=".csv")):
        read = {"rate": frame.sampling_rate, "labels": frame.labels, "samples": frame.n_samples}
        assert read == expected, FIX
        np.testing.assert_array_equal(np.ravel(frame.data), np.arange(frame.n_samples))


@pytest.mark.parametrize(
    "payload",
    ["time,x\n0,1\n1,2\n".encode("utf-16"), "time [µs],x\n0,1\n1,2\n".encode("latin-1"), b"time,x\n0,1\n1,\x81\n"],
    ids=["utf-16", "a Western micro sign, a kana in Shift_JIS", "no text"],
)
def test_text_that_is_neither_utf8_nor_shift_jis_is_refused(payload: bytes) -> None:
    with pytest.raises(CsvFaultError) as raised:
        read_csv(payload, file_type=".csv")
    assert raised.value.fault == "encoding", FIX


def test_a_fault_and_a_character_past_the_first_bytes_are_found() -> None:
    rows = "".join(f"{at / 1000},{at}\n" for at in range(HEAD_BYTES // 8))
    with pytest.raises(CsvFaultError) as raised:
        read_csv(f"time,x\n{rows}99,済\n".encode("cp932"), file_type=".csv")
    assert (raised.value.fault, raised.value.values["value"]) == ("text-cell", "済"), FIX


def test_a_channel_without_a_name_that_begins_late_is_not_left_out() -> None:
    late = HEAD_BYTES // 8
    rows = "".join(f"{at / 1000},{at},{at if at >= late else ''}\n" for at in range(late + 9))
    with pytest.raises(CsvFaultError) as refused:
        read_csv(f"time,x,\n{rows}".encode(), file_type=".csv")
    assert (refused.value.fault, refused.value.values) == ("empty-cells", {"count": late, "line": 2, "column": "3"})
