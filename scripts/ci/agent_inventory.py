#!/usr/bin/env python3
"""Inventory which agents/bots and automations are active on this repo.

Run at Copilot agent setup so the agent can avoid duplicating work (double spend)
that another bot or workflow already owns. Bots cannot be queried live, so this
reads their observable footprint: workflows, declared registry, recent activity
and open claims. Stdlib only; needs `gh` and GH_TOKEN for the live sections.

Usage: agent_inventory.py [--out DIR]
"""
import argparse
import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REGISTRY = ROOT / ".github" / "agent-registry.json"
CLAIM_LABEL = "agent:claimed"


def gh(*args):
    try:
        out = subprocess.run(
            ["gh", *args], capture_output=True, text=True, timeout=60, check=True
        ).stdout
        return json.loads(out) if out.strip() else []
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def workflow_footprint():
    found = []
    for wf in sorted((ROOT / ".github" / "workflows").glob("*.yml")):
        text = wf.read_text(errors="ignore")
        on = re.search(r"^on:\s*(.*?)(?=^\S)", text, re.S | re.M)
        block = on.group(1) if on else ""
        triggers = sorted(
            set(re.findall(r"^\s{2}([a-z_]+):", block, re.M))
            | set(re.findall(r"\b(schedule|workflow_dispatch|issues|pull_request|push)\b", block))
        )
        found.append({"workflow": wf.name, "triggers": triggers})
    return found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.environ.get("RUNNER_TEMP", "/tmp"))
    args = ap.parse_args()
    repo = os.environ.get("GITHUB_REPOSITORY", "groupthinking/EventRelay")

    registry = json.loads(REGISTRY.read_text()) if REGISTRY.exists() else {"agents": []}

    prs = gh("pr", "list", "-R", repo, "--state", "open", "--limit", "50",
             "--json", "number,title,author,isDraft,labels")
    bots = {}
    for pr in prs or []:
        author = pr["author"]
        login = author.get("login", "")
        if author.get("is_bot") or login.startswith("app/") or login.endswith("[bot]") or "copilot" in login.lower():
            bots.setdefault(login, []).append({"pr": pr["number"], "title": pr["title"]})

    claims = gh("issue", "list", "-R", repo, "--label", CLAIM_LABEL, "--state", "open",
                "--json", "number,title,assignees")
    runs = gh("run", "list", "-R", repo, "--limit", "30",
              "--json", "workflowName,status,event,createdAt")
    active_workflows = sorted({r["workflowName"] for r in runs or []})

    inventory = {
        "declared_agents": registry.get("agents", []),
        "active_bot_prs": bots,
        "claimed_issues": claims,
        "recently_running_workflows": active_workflows,
        "workflow_triggers": workflow_footprint(),
        "live_data_available": all(data is not None for data in (prs, claims, runs)),
    }

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "agent-inventory.json").write_text(json.dumps(inventory, indent=2))

    lines = ["# Agent inventory (check before starting work)", ""]
    lines.append("## Declared agents and what they own")
    for a in inventory["declared_agents"]:
        lines.append(f"- **{a['name']}**: owns {', '.join(a.get('owns', []))}")
    lines += ["", "## Bots with open PRs"]
    if prs is None:
        lines.append("- unavailable (GitHub query failed)")
    else:
        lines += [f"- {k}: " + ", ".join(f"#{p['pr']}" for p in v) for k, v in bots.items()] or ["- none"]
    lines += ["", f"## Issues labelled `{CLAIM_LABEL}`"]
    if claims is None:
        lines.append("- unavailable (GitHub query failed)")
    else:
        lines += [f"- #{c['number']} {c['title']}" for c in claims] or ["- none"]
    lines += ["", "## Workflows that ran recently", *[f"- {w}" for w in active_workflows]]
    if runs is None:
        lines.append("- unavailable (GitHub query failed)")
    md = "\n".join(lines) + "\n"
    (out / "agent-inventory.md").write_text(md)
    print(md)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as f:
            f.write(md)


if __name__ == "__main__":
    main()
