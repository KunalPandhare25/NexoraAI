"""Verify both trees against the exact SHA-512 authenticated npm cache archives."""
import base64
import hashlib
import json
from pathlib import Path
import tarfile
import sys
from urllib.parse import urlsplit

def require(ok, reason):
    if not ok:
        raise SystemExit(reason)

def read(p):
    return json.loads(p.read_bytes())

def digest(data):
    return hashlib.sha256(data).hexdigest()

lock = Path("context/client/package-lock.json")
doc = read(lock)
require(doc["lockfileVersion"] == 3, "expected npm v3")
packages = doc["packages"]
root = packages[""]
manifest = read(lock.with_name("package.json"))
for field in ("dependencies", "devDependencies", "optionalDependencies", "scripts"):
    if field == "scripts":
        require(not set(manifest[field]).intersection({"preinstall", "install", "postinstall", "prepare"}), field)
    else:
        require(root.get(field) == manifest.get(field), field)
for path, meta in packages.items():
    if not path:
        continue
    url = urlsplit(meta["resolved"])
    require(url.scheme == "https" and url.netloc == "registry.npmjs.org" and
            not url.query and not url.fragment and url.path.endswith(".tgz"), path)
    require(meta["integrity"].startswith("sha512-") and
            len(base64.b64decode(meta["integrity"][7:], validate=True)) == 64, path)
    if meta.get("hasInstallScript"):
        require(path == "node_modules/fsevents" and meta["os"] == ["darwin"], path)
if sys.argv[1:] == ["preflight"]:
    print("Verified registry, lock format, manifest, lifecycle policy and SRI fields", len(packages)-1)
    sys.exit()

def inventory(base):
    rows = {}
    def walk(folder):
        require(not folder.is_symlink(), folder)
        for pkg in sorted(folder.iterdir()):
            if pkg.name.startswith("."):
                require(pkg.name in {".bin", ".package-lock.json"}, pkg)
                continue
            require(pkg.is_dir() and not pkg.is_symlink(), pkg)
            if pkg.name.startswith("@"):
                walk(pkg)
                continue
            key = pkg.relative_to(base).as_posix()
            meta = packages.get(key)
            require(meta, "unexpected path " + key)
            data = read(pkg / "package.json")
            name = key.split("node_modules/")[-1]
            require(data["name"] == name and data["version"] == meta["version"], key)
            require(name not in {"npm", "promzard", "tar"}, name)
            archive_hash = base64.b64decode(meta["integrity"][7:]).hex()
            cache = Path("content-v2/sha512") / archive_hash[:2] / archive_hash[2:4] / archive_hash[4:]
            require(hashlib.sha512(cache.read_bytes()).hexdigest() == archive_hash, key)
            expected = {}
            with tarfile.open(cache, "r:gz") as tgz:
                for entry in tgz:
                    if entry.isdir():
                        continue
                    require(entry.isfile() and "/" in entry.name, entry.name)
                    rel = entry.name.split("/", 1)[1].removeprefix("./")
                    expected[rel] = digest(tgz.extractfile(entry).read())
            actual = {}
            for f in pkg.rglob("*"):
                rel = f.relative_to(pkg).as_posix()
                if rel.startswith("node_modules/"):
                    continue
                require(not f.is_symlink(), f)
                if f.is_file():
                    actual[rel] = digest(f.read_bytes())
            changed = sorted(f for f in expected.keys() | actual.keys() if expected.get(f) != actual.get(f))
            require(not changed, f"{key}: archive mismatch {changed[:8]}")
            rows[key] = dict(version=data["version"], integrity=meta["integrity"], resolved=meta["resolved"],
                             files=digest(json.dumps(actual, sort_keys=True).encode()))
            if (pkg / "node_modules").exists():
                walk(pkg / "node_modules")
    walk(base / "node_modules")
    for link in base.rglob(".bin/*"):
        require(link.is_symlink() and link.resolve(strict=True).is_relative_to(base.resolve()), link)
    Path(f"reports/{base.name}.json").write_text(json.dumps(rows, sort_keys=True, indent=2))
    return rows

a = inventory(Path("reference"))
b = inventory(Path("candidate"))
missing = sorted(a.keys() - b.keys())
# Some npm lockfiles also select the glibc builds on musl. Never allow the reverse.
native = ["@rolldown/binding", "@oxlint/binding", "lightningcss"]
gnu = {"node_modules/" + n + "-linux-x64-gnu" for n in native}
require(set(missing) <= gnu and b.keys() <= a.keys(), f"unexpected tree delta {missing}, {b.keys()-a.keys()}")
require(all(a[k] == v for k, v in b.items()), "changed common dependency")
for n in native:
    require("node_modules/" + n + "-linux-x64-musl" in b, n)
Path("reports/delta.json").write_text(json.dumps(dict(npm=len(a), bun=len(b), npm_only=missing), indent=2))
print("Authenticated dependency trees", len(a), len(b), missing)
