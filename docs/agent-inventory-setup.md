# Inventory setup on older branches

Copilot loads `.github/workflows/copilot-setup-steps.yml` from the default
branch, but the checked-out task branch can predate `scripts/ci/agent_inventory.py`.
The setup steps in #3016 handle that case without changing tracked files.

- Each attempt clears the previous generated Markdown file in `$RUNNER_TEMP`.
  When the script exists, run it and propagate any failure. Even on exit zero,
  setup requires a fresh regular report containing non-whitespace text. If that
  check fails, inspect the script's `--out` handling before retrying. A missing
  report, a link or an empty file stops setup before it touches the checkout.
- When it is missing, emit a warning and expose an explicitly unavailable
  inventory. Inspect current GitHub activity before choosing work; the placeholder
  is not evidence that no agents are active.
- Before copying either report, check whether Git ignores `.agent-inventory.md`.
  If needed, add the root-only rule to the local exclude file returned by
  `git rev-parse --git-path info/exclude`. Recheck the effective rule. This
  works in linked worktrees and preserves existing exclusions across reruns.
- If setup refuses to copy, inspect the path with `git ls-files --stage -- .agent-inventory.md`
  and `git check-ignore -v -- .agent-inventory.md`. Preserve existing content.
  Resolve conflicting branch rules, links, directories or tracked files before
  retrying. The generated report stays in `$RUNNER_TEMP/agent-inventory.md`.

After updating the task branch from the default branch, rerun setup to restore
the live inventory. Run `pytest tests/unit/test_agent_inventory.py -o addopts=''`
to verify missing, successful, and failing scripts, invalid output on retry and the
`git add --all` boundary in normal and linked checkouts.
