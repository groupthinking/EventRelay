from __future__ import annotations

import json
import re
from pathlib import Path

import conftest as suite_conftest
import yaml

try:
    import tomllib
except ModuleNotFoundError:  # pragma: no cover - Python 3.10 compatibility
    import tomli as tomllib

ROOT = Path(__file__).resolve().parents[2]


def _load_yaml(path: Path) -> dict:
    assert path.exists(), f"Expected file to exist: {path}"
    return yaml.safe_load(path.read_text())


def _load_frontmatter(path: Path) -> dict:
    text = path.read_text()
    assert text.startswith("---\n"), f"Expected YAML frontmatter: {path}"
    frontmatter, _body = text[4:].split("\n---\n", maxsplit=1)
    return yaml.safe_load(frontmatter)


def test_coverage_workflow_is_authoritative() -> None:
    workflow = _load_yaml(ROOT / ".github/workflows/coverage.yml")
    job = workflow["jobs"]["coverage"]
    steps = job["steps"]
    run_step = next(
        step for step in steps if step.get("name") == "Run tests with coverage"
    )
    artifact_step = next(
        step for step in steps if step.get("name") == "Upload coverage artifacts"
    )
    config = tomllib.loads((ROOT / "pyproject.toml").read_text())
    coverage_report = config["tool"]["coverage"]["report"]
    pytest_addopts = config["tool"]["pytest"]["ini_options"]["addopts"]

    assert 0 < int(job["timeout-minutes"]) <= 45
    assert "continue-on-error" not in job
    assert "continue-on-error" not in run_step
    run_script = run_step["run"]
    assert "pytest tests/" in run_script
    assert "--cov=src/youtube_extension" in run_script
    assert "--cov-fail-under=84.2" in run_script
    assert "--cov-fail-under" not in pytest_addopts
    assert "--timeout=120" in run_script
    assert (
        ".[dev,youtube]"
        in next(step for step in steps if step.get("name") == "Install dependencies")[
            "run"
        ]
    )
    assert 84.1766 <= float(coverage_report["fail_under"]) <= 90
    assert int(coverage_report["precision"]) >= 4
    for suppression in ("|| true", "set +e"):
        assert suppression not in run_script
    assert artifact_step["if"] == "always()"
    assert "--cov-report=json:reports/coverage.json" in run_script
    assert "reports/coverage.json" in artifact_step["with"]["path"]
    assert artifact_step["with"]["if-no-files-found"] == "error"


def test_ci_installs_the_authoritative_python_environment() -> None:
    workflow = _load_yaml(ROOT / ".github/workflows/ci.yml")
    steps = workflow["jobs"]["test"]["steps"]
    lock_check = next(step for step in steps if step.get("name") == "Check lockfile")
    install = next(
        step for step in steps if step.get("name") == "Install locked dependencies"
    )
    run_tests = next(step for step in steps if step.get("name") == "Run tests")
    offline_tests = next(
        step for step in steps
        if step.get("name") == "Offline MCP inventory and approval regressions"
    )
    install_script = install["run"]
    test_script = run_tests["run"]

    assert steps.index(lock_check) < steps.index(install) < steps.index(run_tests)
    assert steps.index(install) < steps.index(offline_tests)
    assert install_script == (
        'uv sync --locked --python "${{ matrix.python-version }}" '
        "--extra dev --extra youtube"
    )
    assert not install.get("continue-on-error", False)
    assert test_script.startswith("PYTHONPATH=src .venv/bin/python -m pytest ")
    assert offline_tests["run"].startswith(".venv/bin/python -m pytest ")
    assert "--timeout=120" in test_script
    assert "--cov=src/youtube_extension" in test_script
    # The unit-only CI job must NOT enforce the full-suite baseline: 84.2%
    # (6,525 / 7,748 statements measured; floor set just below to absorb flakiness)
    # is measured over the complete `tests/` suite
    # in coverage.yml. Enforcing it on this reduced scope, against the same
    # package-wide denominator, would fail every run. coverage.yml is authoritative.
    assert "--cov-fail-under=0" in test_script
    assert "--override-ini" not in test_script
    for suppression in ("|| true", "2>/dev/null", "set +e"):
        assert suppression not in install_script


def test_ci_typecheck_and_lint_jobs_are_blocking() -> None:
    workflow = _load_yaml(ROOT / ".github/workflows/ci.yml")
    typecheck = next(
        step
        for step in workflow["jobs"]["build"]["steps"]
        if "type-check" in step.get("name", "")
    )
    python_job = workflow["jobs"]["lint-python"]
    python_lint = next(
        step for step in python_job["steps"] if "ruff check" in step.get("run", "")
    )
    frontend_job = workflow["jobs"]["lint-frontend"]
    frontend_lint = next(
        step for step in frontend_job["steps"] if "npm run lint" in step.get("run", "")
    )

    assert not typecheck.get("continue-on-error", False)
    assert not python_job.get("continue-on-error", False)
    assert not python_lint.get("continue-on-error", False)
    assert not frontend_job.get("continue-on-error", False)
    assert not frontend_lint.get("continue-on-error", False)
    assert "ruff==0.17.3" in next(
        step["run"] for step in python_job["steps"] if "pip install" in step.get("run", "")
    )
    assert "src/youtube_extension/backend/" not in python_lint["run"]
    assert "src/youtube_extension/main.py" in python_lint["run"]
    assert "ruff check src/youtube_extension/ --select F821" in python_lint["run"]
    assert "F821" not in python_lint["run"].splitlines()[0]


def test_coverage_documentation_matches_the_enforced_floor() -> None:
    workflow_readme = (ROOT / ".github/workflows/README.md").read_text()
    coverage_workflow = _load_yaml(ROOT / ".github/workflows/coverage.yml")
    coverage_step = next(
        step
        for step in coverage_workflow["jobs"]["coverage"]["steps"]
        if step.get("name") == "Run tests with coverage"
    )

    assert "--cov-fail-under=84.2" in coverage_step["run"]
    assert "84.2%" in workflow_readme
    assert "--cov-fail-under=90" not in workflow_readme


def test_ci_runs_supported_python_matrix_with_immutable_actions() -> None:
    workflow = _load_yaml(ROOT / ".github/workflows/ci.yml")
    workflow_on = workflow.get("on", workflow.get(True))
    test_job = workflow["jobs"]["test"]
    setup_python_steps = [
        step
        for step in test_job["steps"]
        if str(step.get("uses", "")).startswith("actions/setup-python@")
    ]
    assert len(setup_python_steps) == 1
    setup_python = setup_python_steps[0]
    run_tests = next(
        step for step in test_job["steps"] if step.get("name") == "Run tests"
    )
    lock_check = next(
        step for step in test_job["steps"] if step.get("name") == "Check lockfile"
    )

    assert workflow_on["push"]["branches"] == ["main"]
    assert workflow_on["pull_request"] is None
    assert test_job.get("if") is None
    assert test_job["strategy"] == {
        "fail-fast": False,
        "matrix": {"python-version": ["3.11", "3.12"]},
    }
    python_versions = test_job["strategy"]["matrix"]["python-version"]
    assert python_versions == [
        "3.11",
        "3.12",
    ]
    assert test_job["name"] == "test (Python ${{ matrix.python-version }})"
    merge_policy = (ROOT / "MERGE_POLICY.md").read_text()
    for python_version in python_versions:
        assert f"`test (Python {python_version})`" in merge_policy
    assert setup_python["with"]["python-version"] == "${{ matrix.python-version }}"
    assert lock_check.get("if") is None
    assert not lock_check.get("continue-on-error", False)
    assert lock_check["run"] == "uv lock --check"
    assert run_tests.get("if") is None
    test_script = run_tests["run"]
    assert test_script == (
        "PYTHONPATH=src .venv/bin/python -m pytest tests/unit/ -v --timeout=120 "
        "--cov=src/youtube_extension --cov-fail-under=0 "
        '--ignore=tests/unit/test_transcript_action_workflow.py -k "not integration"'
    )
    assert not test_job.get("continue-on-error", False)
    assert not run_tests.get("continue-on-error", False)
    for suppression in ("|| true", "set +e", "--collect-only"):
        assert suppression not in test_script

    project = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]
    assert project["requires-python"] == ">=3.11,<3.13"
    assert "Pillow>=13.0.0" in project["dependencies"]

    dockerfile = (ROOT / "Dockerfile").read_text()
    assert dockerfile.count("FROM python:3.11-slim") == 2

    immutable_action = re.compile(r"^[^@\s]+@[0-9a-f]{40}$")
    immutable_container = re.compile(r"^docker://[^@\s]+@sha256:[0-9a-f]{64}$")
    immutable_image = re.compile(r"^[^@\s]+@sha256:[0-9a-f]{64}$")

    def assert_immutable_uses(uses: str) -> None:
        if uses.startswith("./"):
            return
        if uses.startswith("docker://"):
            assert immutable_container.fullmatch(uses), uses
            return
        assert immutable_action.fullmatch(uses), uses

    for job in workflow["jobs"].values():
        reusable_workflow = job.get("uses")
        if reusable_workflow:
            assert_immutable_uses(reusable_workflow)
        container = job.get("container")
        if container:
            image = container if isinstance(container, str) else container["image"]
            assert immutable_image.fullmatch(image), image
        for service in job.get("services", {}).values():
            image = service if isinstance(service, str) else service["image"]
            assert immutable_image.fullmatch(image), image
        for step in job.get("steps", []):
            uses = step.get("uses")
            if uses:
                assert_immutable_uses(uses)


def test_obsolete_agentic_verification_loop_removed() -> None:
    assert not (ROOT / ".github/agentic/verification-loop.aw.yml").exists()


def test_focused_coverage_controller_can_read_authoritative_runs() -> None:
    workflow = _load_frontmatter(
        ROOT / ".github/workflows/focused-coverage-controller.md"
    )
    toolsets = workflow["tools"]["github"]["toolsets"]
    credential_gate = next(
        step
        for step in workflow["pre-agent-steps"]
        if step.get("name") == "Require dedicated Codex credential"
    )

    assert "actions" in toolsets
    assert credential_gate["env"]["CODEX_API_KEY"] == "${{ secrets.CODEX_API_KEY }}"
    assert "Dedicated CODEX_API_KEY is required" in credential_gate["run"]
    assert "OPENAI_API_KEY" not in credential_gate["run"]
    assert workflow["permissions"]["contents"] == "read"
    assert workflow["permissions"]["pull-requests"] == "read"

    source = (ROOT / ".github/workflows/focused-coverage-controller.md").read_text()
    assert "Focused Coverage Controller (read-only canary)" in source
    assert "do not commit, push, or mutate branches" in source
    assert "requires a separate approved GitHub App canary" in source


def test_ci_investigator_workflow_removed() -> None:
    """CI Investigator was retired (noise-only output); sources must stay gone."""
    assert not (ROOT / ".github/workflows/eventrelay-ci-investigator.md").exists()
    assert not (ROOT / ".github/workflows/eventrelay-ci-investigator.lock.yml").exists()


def test_live_smoke_modules_are_excluded_before_import(monkeypatch) -> None:
    monkeypatch.delenv("RUN_LIVE_E2E", raising=False)
    monkeypatch.delenv("RUN_LIVE_DEPLOY", raising=False)

    assert len(suite_conftest._LIVE_E2E_TESTS) == 8
    assert suite_conftest._LIVE_DEPLOY_TESTS < suite_conftest._LIVE_E2E_TESTS
    for relative_path in suite_conftest._LIVE_E2E_TESTS:
        assert suite_conftest.pytest_ignore_collect(
            ROOT / "tests" / relative_path, None
        ), relative_path

    assert not suite_conftest.pytest_ignore_collect(
        ROOT / "tests/unit/test_video_utils.py", None
    )


def test_live_deployment_requires_a_second_explicit_opt_in(monkeypatch) -> None:
    monkeypatch.setenv("RUN_LIVE_E2E", "1")
    monkeypatch.delenv("RUN_LIVE_DEPLOY", raising=False)

    for relative_path in suite_conftest._LIVE_DEPLOY_TESTS:
        assert suite_conftest.pytest_ignore_collect(
            ROOT / "tests" / relative_path, None
        ), relative_path

    non_deploy = suite_conftest._LIVE_E2E_TESTS - suite_conftest._LIVE_DEPLOY_TESTS
    for relative_path in non_deploy:
        assert not suite_conftest.pytest_ignore_collect(
            ROOT / "tests" / relative_path, None
        ), relative_path

    monkeypatch.setenv("RUN_LIVE_DEPLOY", "1")
    for relative_path in suite_conftest._LIVE_DEPLOY_TESTS:
        assert not suite_conftest.pytest_ignore_collect(
            ROOT / "tests" / relative_path, None
        ), relative_path


def test_controller_does_not_claim_an_unavailable_live_lane() -> None:
    source = (ROOT / ".github/workflows/focused-coverage-controller.md").read_text()

    assert "No Python live-smoke workflow is installed" in source
    assert "must not set `RUN_LIVE_E2E`" in source
    assert "must not claim that live Python smoke tests ran" in source
    assert "## Controller reporting requirement" in source
    assert "controller login and run ID" in source
    assert "## Jules reporting requirement" not in source


def test_gh_aw_validation_pins_runtime_version() -> None:
    workflow = _load_yaml(ROOT / ".github/workflows/gh-aw-validation.yml")
    actions_lock = json.loads((ROOT / ".github/aw/actions-lock.json").read_text())

    assert workflow["name"] == "gh-aw Validation"
    setup_entry = actions_lock["entries"]["github/gh-aw-actions/setup@v1.2.2"]
    setup_cli_entry = actions_lock["entries"]["github/gh-aw-actions/setup-cli@v1.2.2"]
    assert setup_entry["sha"] == "53d0749e19424a918acd82b4d140264ce48f2f14"
    assert setup_cli_entry["sha"] == "53d0749e19424a918acd82b4d140264ce48f2f14"
    step_scripts = [
        step.get("run", "") for step in workflow["jobs"]["validate-gh-aw"]["steps"]
    ]
    combined = "\n".join(step_scripts)
    assert "gh extension install github/gh-aw --pin v1.2.2" in combined
    assert "eventrelay-ci-investigator" not in combined
    assert "canonical-pr-remediator" in combined
    assert "focused-coverage-controller" in combined
    assert "pr-iteration-loop" in combined
    assert "repo-assist" in combined


def test_gh_aw_validation_tracks_poutine_policy_paths() -> None:
    workflow = _load_yaml(ROOT / ".github/workflows/gh-aw-validation.yml")
    workflow_on = workflow.get("on", workflow.get(True))

    assert workflow_on is not None
    assert ".poutine.yml" in workflow_on["push"]["paths"]
    assert ".poutine.yml" in workflow_on["pull_request"]["paths"]


def test_pr_iteration_selection_does_not_bypass_ranked_priority() -> None:
    workflow_source = (ROOT / ".github/workflows/pr-iteration-loop.md").read_text()

    assert 'payload.selected = {\n            kind: "issue",' not in workflow_source
    assert (
        'payload.selected = {\n            kind: "pull_request",' not in workflow_source
    )
    assert (
        "recentFailingRuns[0] || stalePulls[0] || staleIssues[0] || null"
        in workflow_source
    )


def test_pr_iteration_push_rule_requires_workflow_owned_labels() -> None:
    workflow_source = (ROOT / ".github/workflows/pr-iteration-loop.md").read_text()

    assert "required-title-prefix" not in workflow_source
    assert "required-labels: [automation, ai-agent]" in workflow_source


def test_pr_iteration_activation_shell_uses_trusted_base_checkout() -> None:
    workflow = _load_yaml(ROOT / ".github/workflows/pr-iteration-loop.lock.yml")
    steps = workflow["jobs"]["activation"]["steps"]
    checkout_index, checkout = next(
        (index, step)
        for index, step in enumerate(steps)
        if step.get("uses", "").startswith("actions/checkout@")
    )
    checkout_ref = checkout["with"]["ref"]

    assert checkout["with"]["persist-credentials"] is False
    assert "github.event.pull_request.base.sha" in checkout_ref
    assert "github.sha" in checkout_ref

    guarded_shell_steps = {
        "Save agent config folders for base branch restoration",
        "Log runtime features",
        "Validate prompt placeholders",
        "Print prompt",
    }
    shell_indexes = [
        index
        for index, step in enumerate(steps)
        if step.get("name") in guarded_shell_steps and "run" in step
    ]
    assert len(shell_indexes) == 4
    assert all(checkout_index < index for index in shell_indexes)
