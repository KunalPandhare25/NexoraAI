"""Offline integrity check for the 9.4.5 Docker OCI archive. No network or extraction."""
import argparse
import hashlib
import json
import re
import tarfile
from pathlib import Path


def require(condition, label):
    if not condition:
        raise ValueError(label)


def verify(archive, lock):
    root = Path(__file__).resolve().parents[2]
    for name, expected in lock["files"].items():
        require(hashlib.sha256((root / name).read_bytes()).hexdigest() == expected, name)
    require(set(lock["services"]) == {"frontend", "backend"}, "service set")
    records = {}
    metadata = {image[k] for image in lock["services"].values()
                for k in ("index", "manifest", "attestation", "statement")}
    digests = set()
    with tarfile.open(archive, "r|*") as stream:
        for member in stream:
            match = re.fullmatch(r"(?:\./)?blobs/sha256/([a-f0-9]{64})", member.name)
            if not match:
                continue
            key = match[1]
            require(member.isfile() and key not in digests, "duplicate or non-file blob")
            digest = hashlib.sha256()
            if key in metadata:
                require(member.size <= 4 * 1024 * 1024, "oversized metadata")
                records[key] = bytearray()
            with stream.extractfile(member) as src:
                for chunk in iter(lambda: src.read(1024 * 1024), b""):
                    digest.update(chunk)
                    if key in metadata:
                        records[key].extend(chunk)
            require(digest.hexdigest() == key, "blob hash mismatch")
            digests.add(key)
    available = {"sha256:" + d for d in digests}
    for service, image in lock["services"].items():
        index, platform, attestation, stmt = (
            json.loads(records[image[k]]) for k in ("index", "manifest", "attestation", "statement")
        )
        target = "sha256:" + image["manifest"]
        manifests = {m["digest"]: m for m in index["manifests"]}
        require(len(index["manifests"]) == 2, "unexpected index entries")
        p = manifests[target]["platform"]
        require(p["os"] + "/" + p["architecture"] == lock["platform"] == "linux/amd64", "platform")
        ref = manifests["sha256:" + image["attestation"]]["annotations"]
        require(ref["vnd.docker.reference.digest"] == target, "attestation link")
        for m in (platform, attestation):
            for descriptor in [m["config"], *m["layers"]]:
                require(descriptor["digest"] in available, "missing blob")
        require(any(l["digest"] == "sha256:" + image["statement"] for l in attestation["layers"]), "statement link")
        require(stmt["predicateType"] == "https://slsa.dev/provenance/v1", "predicate")
        require(any(s["digest"].get("sha256") == image["manifest"] for s in stmt["subject"]), "subject")
        identified = bool(stmt["predicate"]["runDetails"]["builder"].get("id"))
        print(service, "integrity PASS, builder ID present:", identified)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    lockfile = Path(__file__).with_name("release-9.4.5.lock.json")
    try:
        verify(args.archive, json.loads(lockfile.read_bytes()))
    except (OSError, ValueError, KeyError, TypeError, tarfile.TarError) as error:
        raise SystemExit(f"Integrity FAIL ({type(error).__name__})") from None
    print("Release BLOCKED. Integrity does not verify signer, source or authorization.")
    raise SystemExit(2)
