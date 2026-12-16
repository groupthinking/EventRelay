import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

from scripts.ci import agent_inventory

SETUP_STEPS = (
    Path(__file__).resolve().parents[2] / ".github/workflows/copilot-setup-steps.yml"
)
INVENTORY_STEP = "Inventory active agents and automations"
EXPOSE_STEP = "Expose inventory to the agent"


def _run_setup_step(tmp_path, workspace, name):
    """Run one copilot-setup-steps shell step the way the Copilot runner does."""
    steps = yaml.safe_load(SETUP_STEPS.read_text())["jobs"]["copilot-setup-steps"][
        "steps"
    ]
    step = next(step for step in steps if step.get("name") == name)
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    if not (bin_dir / "python").exists():
        (bin_dir / "python").symlink_to(sys.executable)
    runner_temp = tmp_path / "runner-temp"
    runner_temp.mkdir(exist_ok=True)
    env = {
        **os.environ,
        "PATH": f"{bin_dir}{os.pathsep}{os.environ.get('PATH', '')}",
        "RUNNER_TEMP": str(runner_temp),
        "GITHUB_WORKSPACE": str(workspace),
    }
    return subprocess.run(
        ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", step["run"]],
        cwd=workspace,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )


def _git(workspace, *args):
    return subprocess.run(
        ["git", *args], cwd=workspace, check=True, capture_output=True, text=True
    ).stdout.strip()


def _checkout(tmp_path, linked_worktree=False):
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    _git(workspace, "init", "-q")
    _git(
        workspace,
        "-c",
        "user.name=Inventory Test",
        "-c",
        "user.email=inventory@example.invalid",
        "commit",
        "--allow-empty",
        "-qm",
        "Initial test checkout",
    )
    if linked_worktree:
        linked_path = tmp_path / "linked workspace"
        _git(workspace, "worktree", "add", "--detach", str(linked_path), "HEAD")
        workspace = linked_path
    return workspace


def _exclude_file(workspace):
    exclude = Path(_git(workspace, "rev-parse", "--git-path", "info/exclude"))
    return workspace / exclude


@pytest.mark.parametrize("linked_worktree", [False, True])
def test_setup_steps_tolerate_checkout_that_predates_inventory_script(
    tmp_path, linked_worktree
):
    # Copilot runs the default branch's setup steps against the PR head, which
    # may be a branch created before scripts/ci/agent_inventory.py existed.
    workspace = _checkout(tmp_path, linked_worktree)
    exclude = _exclude_file(workspace)
    original_exclude = "# Existing local exclusions\n/user-local.txt"
    exclude.write_text(original_exclude)
    (workspace / "user-local.txt").write_text("Keep this ignored.\n")

    inventory_step = _run_setup_step(tmp_path, workspace, INVENTORY_STEP)
    expose_step = _run_setup_step(tmp_path, workspace, EXPOSE_STEP)

    assert inventory_step.returncode == 0, inventory_step.stderr
    assert "::warning::" in inventory_step.stdout
    assert expose_step.returncode == 0, expose_step.stderr
    inventory = (workspace / ".agent-inventory.md").read_text()
    assert inventory.startswith("# Agent inventory")
    assert "unavailable" in inventory.lower()
    assert (
        _git(workspace, "check-ignore", ".agent-inventory.md") == ".agent-inventory.md"
    )
    _git(workspace, "add", "--all")
    assert _git(workspace, "status", "--porcelain") == ""
    assert exclude.read_text().startswith(original_exclude + "\n")

    repeated = _run_setup_step(tmp_path, workspace, INVENTORY_STEP)
    assert repeated.returncode == 0, repeated.stderr
    repeated_exposure = _run_setup_step(tmp_path, workspace, EXPOSE_STEP)
    assert repeated_exposure.returncode == 0, repeated_exposure.stderr
    assert exclude.read_text().splitlines().count("/.agent-inventory.md") == 1


@pytest.mark.parametrize("linked_worktree", [False, True])
@pytest.mark.parametrize("has_ignore", [False, True])
def test_setup_steps_expose_inventory_when_script_is_present(
    tmp_path, linked_worktree, has_ignore
):
    workspace = _checkout(tmp_path, linked_worktree)
    exclude = _exclude_file(workspace)
    original = exclude.read_bytes()
    if has_ignore:
        (workspace / ".gitignore").write_text(".agent-inventory.md\n")
    script = workspace / "scripts" / "ci" / "agent_inventory.py"
    script.parent.mkdir(parents=True)
    script.write_text(
        "import os\nfrom pathlib import Path\n"
        "(Path(os.environ['RUNNER_TEMP']) / 'agent-inventory.md').write_text("
        "'# Agent inventory\\nLive fixture result\\n')\n"
    )
    _git(workspace, "add", "--all")
    before = _git(workspace, "write-tree")
    result = _run_setup_step(tmp_path, workspace, INVENTORY_STEP)
    assert result.returncode == 0, result.stderr
    assert "::warning::" not in result.stdout
    exposed = _run_setup_step(tmp_path, workspace, EXPOSE_STEP)
    assert exposed.returncode == 0, exposed.stderr
    assert (workspace / ".agent-inventory.md").read_text() == (
        "# Agent inventory\nLive fixture result\n"
    )
    _git(workspace, "add", "--all")
    assert _git(workspace, "write-tree") == before
    if has_ignore:
        assert exclude.read_bytes() == original


@pytest.mark.parametrize(
    "conflict", ["tracked", "untracked", "symlink", "directory", "negated"]
)
def test_exposure_preserves_checkout_when_inventory_cannot_be_ignored(
    tmp_path, conflict
):
    workspace = _checkout(tmp_path)
    target = workspace / ".agent-inventory.md"
    if conflict in ("tracked", "untracked"):
        target.write_text("existing content\n")
    elif conflict == "symlink":
        other = workspace / "notes.md"
        other.write_text("existing content\n")
        target.symlink_to(other.name)
        (workspace / ".gitignore").write_text(".agent-inventory.md\n")
    elif conflict == "directory":
        target.mkdir()
    else:
        (workspace / ".gitignore").write_text("!/.agent-inventory.md\n")
    if conflict == "tracked":
        _git(workspace, "add", ".agent-inventory.md")
    before = _git(workspace, "status", "--porcelain")

    result = _run_setup_step(tmp_path, workspace, INVENTORY_STEP)
    assert result.returncode == 0, result.stderr
    exposed = _run_setup_step(tmp_path, workspace, EXPOSE_STEP)
    assert exposed.returncode != 0
    assert "::error::" in exposed.stdout
    if conflict == "negated":
        assert not target.exists()
    elif conflict == "directory":
        assert not list(target.iterdir())
    else:
        assert target.read_text() == "existing content\n"
    assert _git(workspace, "status", "--porcelain") == before


@pytest.mark.parametrize("output", ["missing", "empty", "blank", "directory", "link"])
def test_setup_requires_a_fresh_inventory_report(tmp_path, output):
    workspace = _checkout(tmp_path)
    # Reuse the runner directory after an older checkout produced a fallback.
    first = _run_setup_step(tmp_path, workspace, INVENTORY_STEP)
    assert first.returncode == 0, first.stderr
    report = tmp_path / "runner-temp" / "agent-inventory.md"
    assert "unavailable" in report.read_text().lower()

    script = workspace / "scripts" / "ci" / "agent_inventory.py"
    script.parent.mkdir(parents=True)
    operations = {
        "missing": "pass",
        "empty": "report.write_text('')",
        "blank": "report.write_text('  \\n')",
        "directory": "report.unlink(missing_ok=True)\nreport.mkdir()",
        "link": "report.unlink(missing_ok=True)\nreport.symlink_to(__file__)",
    }
    script.write_text(
        "import sys\nfrom pathlib import Path\n"
        "report = Path(sys.argv[2]) / 'agent-inventory.md'\n"
        + operations[output]
        + "\n"
    )
    result = _run_setup_step(tmp_path, workspace, INVENTORY_STEP)

    assert result.returncode != 0
    assert "::error::" in result.stdout
    assert not (workspace / ".agent-inventory.md").exists()


def test_setup_steps_still_fail_when_inventory_script_errors(tmp_path):
    workspace = tmp_path / "workspace"
    script = workspace / "scripts" / "ci" / "agent_inventory.py"
    script.parent.mkdir(parents=True)
    script.write_text("raise SystemExit(3)\n")

    result = _run_setup_step(tmp_path, workspace, INVENTORY_STEP)

    assert result.returncode == 3


def test_workflow_footprint_reads_quoted_keys_and_only_event_keys(
    tmp_path, monkeypatch
):
    workflows = tmp_path / ".github" / "workflows"
    workflows.mkdir(parents=True)
    (workflows / "quoted.yml").write_text(
        "name: Quoted\n"
        '"on":\n'
        "  pull_request:\n"
        "    types: [opened]\n"
        "  workflow_dispatch:\n"
        "    inputs:\n"
        "      notes:\n"
        '        description: "issues is discussed here"\n'
        "jobs:\n"
        "  build:\n"
        "    runs-on: ubuntu-latest\n"
    )
    (workflows / "last.yml").write_text(
        "name: Last\n'on':\n  push:\n  schedule:\n    - cron: daily\n"
    )
    monkeypatch.setattr(agent_inventory, "ROOT", tmp_path)

    footprint = agent_inventory.workflow_footprint()

    assert footprint == [
        {"workflow": "last.yml", "triggers": ["push", "schedule"]},
        {"workflow": "quoted.yml", "triggers": ["pull_request", "workflow_dispatch"]},
    ]


def test_inventory_paginates_prs_includes_assigned_agents_and_marks_failed_runs(
    tmp_path, monkeypatch, capsys
):
    workflows = tmp_path / ".github" / "workflows"
    workflows.mkdir(parents=True)
    (workflows / "fallback.yml").write_text(
        'name: Fallback\n"on":\n  workflow_dispatch:\n'
    )
    first_page = [
        {
            "number": 20,
            "title": "Assigned work",
            "user": {"login": "groupthinking", "type": "User"},
            "assignees": [{"login": "Copilot", "type": "Bot"}],
        }
    ]
    second_page = [
        {
            "number": 80,
            "title": "Bot-authored work",
            "user": {"login": "worker[bot]", "type": "Bot"},
            "assignees": [],
        }
    ]
    calls = []

    def fake_run(command, **kwargs):
        calls.append(command)
        if command[1:3] == ["api", "--paginate"]:
            endpoint = command[-1]
            if "/pulls?" in endpoint:
                return subprocess.CompletedProcess(
                    command, 0, json.dumps([first_page, second_page]), ""
                )
            if "/issues?" in endpoint:
                return subprocess.CompletedProcess(command, 0, json.dumps([[]]), "")
        if command[1:3] == ["run", "list"]:
            raise subprocess.CalledProcessError(1, command, stderr="API unavailable")
        raise AssertionError(f"Unexpected command: {command}")

    monkeypatch.setattr(agent_inventory.subprocess, "run", fake_run)
    monkeypatch.setattr(agent_inventory, "ROOT", tmp_path)
    monkeypatch.setenv("GITHUB_REPOSITORY", "groupthinking/EventRelay")
    monkeypatch.setattr(
        "sys.argv", ["agent_inventory.py", "--out", str(tmp_path / "out")]
    )

    agent_inventory.main()

    markdown = (tmp_path / "out" / "agent-inventory.md").read_text()
    inventory = json.loads((tmp_path / "out" / "agent-inventory.json").read_text())
    assert "Copilot: #20" in markdown
    assert "worker[bot]: #80" in markdown
    assert "## Workflows that ran recently\n- unavailable" in markdown
    assert inventory["active_bot_prs"]["Copilot"][0]["pr"] == 20
    assert inventory["active_bot_prs"]["worker[bot]"][0]["pr"] == 80
    assert inventory["recently_running_workflows"] is None
    assert inventory["live_data_available"] is False
    assert "- fallback.yml: workflow_dispatch" in markdown
    assert any("pulls?" in " ".join(call) and "--paginate" in call for call in calls)
    assert any("issues?" in " ".join(call) and "--paginate" in call for call in calls)
    assert capsys.readouterr().out == f"{markdown}\n"


def test_inventory_reports_failed_claim_lookup_as_unavailable(
    tmp_path, monkeypatch, capsys
):
    pr_page = [
        {
            "number": 21,
            "title": "Bot work",
            "user": {"login": "helper[bot]", "type": "Bot"},
            "assignees": [],
        }
    ]

    def fake_run(command, **kwargs):
        if command[1:3] == ["api", "--paginate"]:
            if "/pulls?" in command[-1]:
                return subprocess.CompletedProcess(
                    command, 0, json.dumps([pr_page]), ""
                )
            raise subprocess.CalledProcessError(1, command, stderr="API unavailable")
        if command[1:3] == ["run", "list"]:
            return subprocess.CompletedProcess(
                command,
                0,
                json.dumps([{"workflowName": "CI"}]),
                "",
            )
        raise AssertionError(f"Unexpected command: {command}")

    monkeypatch.setattr(agent_inventory.subprocess, "run", fake_run)
    monkeypatch.setattr(agent_inventory, "ROOT", tmp_path)
    monkeypatch.setenv("GITHUB_REPOSITORY", "groupthinking/EventRelay")
    monkeypatch.setattr(
        "sys.argv", ["agent_inventory.py", "--out", str(tmp_path / "out")]
    )

    agent_inventory.main()

    markdown = (tmp_path / "out" / "agent-inventory.md").read_text()
    inventory = json.loads((tmp_path / "out" / "agent-inventory.json").read_text())
    assert "## Issues labelled `agent:claimed`\n- unavailable" in markdown
    assert "## Workflows that ran recently\n- CI" in markdown
    assert inventory["claimed_issues"] is None
    assert inventory["live_data_available"] is False
    assert capsys.readouterr().out == f"{markdown}\n"
