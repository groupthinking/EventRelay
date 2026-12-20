import json
import tomllib
import unittest
from pathlib import Path

import yaml


class ImageGatePolicyTests(unittest.TestCase):
    def test_bootstrap_separates_repairs_from_strict_enforcement(self):
        root = Path(__file__).resolve().parents[2]
        policy = (root / "MERGE_POLICY.md").read_text()
        workflow = yaml.safe_load((root / ".github/workflows/security.yml").read_text())
        job = workflow["jobs"]["trivy"]
        self.assertFalse(job.get("continue-on-error", False))
        scans = [
            step for step in job["steps"] if "trivy-action@" in step.get("uses", "")
        ]
        self.assertEqual(len(scans), 2)
        for scan in scans:
            self.assertEqual(scan["with"]["exit-code"], "0")
            self.assertFalse(scan.get("continue-on-error", False))
            self.assertIs(scan["with"]["ignore-unfixed"], False)
            self.assertEqual(scan["with"]["severity"], "CRITICAL,HIGH")
            self.assertEqual(
                scan["with"]["trivyignores"], ".github/trivy-no-exceptions.txt"
            )
        sarif = next(scan for scan in scans if scan["with"]["format"] == "sarif")
        self.assertIs(sarif["with"]["limit-severities-for-sarif"], True)
        self.assertIn("scan-completion gate", policy)
        self.assertIn("Parent #2396 stays open", policy)
        self.assertIn("no accepted baseline", policy)
        self.assertIn("separately reviewed", policy)
        self.assertIn("No exceptions are accepted", policy)
        self.assertIn("Do not automatically demote `trivy`", policy)
        exceptions = (root / ".github/trivy-no-exceptions.txt").read_text()
        self.assertFalse(
            [
                line
                for line in exceptions.splitlines()
                if line.strip() and not line.startswith("#")
            ]
        )

    def test_failed_scan_evidence_is_retained(self):
        root = Path(__file__).resolve().parents[2]
        workflow = yaml.safe_load((root / ".github/workflows/security.yml").read_text())
        steps = workflow["jobs"]["trivy"]["steps"]
        self.assertEqual(
            steps[0]["with"]["ref"],
            "${{ github.event.pull_request.head.sha || github.sha }}",
        )
        build = next(
            step for step in steps if step.get("name") == "Build image for scanning"
        )
        self.assertIn(
            "docker image inspect eventrelay:test > image-identity.json", build["run"]
        )
        self.assertIn("git rev-parse HEAD > image-source-commit.txt", build["run"])
        upload = next(step for step in steps if "upload-sarif@" in step.get("uses", ""))
        self.assertEqual(
            upload["if"], "always() && hashFiles('trivy-results.sarif') != ''"
        )
        retention = next(
            step
            for step in steps
            if step.get("name") == "Retain exact image scan evidence"
        )
        self.assertEqual(retention["if"], "always()")
        self.assertEqual(retention["with"]["if-no-files-found"], "error")
        self.assertEqual(
            set(retention["with"]["path"].splitlines()),
            {
                "image-identity.json",
                "image-source-commit.txt",
                "trivy-results.sarif",
            },
        )

    def test_scanner_reported_runtime_dependency_floors_are_locked(self):
        root = Path(__file__).resolve().parents[2]
        manifest = json.loads((root / "package.json").read_text())
        lock = json.loads((root / "package-lock.json").read_text())
        packages = lock["packages"]

        # devalue 5.9.3 is the scanner-reported *floor*. @workflow/core 5.x
        # depends on devalue 6.x, and a hard 5.9.3 override under it forced a
        # broken pre-6 build, so the floor is enforced on the resolved version
        # (every devalue copy in the lock) rather than by an exact override.
        devalue_floor = (5, 9, 3)

        def as_tuple(version):
            return tuple(int(part) for part in version.split("-")[0].split(".")[:3])

        core_override = manifest["overrides"].get("@workflow/core", {})
        if "devalue" in core_override:
            self.assertGreaterEqual(as_tuple(core_override["devalue"]), devalue_floor)
        devalue_copies = {
            path: meta["version"]
            for path, meta in packages.items()
            if path.endswith("node_modules/devalue")
        }
        self.assertTrue(devalue_copies, "devalue missing from package-lock.json")
        for path, version in devalue_copies.items():
            self.assertGreaterEqual(as_tuple(version), devalue_floor, path)
        self.assertEqual(manifest["overrides"]["proxy-addr"], "^2.0.8")
        self.assertEqual(manifest["overrides"]["source-map-js"], "^1.2.2")
        self.assertEqual(packages["node_modules/proxy-addr"]["version"], "2.0.8")
        self.assertEqual(packages["node_modules/source-map-js"]["version"], "1.2.2")

    def test_image_build_constrains_python_and_runtime_npm(self):
        root = Path(__file__).resolve().parents[2]
        constraints = (root / "constraints.txt").read_text()
        dockerfile = (root / "Dockerfile").read_text()

        # Keep the runtime image floor, CI lock and independently scanned
        # backend manifest aligned without making every later floor bump
        # fail just because the exact prior version string changed.
        def version_tuple(version):
            return tuple(map(int, version.split(".")))

        floors = [
            line for line in constraints.splitlines() if line.startswith("urllib3>=")
        ]
        self.assertEqual(len(floors), 1)
        minimum = version_tuple(floors[0].removeprefix("urllib3>="))
        self.assertGreaterEqual(minimum, (2, 8, 1))
        project = tomllib.loads((root / "pyproject.toml").read_text())
        self.assertIn(floors[0], project["tool"]["uv"]["constraint-dependencies"])
        packages = tomllib.loads((root / "uv.lock").read_text())["package"]
        versions = [item["version"] for item in packages if item["name"] == "urllib3"]
        self.assertEqual(len(versions), 1, "one resolved urllib3 version required")
        self.assertGreaterEqual(version_tuple(versions[0]), minimum)
        backend = (root / "apps/backend/requirements.txt").read_text().splitlines()
        self.assertEqual(
            [line for line in backend if line.startswith("urllib3==")],
            [f"urllib3=={versions[0]}"],
        )
        self.assertIn('"setuptools>=80.10.2"', dockerfile)
        self.assertIn('"wheel>=0.46.2"', dockerfile)
        self.assertIn("npm install --global npm@12.2.2", dockerfile)
        self.assertIn("rm -rf /usr/local/lib/python3.11/site-packages/*", dockerfile)

    def test_runtime_stage_applies_debian_security_updates(self):
        root = Path(__file__).resolve().parents[2]
        dockerfile = (root / "Dockerfile").read_text()
        runtime = dockerfile.split("AS runtime", 1)[1]
        update = runtime.index("apt-get update")
        upgrade = runtime.index("apt-get upgrade -y --no-install-recommends")
        install = runtime.index("apt-get install -y --no-install-recommends")
        self.assertLess(update, upgrade)
        self.assertLess(upgrade, install)
        self.assertNotIn("dist-upgrade", runtime)

    def test_runtime_stage_drops_pip_after_copying_builder_env(self):
        root = Path(__file__).resolve().parents[2]
        dockerfile = (root / "Dockerfile").read_text()
        runtime = dockerfile.split("AS runtime", 1)[1]
        copy_bin = runtime.index("COPY --from=builder /usr/local/bin /usr/local/bin")
        uninstall = runtime.index("RUN python -m pip uninstall --yes pip")
        self.assertLess(copy_bin, uninstall)
        self.assertLess(uninstall, runtime.index("USER appuser"))
        self.assertNotIn("pip install", runtime)


if __name__ == "__main__":
    unittest.main()
