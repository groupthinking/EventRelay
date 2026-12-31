"""Read provider status and build local review workspaces for new official uploads.

Run on a trusted checkout with the web workspace installed. No git writes, deploys,
mutating provider API calls or AI requests. Keep evidence outside the checkout.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHANNELS = {
    "OpenAI": "UCXZCJLdBC09xxGZ6gcdrc6A",
    "VercelHQ": "UCLq8gNoee7oXM7MvTdjyQvA",
}
REPO = "groupthinking/EventRelay"


def command(*args, cwd=ROOT, timeout=60):
    env = os.environ.copy()
    for key in ("VERCEL_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"):
        env.pop(key, None)
    return subprocess.run(
        args,
        cwd=cwd,
        env=env,
        check=True,
        timeout=timeout,
        capture_output=True,
        text=True,
    ).stdout.strip()


def health(origin, edge):
    request = urllib.request.Request(
        origin + "/health",
        headers={"User-Agent": "UVAI-Workspace-Health/1.0 (+https://uvai.io)"},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        payload = json.load(response)
        server = response.headers.get("server", "").lower()
        ok = (
            response.geturl() == origin + "/health"
            and response.status == 200
            and payload.get("status") == "healthy"
            and payload.get("service") == "uvai-youtube-extension"
        )
        if edge:
            ok = ok and server == "cloudflare" and bool(response.headers.get("cf-ray"))
        return {
            "ok": ok,
            "status": response.status,
            "service": payload.get("service"),
            "server": server,
        }


def cloud_run():
    service = json.loads(
        command(
            "gcloud",
            "run",
            "services",
            "describe",
            "uvai-backend",
            "--project=uvai-730bb",
            "--region=us-central1",
            "--quiet",
            "--format=json(status.conditions,status.latestReadyRevisionName,status.latestCreatedRevisionName,status.traffic,status.url)",
        )
    )["status"]
    ready = next(c for c in service["conditions"] if c["type"] == "Ready")
    current = service["latestReadyRevisionName"]
    newest = service["latestCreatedRevisionName"]
    traffic = {
        t.get("revisionName"): t.get("percent", 0)
        for t in service["traffic"]
        if t.get("percent")
    }
    origin = service["url"]
    if origin != "https://uvai-backend-gpwz4wb5na-uc.a.run.app":
        raise ValueError("Unexpected origin")
    live = health(origin, False)
    return {
        "ok": live["ok"]
        and ready["status"] == "True"
        and current == newest
        and traffic.get(current) == 100,
        "origin": live,
        "traffic": traffic,
        "newest": newest,
        "ready": current,
        "reason": ready.get("reason"),
        "diskQuota": "ephemeral disk" in ready.get("message", "").lower(),
    }


def vercel(main):
    deployment = json.loads(
        command("vercel", "api", "/v13/deployments/uvai.io", "--scope", "garv1")
    )
    meta = deployment["meta"]
    sha = meta.get("githubCommitSha")
    return {
        "ok": deployment["name"] == "v0-uvai"
        and deployment["readyState"] == "READY"
        and deployment["target"] == "production"
        and sha == main
        and bool(main)
        and meta.get("githubCommitRepo") == "EventRelay"
        and meta.get("githubCommitOrg") == "groupthinking",
        "project": deployment["name"],
        "sha": sha,
        "deployment": deployment["id"],
        "state": deployment["readyState"],
    }


def github():
    sha = command("gh", "api", "repos/" + REPO + "/commits/main", "--jq", ".sha")
    return {"ok": bool(re.fullmatch("[0-9a-f]{40}", sha)), "main": sha}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_video(handle, channel, store):
    yt = [
        "yt-dlp",
        "--ignore-config",
        "--no-update",
        "--retries",
        "1",
        "--socket-timeout",
        "15",
    ]
    listing = json.loads(
        command(
            *yt,
            "--flat-playlist",
            "--playlist-end",
            "1",
            "-J",
            f"https://www.youtube.com/@{handle}/videos",
        )
    )
    video = listing["entries"][0]["id"]
    if listing["channel_id"] != channel or not re.fullmatch(
        r"[A-Za-z0-9_-]{11}", video
    ):
        raise ValueError("Unexpected channel or video identity")
    source = "https://www.youtube.com/watch?v=" + video
    artifact = store / video
    if not artifact.exists():
        if shutil.disk_usage(store).free < 2 * 1024**3:
            raise OSError("Low disk space")
        with tempfile.TemporaryDirectory(dir=store) as temp:
            work = Path(temp)
            fetch = [
                *yt,
                "--skip-download",
                "--no-playlist",
                "-o",
                str(work / "%(id)s.%(ext)s"),
            ]
            command(*fetch, "--write-info-json", source)
            try:
                command(
                    *fetch,
                    "--write-subs",
                    "--write-auto-subs",
                    "--sub-langs",
                    "en",
                    "--sub-format",
                    "vtt",
                    source,
                )
            except subprocess.CalledProcessError:
                # Never count missing subtitles as a full caption run.
                if not json.loads((work / f"{video}.info.json").read_text()).get(
                    "chapters"
                ):
                    raise
            built = work / "build"
            command(
                "node",
                "--import",
                "tsx",
                "scripts/video-workspace-proof.mjs",
                temp,
                video,
                str(built),
                cwd=ROOT / "apps/web",
                timeout=300,
            )
            final = work / "publish"
            final.mkdir()
            for name in ["browser-proof.json", "workspace.html"]:
                shutil.copyfile(built / name, final / name)
            final.rename(artifact)
    receipt = json.loads((artifact / "browser-proof.json").read_text())
    if (
        receipt["channelId"] != channel
        or receipt["sourceUrl"] != source
        or receipt["portableSha256"] != digest(artifact / "workspace.html")
    ):
        raise ValueError("Saved proof does not match the source")
    return {
        "ok": receipt["segments"] > 0,
        "video": video,
        "mode": receipt["mode"],
        "verifiedAt": receipt["verifiedAt"],
        "artifact": str(artifact / "workspace.html"),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("store", type=Path)
    parser.add_argument(
        "--revision",
        help="Require a clean checkout at this exact revision for scheduled builds",
    )
    args = parser.parse_args()
    os.umask(0o077)
    store = args.store.resolve()
    if store.is_relative_to(ROOT):
        parser.error("Choose an evidence directory outside the checkout")
    store.mkdir(parents=True, exist_ok=True)
    checks = {}

    def run(name, fn):
        try:
            checks[name] = fn()
        except Exception as exc:
            # Never write CLI stderr, headers, signed caption URLs or credentials into the status file.
            checks[name] = {"ok": False, "error": type(exc).__name__}
            if isinstance(exc, urllib.error.HTTPError):
                checks[name]["status"] = exc.code
            if isinstance(exc, subprocess.CalledProcessError):
                checks[name].update(command=Path(exc.cmd[0]).name, exit=exc.returncode)

    run("github", github)
    run("vercel", lambda: vercel(checks["github"].get("main")))
    run("cloudflare", lambda: health("https://api.uvai.io", True))
    run("gcp", cloud_run)
    sha = command("git", "rev-parse", "HEAD")
    trusted = not args.revision or (
        args.revision == sha and not command("git", "status", "--porcelain")
    )
    checks["desktop"] = {"ok": trusted, "sha": sha}
    if trusted:
        for handle, channel in CHANNELS.items():
            run(handle, lambda h=handle, c=channel: check_video(h, c, store))
    timestamp = dt.datetime.now(dt.UTC)
    report = {
        "checked": timestamp.isoformat(),
        "checks": checks,
        "attention": [key for key, check in checks.items() if not check["ok"]],
    }
    data = json.dumps(report, indent=2) + "\n"
    with tempfile.NamedTemporaryFile("w", dir=store, delete=False) as f:
        f.write(data)
    Path(f.name).replace(store / "latest.json")
    with (store / "history.jsonl").open("a") as log:
        log.write(json.dumps(report) + "\n")
    print(data, end="")
    return int(bool(report["attention"]))


if __name__ == "__main__":
    raise SystemExit(main())
