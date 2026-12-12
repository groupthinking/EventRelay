"""Exercise the completion verifier through its CLI in an isolated Git checkout."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

VERIFIER = Path(__file__).resolve().parents[2] / "scripts/testing/verify_completion.py"


class VerifyCompletionTests(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(directory) / "checkout"
        self.root.mkdir()
        self.git("init", "-q")
        self.source = self.root / "source.txt"
        self.source.write_text("baseline\n", encoding="utf-8")
        self.git("add", "source.txt")
        self.git(
            "-c",
            "user.name=Verifier",
            "-c",
            "user.email=verifier@example.com",
            "commit",
            "-qm",
            "Baseline",
        )
        self.manifest = Path(directory) / "checks.json"
        self.write_checks({"tests": [sys.executable, "-c", "pass"]})

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, check=True)

    def write_checks(self, checks):
        self.manifest.write_text(json.dumps(checks), encoding="utf-8")

    def verify(self, action, expected, status, *, env=None):
        result = subprocess.run(
            [sys.executable, str(VERIFIER), action, str(self.manifest)],
            cwd=self.root,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        expected_exit_code = 0 if expected == "COMPLETE" else 1
        self.assertEqual(result.returncode, expected_exit_code, result.stderr)
        self.assertEqual(result.stdout.splitlines()[-1], expected)
        self.assertIn(status, result.stdout.splitlines())

    def test_fresh_pass_permits_complete(self):
        self.verify("run", "COMPLETE", "tests: PASS")
        self.verify("check", "COMPLETE", "tests: PASS")

    def test_failed_evidence_blocks_complete(self):
        self.write_checks({"tests": [sys.executable, "-c", "raise SystemExit(7)"]})
        self.verify("run", "NOT COMPLETE", "tests: FAIL")
        self.verify("check", "NOT COMPLETE", "tests: FAIL")

    def test_missing_required_evidence_blocks_complete(self):
        self.verify("check", "NOT COMPLETE", "tests: MISSING")
        self.verify("run", "COMPLETE", "tests: PASS")
        self.write_checks(
            {
                "tests": [sys.executable, "-c", "pass"],
                "build": [sys.executable, "-c", "pass"],
            }
        )
        self.verify("check", "NOT COMPLETE", "build: MISSING")

    def test_stale_evidence_blocks_complete_after_source_edit(self):
        self.verify("run", "COMPLETE", "tests: PASS")
        self.source.write_text("new contents\n", encoding="utf-8")
        self.verify("check", "NOT COMPLETE", "tests: STALE")
        self.verify("run", "COMPLETE", "tests: PASS")

    def test_stale_evidence_blocks_complete_after_untracked_edit(self):
        untracked = self.root / "new-module.txt"
        untracked.write_text("original\n", encoding="utf-8")
        self.verify("run", "COMPLETE", "tests: PASS")
        untracked.write_text("edited\n", encoding="utf-8")
        self.verify("check", "NOT COMPLETE", "tests: STALE")

    def test_assume_unchanged_does_not_hide_tracked_edits(self):
        self.write_checks({
            "tests": [
                sys.executable,
                "-c",
                "from pathlib import Path; assert Path('source.txt').read_text() == 'baseline\\n'",
            ],
        })
        self.verify("run", "COMPLETE", "tests: PASS")
        self.git("update-index", "--assume-unchanged", "source.txt")
        self.source.write_text("changed\n", encoding="utf-8")
        self.verify("check", "NOT COMPLETE", "tests: STALE")
        self.verify("run", "NOT COMPLETE", "tests: FAIL")

    def test_git_line_ending_normalization_does_not_hide_tracked_edits(self):
        (self.root / ".gitattributes").write_text("source.txt text\n", encoding="utf-8")
        self.write_checks({
            "tests": [
                sys.executable,
                "-c",
                "from pathlib import Path; assert Path('source.txt').read_bytes() == b'baseline\\n'",
            ],
        })
        self.verify("run", "COMPLETE", "tests: PASS")
        self.source.write_bytes(b"baseline\r\n")
        self.verify("check", "NOT COMPLETE", "tests: STALE")
        self.verify("run", "NOT COMPLETE", "tests: FAIL")

    def test_changed_environment_invalidates_evidence(self):
        self.write_checks({
            "tests": [
                sys.executable,
                "-c",
                "import os; assert os.environ['VERIFIER_TEST_MODE'] == 'pass'",
            ],
        })
        passing = dict(os.environ, VERIFIER_TEST_MODE="pass")
        failing = dict(passing, VERIFIER_TEST_MODE="fail")
        self.verify("run", "COMPLETE", "tests: PASS", env=passing)
        self.verify("check", "COMPLETE", "tests: PASS", env=passing)
        self.verify("check", "NOT COMPLETE", "tests: STALE", env=failing)
        self.verify("run", "NOT COMPLETE", "tests: FAIL", env=failing)

    def test_removing_failed_check_requires_fresh_evidence(self):
        tests = [sys.executable, "-c", "pass"]
        self.write_checks({
            "tests": tests,
            "build": [sys.executable, "-c", "raise SystemExit(2)"],
        })
        self.verify("run", "NOT COMPLETE", "build: FAIL")
        self.write_checks({"tests": tests})
        self.verify("check", "NOT COMPLETE", "tests: STALE")
        self.verify("run", "COMPLETE", "tests: PASS")

    def test_command_change_invalidates_evidence(self):
        self.verify("run", "COMPLETE", "tests: PASS")
        self.write_checks({"tests": [sys.executable, "-c", "print('changed')"]})
        self.verify("check", "NOT COMPLETE", "tests: STALE")

    def test_check_that_edits_source_has_stale_evidence(self):
        self.write_checks(
            {
                "tests": [
                    sys.executable,
                    "-c",
                    "from pathlib import Path; Path('source.txt').write_text('changed')",
                ],
            }
        )
        self.verify("run", "NOT COMPLETE", "tests: STALE")
