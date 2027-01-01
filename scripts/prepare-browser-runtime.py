"""Download only hash-locked public runtime assets; never accepts input data."""

from __future__ import annotations

import argparse
import hashlib
import json
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from email.message import Message
from email.parser import BytesParser
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / "runtime/lock.json"
DESTINATION = ROOT / "browser-dist/runtime"
# Opened from About the browser version (LICENSES_PAGE in src/webview/runtime/web/staticFooter.ts). The texts stand in
# the page: GitHub Pages serves a file without an extension as a download.
PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Software licenses - WaveGaze browser version</title>
<style>
:root {{ color-scheme: light dark; }}
body {{ max-width: 860px; margin: 0 auto; padding: 24px 16px;
  font: 15px/1.6 system-ui, sans-serif; overflow-wrap: anywhere; }}
h2 {{ margin: 28px 0 0; font-size: 17px; }}
p {{ margin: 4px 0; }}
div {{ margin: 8px 0 8px 16px; }}
summary {{ cursor: pointer; }}
pre {{ white-space: pre-wrap; font-size: 12px; }}
</style>
</head>
<body>
<h1>Software licenses</h1>
<p>The browser version of WaveGaze is published with the software below.
Each entry has its version, its license, where its source is, and its license text.
Pyodide builds the compiled packages with the <a href="{recipes}">recipes and patches</a> kept in its repository.</p>
<p lang="ja">WaveGaze のブラウザー版と一緒に配布しているソフトウェアの一覧です。
それぞれの版、ライセンス、ソースの場所、ライセンスの全文（英語）を載せています。</p>
{sections}
</body>
</html>
"""


def verified(path: Path, expected: str) -> bool:
    return path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == expected


def license_members(wheel: zipfile.ZipFile) -> list[str]:
    """The license texts a wheel carries, in its metadata and beside the files they cover (fonts, vendored code)."""
    words = ("license", "licence", "copying", "notice")
    found: dict[bytes, str] = {}
    for item in sorted(wheel.infolist(), key=lambda item: (".dist-info/" not in item.filename, item.filename)):
        lower = item.filename.lower()
        if item.is_dir() or item.file_size > 4 * 1024 * 1024 or lower.endswith((".py", ".pyi")):
            continue
        if any(word in lower for word in words) if ".dist-info/" in lower else Path(lower).name.startswith(words):
            found.setdefault(wheel.read(item), item.filename)
    return list(found.values())


def license_name(metadata: Message) -> str:
    """A wheel's license in a few words; older metadata has the whole text in `License`, the name in a classifier."""
    if expression := metadata["License-Expression"]:
        return expression
    classifiers = [value.split(" :: ") for value in metadata.get_all("Classifier", [])]
    names = [parts[-1] for parts in classifiers if parts[0] == "License" and len(parts) > 2]
    return ", ".join(names) or (metadata["License"] or "See the license text").splitlines()[0]


def text_of(content: bytes) -> str:
    try:
        return content.decode("utf-8")
    except UnicodeDecodeError:
        return content.decode("latin-1")


def licenses_page(lock: dict, wheels: dict[str, tuple[str, list[tuple[str, str]]]], notices: dict[str, str]) -> str:
    """Every component in the lock: `wheels` has a wheel's license name and its texts, `notices` a text by path."""
    components = {asset["component"]: asset for asset in lock["assets"]}
    for notice in lock["notices"]:
        if notice["component"] not in components:
            raise RuntimeError(f"{notice['path']} names {notice['component']}, no component of runtime/lock.json")

    def link(url: str, text: str) -> str:
        return f'<a href="{escape(url)}">{escape(text)}</a>'

    def details(title: str, text: str) -> str:
        return f"<details><summary>{escape(title)}</summary><pre>{escape(text)}</pre></details>"

    sections = []
    for component, asset in sorted(components.items(), key=lambda item: (item[0] != "pyodide", item[0])):
        inside = [notice for notice in lock["notices"] if notice["component"] == component]
        license_text, texts = wheels.get(component, ("", []))
        if not texts and not inside:
            raise RuntimeError(
                f"Rule: every component published with the browser version has its license text on the licenses page. "
                f"Fix: add the text of {component} to runtime/licenses/ and to notices in runtime/lock.json."
            )
        parts = [f"<h2>{escape(component)} {escape(asset['version'])}</h2>"]
        if component in wheels:
            source = link(f"https://pypi.org/project/{component}/{asset['version']}/#files", "source")
            parts.append(f"<p>{escape(license_text)} · {source}</p>")
            parts += [details(title, text) for title, text in texts]
        if inside:
            parts.append("<p>Contains:</p>")
        parts += [
            f"<div><p>{escape(notice['name'])} {escape(notice['version'])} · {escape(notice['license'])} · "
            f"{link(notice['source'], 'source')}</p>{details(notice['path'], notices[notice['path']])}</div>"
            for notice in inside
        ]
        sections.append(f'<section id="{escape(component)}">{"".join(parts)}</section>')
    return PAGE.format(recipes=escape(lock["pyodideRecipes"]), sections="\n".join(sections))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify prepared assets without network access")
    options = parser.parse_args()
    lock_bytes = LOCK.read_bytes()
    lock = json.loads(lock_bytes)
    if not options.check:
        DESTINATION.mkdir(parents=True, exist_ok=True)

    def generated(target: Path, content: bytes) -> None:
        if target.is_file() and target.read_bytes() == content:
            return
        if options.check:
            raise RuntimeError(f"Missing or mismatched generated runtime file: {target.name}")
        target.write_bytes(content)

    def prepare(asset: dict) -> None:
        name = asset["path"]
        if Path(name).name != name:
            raise ValueError("Runtime asset paths must be filenames")
        target = DESTINATION / name
        if verified(target, asset["sha256"]):
            return
        if options.check:
            raise RuntimeError(f"Missing or mismatched runtime asset: {name}")
        url = asset["url"]
        if not url.startswith(("https://cdn.jsdelivr.net/", "https://files.pythonhosted.org/")):
            raise ValueError("Unexpected runtime source")
        with urllib.request.urlopen(url, timeout=120) as response:
            payload = response.read(160 * 1024 * 1024 + 1)
        if len(payload) > 160 * 1024 * 1024 or hashlib.sha256(payload).hexdigest() != asset["sha256"]:
            raise RuntimeError(f"Runtime hash mismatch: {name}")
        temporary = target.with_suffix(target.suffix + ".download")
        temporary.write_bytes(payload)
        temporary.replace(target)
        print(f"Prepared {asset['component']} {asset['version']}", flush=True)

    with ThreadPoolExecutor(max_workers=4) as executor:
        list(executor.map(prepare, lock["assets"]))

    # Preserve embedded upstream notices beside the redistributed artifacts.
    licenses = DESTINATION / "licenses"
    if not options.check:
        licenses.mkdir(exist_ok=True)
    for notice in lock["notices"]:
        source = ROOT / "runtime/licenses" / notice["path"]
        if not verified(source, notice["sha256"]):
            raise RuntimeError("A bundled upstream license notice is missing or modified")
        generated(licenses / notice["path"], source.read_bytes())
    wheels: dict[str, tuple[str, list[tuple[str, str]]]] = {}
    for asset in lock["assets"]:
        if not asset["path"].endswith(".whl"):
            continue
        with zipfile.ZipFile(DESTINATION / asset["path"]) as wheel:
            texts = []
            for member in license_members(wheel):
                content = wheel.read(member)
                generated(licenses / (asset["component"] + "--" + member.replace("/", "--")), content)
                texts.append((member.split(".dist-info/")[-1].removeprefix("licenses/"), text_of(content)))
            metadata = next(name for name in wheel.namelist() if name.endswith(".dist-info/METADATA"))
            wheels[asset["component"]] = (license_name(BytesParser().parsebytes(wheel.read(metadata))), texts)
    notices = {notice["path"]: text_of((licenses / notice["path"]).read_bytes()) for notice in lock["notices"]}
    generated(licenses / "index.html", licenses_page(lock, wheels, notices).encode())
    print(f"Verified {len(lock['assets'])} runtime assets")


if __name__ == "__main__":
    main()
