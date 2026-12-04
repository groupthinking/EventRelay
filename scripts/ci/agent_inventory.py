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


def gh_api(endpoint):
    try:
        out = subprocess.run(
            ["gh", "api", "--paginate", "--slurp", endpoint],
            capture_output=True,
            text=True,
            timeout=60,
            check=True,
        ).stdout
        pages = json.loads(out) if out.strip() else []
        if not isinstance(pages, list) or any(
            not isinstance(page, list) for page in pages
        ):
            return None
        return [item for page in pages for item in page]
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def workflow_footprint():
    found = []
    for wf in sorted((ROOT / ".github" / "workflows").glob("*.yml")):
        lines = wf.read_text(errors="ignore").splitlines()
        triggers = set()
        for index, line in enumerate(lines):
            on = re.match(
                r"^(?P<indent> *)[\"']?on[\"']?\s*:\s*(?P<value>.*)$", line
            )
            if not on:
                continue
            parent_indent = len(on.group("indent"))
            value = on.group("value").split("#", 1)[0].strip()
            if value:
                if value.startswith("["):
                    triggers.update(
                        re.findall(r"[\"']?([A-Za-z0-9_-]+)[\"']?", value)
                    )
                elif value.startswith("{"):
                    triggers.update(re.findall(r"([A-Za-z0-9_-]+)\s*:", value))
                else:
                    triggers.add(value)
                continue

            event_indent = None
            for child_line in lines[index + 1 :]:
                stripped = child_line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                indent = len(child_line) - len(child_line.lstrip(" "))
                if indent <= parent_indent:
                    break
                if event_indent is None:
                    event_indent = indent
                if indent != event_indent:
                    continue
                event = re.match(
                    r"^(?:'([^']+)'|\"([^\"]+)\"|([A-Za-z0-9_-]+))\s*:",
                    stripped,
                )
                if event:
                    triggers.add(next(group for group in event.groups() if group))
        found.append({"workflow": wf.name, "triggers": sorted(triggers)})
    return found


def is_agent(login, account):
    return (
        account.get("type") == "Bot"
        or login.startswith("app/")
        or login.endswith("[bot]")
        or "copilot" in login.lower()
    )


def collect_inventory(repo, registry):
    prs = gh_api(f"repos/{repo}/pulls?state=open&per_page=100")
    bots = None
    if prs is not None:
        bots = {}
        for pr in prs:
            actors = [pr.get("user") or {}, *pr.get("assignees", [])]
            for actor in actors:
                login = actor.get("login", "")
                if login and is_agent(login, actor):
                    entries = bots.setdefault(login, [])
                    if not any(entry["pr"] == pr["number"] for entry in entries):
                        entries.append({"pr": pr["number"], "title": pr["title"]})

    claims = gh_api(
        f"repos/{repo}/issues?state=open&labels=agent%3Aclaimed&per_page=100"
    )
    if claims is not None:
        claims = [issue for issue in claims if "pull_request" not in issue]

    runs = gh(
        "run",
        "list",
        "-R",
        repo,
        "--limit",
        "30",
        "--json",
        "workflowName,status,event,createdAt",
    )
    active_workflows = (
        sorted({run["workflowName"] for run in runs}) if runs is not None else None
    )

    return {
        "declared_agents": registry.get("agents", []),
        "active_bot_prs": bots,
        "claimed_issues": claims,
        "recently_running_workflows": active_workflows,
        "workflow_triggers": workflow_footprint(),
        "live_data_available": all(
            result is not None for result in (prs, claims, runs)
        ),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.environ.get("RUNNER_TEMP", "/tmp"))
    args = ap.parse_args()
    repo = os.environ.get("GITHUB_REPOSITORY", "groupthinking/EventRelay")

    registry = json.loads(REGISTRY.read_text()) if REGISTRY.exists() else {"agents": []}
    inventory = collect_inventory(repo, registry)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "agent-inventory.json").write_text(json.dumps(inventory, indent=2))

    lines = ["# Agent inventory (check before starting work)", ""]
    lines.append("## Declared agents and what they own")
    for a in inventory["declared_agents"]:
        lines.append(f"- **{a['name']}**: owns {', '.join(a.get('owns', []))}")
    lines += ["", "## Bots with open PRs"]
    bots = inventory["active_bot_prs"]
    if bots is None:
        lines.append("- unavailable")
    else:
        lines += [
            f"- {login}: " + ", ".join(f"#{pr['pr']}" for pr in prs)
            for login, prs in bots.items()
        ]
        if not bots:
            lines.append("- none")
    lines += ["", f"## Issues labelled `{CLAIM_LABEL}`"]
    claims = inventory["claimed_issues"]
    if claims is None:
        lines.append("- unavailable")
    else:
        lines += [f"- #{claim['number']} {claim['title']}" for claim in claims]
        if not claims:
            lines.append("- none")
    lines += ["", "## Workflows that ran recently"]
    active_workflows = inventory["recently_running_workflows"]
    if active_workflows is None:
        lines.append("- unavailable")
    else:
        lines += [f"- {workflow}" for workflow in active_workflows] or ["- none"]
    lines += ["", "## Workflow triggers (local scan)"]
    lines += [
        f"- {workflow['workflow']}: "
        f"{', '.join(workflow['triggers']) or 'none detected'}"
        for workflow in inventory["workflow_triggers"]
    ] or ["- none found"]
    if not inventory["live_data_available"]:
        lines += [
            "",
            "_Some live GitHub data is unavailable; see the affected sections above._",
        ]
    md = "\n".join(lines) + "\n"
    (out / "agent-inventory.md").write_text(md)
    print(md)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as f:
            f.write(md)


if __name__ == "__main__":
    main()
