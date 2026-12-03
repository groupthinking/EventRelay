import subprocess
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parents[2]


def test_recent_run_scan_stops_at_old_page_and_preserves_priority() -> None:
    source = (ROOT / ".github/workflows/pr-iteration-loop.md").read_text()
    frontmatter = yaml.safe_load(source.split("---", 2)[1])
    script = next(
        step["with"]["script"]
        for step in frontmatter["pre-agent-steps"]
        if step["name"] == "Select deterministic checkpoint seed"
    )
    harness = r"""
const assert = require("node:assert/strict");
const script = require("node:fs").readFileSync(0, "utf8");
const now = Date.now();
const day = 24 * 60 * 60 * 1000;
const run = (id, age, conclusion) => ({
  id, conclusion, created_at: new Date(now - age * day).toISOString(),
  name: "CI", html_url: "https://example.com", head_branch: "main", head_sha: "abc",
});
const pages = [
  [run(1, 1, "failure"), run(2, 2, "success")],
  [run(3, 6, "failure"), run(4, 8, "failure")],
];
let requested = 0;
let written;
const actions = {};
const pulls = {};
const issues = {};
const paginate = async (endpoint, options, map) => {
  if (endpoint !== actions) return [];
  const result = [];
  for (const page of pages) {
    requested++;
    let done = false;
    result.push(...(map ? map({data: page}, () => { done = true; }) : page));
    if (done) return result;
  }
  throw new Error("requested a page beyond the seven-day window");
};
paginate.iterator = async function* (endpoint, options) {
  assert.equal(endpoint, actions);
  for (const page of pages) {
    requested++;
    yield {data: page};
  }
  throw new Error("requested a page beyond the seven-day window");
};
const github = {paginate, rest: {
  actions: {listWorkflowRunsForRepo: actions},
  pulls: {list: pulls}, issues: {listForRepo: issues},
}};
const fs = {writeFileSync: (_path, content) => { written = JSON.parse(content); }};
const context = {repo: {owner: "owner", repo: "repo"}, eventName: "push"};
new Function("require", "github", "context", `return (async () => {${script}})()`)(
  () => fs, github, context,
).then(() => {
  assert.equal(requested, 2);
  assert.deepEqual(written.candidates.recent_failing_workflow_runs.map(r => r.id), [3, 1]);
  assert.equal(written.selected.id, 3);
}).catch(error => { console.error(error); process.exitCode = 1; });
"""
    result = subprocess.run(
        ["node", "-e", harness], input=script, text=True, capture_output=True
    )
    assert result.returncode == 0, result.stderr
