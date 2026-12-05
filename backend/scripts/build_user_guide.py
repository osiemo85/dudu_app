"""Render docs/USER_GUIDE.md to docs/USER_GUIDE.pdf for upload to Mkulima AI (/admin/mkulima).

Uses headless Chrome/Chromium and only the standard library. App links stay as visible
text (for example /admin/mkulima) because PDF text extraction keeps text, not hyperlinks.

    uv run python scripts/build_user_guide.py [--chrome /path/to/chrome]
"""
import argparse
import html
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

DOCS = Path(__file__).resolve().parents[2] / "docs"
SOURCE, TARGET = DOCS / "USER_GUIDE.md", DOCS / "USER_GUIDE.pdf"
APP_PATH = re.compile(r"(?<![\w/])(/[a-z][\w\-/#]*)")

STYLE = """
@page { size: A4; margin: 18mm 16mm; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; line-height: 1.45; color: #1c2a22; }
h1 { color: #17462f; font-size: 22pt; margin: 0 0 8pt; }
h2 { color: #17462f; font-size: 15pt; margin: 18pt 0 6pt; border-bottom: 1px solid #dce5d8; padding-bottom: 3pt; }
h3 { font-size: 12pt; margin: 12pt 0 3pt; break-after: avoid; }
p, li { margin: 0 0 6pt; }
ul { margin: 0 0 8pt; padding-left: 16pt; }
.path { color: #287443; font-weight: bold; }
"""


def inline(text: str) -> str:
    return APP_PATH.sub(r'<span class="path">\1</span>', html.escape(text, quote=False))


def to_html(markdown: str) -> str:
    parts, items = [], []
    for line in markdown.splitlines():
        line = line.rstrip()
        if line.startswith("- "):
            items.append(f"<li>{inline(line[2:])}</li>")
            continue
        if items:
            parts.append("<ul>" + "".join(items) + "</ul>")
            items = []
        if heading := re.match(r"(#{1,3}) (.*)", line):
            level = len(heading[1])
            parts.append(f"<h{level}>{inline(heading[2])}</h{level}>")
        elif line:
            parts.append(f"<p>{inline(line)}</p>")
    if items:
        parts.append("<ul>" + "".join(items) + "</ul>")
    return f"<!DOCTYPE html><html lang='en'><meta charset='utf-8'><title>Duducare user guide</title><style>{STYLE}</style><body>{''.join(parts)}</body></html>"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chrome", default=next(filter(None, map(shutil.which, ("google-chrome", "chromium", "chromium-browser"))), None))
    chrome = parser.parse_args().chrome
    if not chrome:
        raise SystemExit("Chrome or Chromium is required; pass --chrome /path/to/chrome.")
    with tempfile.TemporaryDirectory() as folder:
        page = Path(folder) / "guide.html"
        page.write_text(to_html(SOURCE.read_text(encoding="utf-8")), encoding="utf-8")
        subprocess.run([chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer",
                        f"--print-to-pdf={TARGET}", page.as_uri()], check=True, capture_output=True)
    print(f"Wrote {TARGET}")


if __name__ == "__main__":
    main()
