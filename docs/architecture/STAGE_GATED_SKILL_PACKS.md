# SOP: Stage-Gated Skill Packs

**Status:** Canonical policy (implemented in code).  
**Related:** [VIDEO_TO_CODE_MULTIPASS.md](./VIDEO_TO_CODE_MULTIPASS.md) Pass 3 · [apps/web/src/lib/capability-packs.ts](../../apps/web/src/lib/capability-packs.ts)

## Verdict

Yes to the YouTube → evidence → intent → generate → execute loop.  
**No** to loading every listed slash-command on every run.

Route packs by Linked SOP stage and detected requirements, with an operator **Add pack** opt-in.

## Policy

| Class | Packs / commands | When |
|---|---|---|
| Always-on core | Evidence/provenance gates, intent checklist | Every URL run |
| Conditional | `database-designer`, `vercel-functions`, `deployments-cicd`, design-system, `ce-*`, `agent-sdk-*`, Cursor `sdk`, `x-mcp-guide`, `workflow`, `goal` | Only when Linked SOP stacks/entities require them, or the operator force-adds |
| X / XDK | `/x-mcp-guide` + XDK starter | Only when X / Twitter / XDK / X API intent is detected (or force-added) |

Cursor SDK, Agent SDK, and XDK are **different generator families**. The manifest picks at most one.

## Deploy hold

Production Deploy is held only for **activated** packs that declare `holdStacks`, and only for runnable in-product checks (existing Vercel / Shopify / GitHub rule). Packs that are not activated never hold Deploy.

## Implementation surface

- Catalog + compiler: `apps/web/src/lib/capability-packs.ts`
- Entity/stack triggers: `OFFICIAL_CATALOG` in `linked-sop.ts` (includes X / XDK → stack `x`)
- Studio: activated pack list + **Add pack** for available packs
- Hold helper: `deployHoldReason(..., { activatedHoldStacks })`
