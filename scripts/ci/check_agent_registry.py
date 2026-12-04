#!/usr/bin/env python3
"""Fail if a scheduled or *.lock.yml workflow is not listed in .github/agent-registry.json."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
registry = json.loads((ROOT / ".github" / "agent-registry.json").read_text())
owned = {o for a in registry["agents"] for o in a.get("owns", [])}
owned_text = " ".join(owned)

missing = []
for wf in sorted((ROOT / ".github" / "workflows").glob("*.yml")):
    automated = wf.name.endswith(".lock.yml") or re.search(
        r"^\s{2}schedule:", wf.read_text(errors="ignore"), re.M
    )
    if automated and wf.name not in owned_text:
        missing.append(wf.name)

if missing:
    for name in missing:
        print(f"::error::{name} is automated but not registered in .github/agent-registry.json")
    sys.exit(1)
print("agent registry covers all automated workflows")
