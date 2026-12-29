"""Validate Node's JUnit output, including browser coverage, without third-party packages."""

import os
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET


def main(report):
    if not report.is_file():
        sys.exit("Missing JUnit report. Check installation and test startup logs.")

    # Playwright error messages can embed terminal colors, invalid in XML 1.0.
    raw = report.read_bytes()
    xml = re.sub(rb"\x1b\[[0-9;]*m", b"", raw)
    if raw != xml:
        report.write_bytes(xml)
    root = ET.fromstring(xml)
    cases = root.findall(".//testcase")
    skipped = len(root.findall(".//skipped"))
    failures = len(root.findall(".//failure")) + len(root.findall(".//error"))
    expected = {path.name for path in Path("tests").glob("*.browser.test.js")}
    seen = {Path(item.get("file", "")).name for item in root.iter()}
    missing = expected - seen
    summary = f"JUnit: {len(cases)} test cases, {failures} failures/errors, {skipped} skipped."
    if expected:
        summary += f" Browser files represented: {len(expected - missing)}/{len(expected)}."
    print(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
            print(summary, file=output)
    if missing:
        sys.exit("Missing browser files: " + ", ".join(sorted(missing)))
    if Path.cwd().name == "client" and not expected:
        sys.exit("No browser tests discovered.")
    if not cases or skipped or failures:
        sys.exit("Expected a nonempty suite with no failures or skips.")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
