"""Require complete inventories and evaluate every report before failing CI."""
import json
import sys
from collections import Counter
from pathlib import Path

IMAGES = ("frontend-build", "frontend", "debian-dependencies", "debian",
          "alpine-dependencies", "alpine-libraries", "alpine-production", "alpine")
LEVELS = ("CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN")


def inspect_report(folder, name):
    report = json.loads((folder / f"{name}.trivy.json").read_text())
    bom = json.loads((folder / f"{name}.cdx.json").read_text())
    if bom["bomFormat"] != "CycloneDX" or not bom["components"]:
        raise ValueError("missing CycloneDX inventory")
    packages = {pkg["Name"] for result in report["Results"]
                for pkg in result.get("Packages", [])}
    if not packages:
        raise ValueError("empty package inventory")
    # /runtime in the libraries stage becomes / in the Alpine scratch image.
    if name == "alpine" and not {"musl", "libgcc", "libstdc++", "ca-certificates-bundle"} <= packages:
        raise ValueError("incomplete Alpine runtime APK inventory")
    if name == "debian" and "libc6" not in packages:
        raise ValueError("missing Debian libc6 inventory")
    findings = Counter(v["Severity"] for r in report["Results"]
                       for v in r.get("Vulnerabilities", []))
    if findings.keys() - set(LEVELS):
        raise ValueError("unrecognized severity")
    return findings


def gate(folder):
    failed = False
    rows = ["", "| Image | Critical | High | Medium | Low | Unknown |",
            "|---|---:|---:|---:|---:|---:|"]
    for name in IMAGES:
        try:
            counts = inspect_report(folder, name)
        except (OSError, ValueError, KeyError, TypeError) as error:
            print(f"::error::Incomplete evidence for {name}: {error}")
            rows.append(f"| {name} | incomplete | — | — | — | — |")
            failed = True
            continue
        rows.append(f"| {name} | " + " | ".join(str(counts[s]) for s in LEVELS) + " |")
        if counts["CRITICAL"] or counts["HIGH"]:
            print(f"::error::High or Critical findings in {name}. Review {name}.trivy.json")
            failed = True
    (folder / "summary.md").write_text("\n".join(rows) + "\n", encoding="utf-8")
    return int(failed)


if __name__ == "__main__":
    sys.exit(gate(Path(sys.argv[1])))
