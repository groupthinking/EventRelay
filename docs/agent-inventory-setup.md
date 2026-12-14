# Inventory setup on older branches

Copilot loads `.github/workflows/copilot-setup-steps.yml` from the default
branch, but the checked-out task branch can predate `scripts/ci/agent_inventory.py`.
PR #2955 handles that case without changing tracked files:

- When the script exists, run it and propagate any failure. A script error is
  not treated as an older checkout.
- When it is missing, emit a warning and expose an explicitly unavailable
  inventory. Inspect current GitHub activity before choosing work; the placeholder
  is not evidence that no agents are active.
- Add `/.agent-inventory.md` to the local Git exclude file, resolved through
  `git rev-parse --git-path info/exclude`. This also supports linked worktrees and
  preserves existing excludes. Repeated setup does not duplicate the rule.

After updating the task branch from the default branch, rerun setup to restore
the live inventory. Run `pytest tests/unit/test_agent_inventory.py -o addopts=''`
to verify missing, successful, and failing script behavior, including the
`git add --all` boundary in normal and linked checkouts.
