#!/usr/bin/env python3
"""Run required development checks and verify their evidence against the checkout."""

import argparse
import fcntl
import hashlib
import json
import os
import stat
import subprocess
import sys
from pathlib import Path


def git(root, *args):
    return subprocess.check_output(["git", "-C", root, *args])


def checkout_state(root):
    digest = hashlib.sha256()

    def add(value):
        digest.update(len(value).to_bytes(8, "big"))
        digest.update(value)

    head = git(root, "rev-parse", "HEAD").strip()
    branch = git(root, "rev-parse", "--abbrev-ref", "HEAD").strip()
    for index_args in (("--cached", "HEAD"), ()):
        add(git(root, "diff", "--binary", "--no-ext-diff", "--no-textconv", *index_args))
    untracked = git(root, "ls-files", "--others", "--exclude-standard", "-z")
    for name in sorted(filter(None, untracked.split(b"\0"))):
        path = root / os.fsdecode(name)
        mode = path.lstat().st_mode
        add(name)
        add(str(mode).encode())
        if stat.S_ISLNK(mode):
            add(os.fsencode(os.readlink(path)))
        elif stat.S_ISREG(mode):
            with path.open("rb") as source:
                add(hashlib.file_digest(source, "sha256").digest())
        else:
            raise ValueError(f"Unsupported untracked path: {path.relative_to(root)}")
    return {
        "head": head.decode(),
        "branch": os.fsdecode(branch),
        "diff": digest.hexdigest(),
    }


def load_checks(manifest):
    checks = json.loads(manifest.read_text(encoding="utf-8"))
    if not isinstance(checks, dict) or not checks:
        raise ValueError("The manifest must map required check names to commands.")
    for name, command in checks.items():
        if not name.strip() or not name.isprintable():
            raise ValueError("Check names must be printable and nonblank.")
        if (
            not isinstance(command, list)
            or not command
            or not command[0]
            or not all(isinstance(arg, str) and "\0" not in arg for arg in command)
        ):
            raise ValueError(f"{name}: expected a nonempty array of command arguments.")
    return checks


def verify(root, manifest, receipt, run):
    checks = load_checks(manifest)
    if run:
        receipt.unlink(missing_ok=True)
        results = {}
        for name, command in checks.items():
            print(f"Running {name}", flush=True)
            before = checkout_state(root)
            try:
                exit_code = subprocess.run(command, cwd=root, check=False).returncode
            except OSError as error:
                print(f"{name}: {error}", file=sys.stderr)
                exit_code = 127
            results[name] = {
                "command": command,
                "exit_code": exit_code,
                "checkout": before if before == checkout_state(root) else None,
            }
        pending = receipt.with_suffix(".tmp")
        pending.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
        pending.replace(receipt)
        if checks != load_checks(manifest):
            receipt.unlink()
            raise ValueError("The manifest changed while checks were running.")
    else:
        results = (
            json.loads(receipt.read_text(encoding="utf-8")) if receipt.exists() else {}
        )

    current = checkout_state(root)
    complete = True
    for name, command in checks.items():
        result = results.get(name)
        if result is None:
            status = "MISSING"
        elif result["checkout"] != current or result["command"] != command:
            status = "STALE"
        elif type(result["exit_code"]) is not int or result["exit_code"] != 0:
            status = "FAIL"
        else:
            status = "PASS"
        print(f"{name}: {status}")
        complete &= status == "PASS"
    print("COMPLETE" if complete else "NOT COMPLETE")
    return 0 if complete else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("run", "check"))
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    try:
        root = Path(
            os.fsdecode(git(Path.cwd(), "rev-parse", "--show-toplevel").removesuffix(b"\n"))
        )
        git_dir = Path(
            os.fsdecode(git(root, "rev-parse", "--absolute-git-dir").removesuffix(b"\n"))
        )
        directory = git_dir / "completion-evidence"
        directory.mkdir(exist_ok=True)
        manifest = args.manifest.resolve()
        key = hashlib.sha256(os.fsencode(manifest)).hexdigest()
        with (directory / f"{key}.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return verify(root, manifest, directory / f"{key}.json", args.action == "run")
    except (
        OSError,
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        subprocess.CalledProcessError,
    ) as error:
        print(f"Verification error: {error}", file=sys.stderr)
        print("NOT COMPLETE")
        return 1


if __name__ == "__main__":
    sys.exit(main())
