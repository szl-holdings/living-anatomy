"""Verify a Space mirror from committed bytes, independent of checkout filters."""
import hashlib
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "SZLHOLDINGS/living-anatomy"
EXTRAS = {".github/workflows/source-parity.yml",
          "CITATION.cff",
          "LICENSE",
          "SECURITY.md",
          "SPACE_LOCK.json",
          "WIRE.md",
          "WIRE_MANIFEST.json",
          "requirements.lock",
          "scripts/python_version_contract.py",
          "scripts/repo_hygiene_check.py",
          "scripts/test_python_version_contract.py",
          "scripts/test_repo_hygiene_check.py",
          "tools/check_mirror.py"}


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], timeout=30)


def snapshot():
    files = {}
    for item in git("ls-tree", "-rz", "HEAD").split(b"\0"):
        if not item:
            continue
        meta, raw = item.split(b"\t", 1)
        mode, kind, oid = meta.decode("ascii").split()
        path = raw.decode("utf-8")
        if mode not in {"100644", "100755"} or kind != "blob":
            raise ValueError("unexpected entry: " + path)
        if path not in EXTRAS and not path.startswith(".github/"):
            files[path] = git("cat-file", "blob", oid)
    return files


def check(lock, files):
    if (lock.get("source") != SOURCE or lock.get("schema") != "space-lock/v1"
            or not re.fullmatch("[0-9a-f]{40}", lock.get("revision", ""))
            or lock["revision"] == "0" * 40):
        raise ValueError("missing or invalid source identity")
    if not files or files.keys() != lock["files"].keys():
        raise ValueError("mirror path set differs from lock")
    for path, data in files.items():
        if data.strip() == b"[object Object]" or not data.strip():
            raise ValueError("empty or serialized object: " + path)
        if lock["files"][path] != {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}:
            raise ValueError("content mismatch: " + path)
        if path.endswith(".py"):
            compile(data, path, "exec")
        if path.endswith(".json"):
            json.loads(data)


if __name__ == "__main__":
    metadata = json.loads(git("show", "HEAD:SPACE_LOCK.json"))
    check(metadata, snapshot())
    print(SOURCE, metadata["revision"], len(metadata["files"]), "locked files verified")
