import json
import subprocess

from scripts.ci import agent_inventory


def test_workflow_footprint_reads_quoted_keys_and_only_event_keys(
    tmp_path, monkeypatch
):
    workflows = tmp_path / ".github" / "workflows"
    workflows.mkdir(parents=True)
    (workflows / "quoted.yml").write_text(
        'name: Quoted\n'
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
        "name: Last\n"
        "'on':\n"
        "  push:\n"
        "  schedule:\n"
        "    - cron: daily\n"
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
