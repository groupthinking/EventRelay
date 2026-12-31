"""Offline regression tests for the read-only video monitor."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.testing import video_workspace_watch as watch


class VideoWatchTests(unittest.TestCase):
    def test_public_health_cannot_mask_failed_rollout(self):
        state = {
            "conditions": [
                {"type": "Ready", "status": "False", "message": "ephemeral disk quota"}
            ],
            "latestCreatedRevisionName": "new",
            "latestReadyRevisionName": "old",
            "traffic": [{"revisionName": "old", "percent": 100}],
            "url": "https://uvai-backend-gpwz4wb5na-uc.a.run.app",
        }
        with (
            patch.object(watch, "command", return_value=json.dumps({"status": state})),
            patch.object(watch, "health", return_value={"ok": True}),
        ):
            result = watch.cloud_run()
            self.assertTrue(result["diskQuota"])
            self.assertFalse(result["ok"])

    def test_deployment_must_match_main_and_project(self):
        data = {
            "name": "v0-uvai",
            "target": "production",
            "readyState": "READY",
            "id": "test",
            "meta": {
                "githubCommitSha": "abc",
                "githubCommitRepo": "EventRelay",
                "githubCommitOrg": "groupthinking",
            },
        }
        with patch.object(watch, "command", return_value=json.dumps(data)):
            self.assertFalse(watch.vercel("other")["ok"])
            self.assertTrue(watch.vercel("abc")["ok"])

    def test_reuse_requires_verified_channel_and_unchanged_html(self):
        video = "auJzb1D-fag"
        channel = watch.CHANNELS["OpenAI"]
        listing = {"channel_id": channel, "entries": [{"id": video}]}
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(watch, "command", return_value=json.dumps(listing)) as call,
        ):
            store = Path(folder)
            artifact = store / video
            artifact.mkdir()
            html = artifact / "workspace.html"
            html.write_text("fixture")
            (artifact / "browser-proof.json").write_text(
                json.dumps(
                    {
                        "sourceUrl": "https://www.youtube.com/watch?v=" + video,
                        "channelId": channel,
                        "portableSha256": watch.digest(html),
                        "segments": 0,
                        "mode": "chapter metadata only",
                        "verifiedAt": "fixture",
                    }
                )
            )
            self.assertFalse(watch.check_video("OpenAI", channel, store)["ok"])
            self.assertEqual(call.call_count, 1)
            html.write_text("modified")
            with self.assertRaises(ValueError):
                watch.check_video("OpenAI", channel, store)
            with self.assertRaises(ValueError):
                watch.check_video("VercelHQ", watch.CHANNELS["VercelHQ"], store)
