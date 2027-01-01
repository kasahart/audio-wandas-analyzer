"""scripts/prepare-browser-runtime.py: the licenses page names everything the browser version is published with."""

from __future__ import annotations

import importlib.util
import json
import zipfile
from email.message import Message
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "prepare_browser_runtime", ROOT / "scripts" / "prepare-browser-runtime.py"
)
assert spec is not None and spec.loader is not None
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)

LOCK = json.loads((ROOT / "runtime/lock.json").read_text(encoding="utf-8"))


def _page(lock: dict, without: str = "") -> str:
    wheels = {
        asset["component"]: ("MIT", [] if asset["component"] == without else [("LICENSE", "text <of> a wheel")])
        for asset in lock["assets"]
        if asset["path"].endswith(".whl")
    }
    return runtime.licenses_page(lock, wheels, {notice["path"]: "a & b" for notice in lock["notices"]})


def test_the_page_names_every_component_and_every_library_inside_one() -> None:
    page = _page(LOCK)
    for asset in LOCK["assets"]:
        assert f"<h2>{asset['component']} {asset['version']}</h2>" in page
    for notice in LOCK["notices"]:
        assert f"{notice['name']} {notice['version']} · {notice['license']} · " in page
        assert f'<a href="{notice["source"]}">source</a>' in page
    assert "text &lt;of&gt; a wheel" in page and "a &amp; b" in page


def test_a_component_without_a_license_text_stops_the_build() -> None:
    with pytest.raises(RuntimeError, match="Fix: add the text of attrs"):
        _page(LOCK, without="attrs")


def test_a_notice_of_something_not_published_stops_the_build() -> None:
    with pytest.raises(RuntimeError, match="gone, no component"):
        _page({**LOCK, "notices": [{**LOCK["notices"][0], "component": "gone"}]})


def test_runtime_licenses_holds_the_texts_of_the_lock_and_no_other() -> None:
    files = {path.name for path in (ROOT / "runtime/licenses").iterdir()}
    assert files == {notice["path"] for notice in LOCK["notices"]}, (
        "Rule: each text in runtime/licenses/ is published through its entry in runtime/lock.json "
        "(see docs/developer-guide.md §5). Fix: add or remove the entry in notices."
    )


def test_a_wheels_texts_are_found_beside_the_files_they_cover(tmp_path: Path) -> None:
    with zipfile.ZipFile(tmp_path / "a.whl", "w") as wheel:
        wheel.writestr("a/licenses.py", "code")
        wheel.writestr("a/fonts/LICENSE_FONT", "font")
        wheel.writestr("a/LICENSE", "main")
        wheel.writestr("a-1.dist-info/licenses/LICENSE", "main")
        wheel.writestr("a-1.dist-info/METADATA", "Name: a")
        assert runtime.license_members(wheel) == ["a-1.dist-info/licenses/LICENSE", "a/fonts/LICENSE_FONT"]


@pytest.mark.parametrize(
    ("headers", "name"),
    [
        ([("License-Expression", "MIT"), ("License", "other")], "MIT"),
        (
            [("License", "Copyright\n all of it"), ("Classifier", "License :: OSI Approved :: BSD License")],
            "BSD License",
        ),
        ([("License", "BSD"), ("Classifier", "Topic :: Scientific")], "BSD"),
    ],
)
def test_a_wheels_license_is_named_in_a_few_words(headers: list[tuple[str, str]], name: str) -> None:
    metadata = Message()
    for key, value in headers:
        metadata[key] = value
    assert runtime.license_name(metadata) == name
