# TASK: Redesign video-to-code multipass flowchart

## 1. Goal & Scope
* **Objective:** Replace the linear CapabilityRouter → AlwaysOn_Core / Conditional_Packs → Formalize_Gates flowchart with the hardened multi-pass agentic architecture already embodied in AgentGraph, Studio agent graph, and the harness decoupling spec.
* **Context:** SOP evaluation proposed stage-gated packs; the linear router diagram understated fork-join, evaluator-optimizer loops, brain/sandbox decoupling, and grind guards.
* **Scope:** Documentation only under `docs/architecture/`. No runtime code changes.
 * *Initial check:* Extend [docs/architecture/HARNESS_DECOUPLING_SPEC.md](docs/architecture/HARNESS_DECOUPLING_SPEC.md); do not resurrect archived VideoToCodeSDK research as a product root.

## 2. Execution Plan
- [x] Branch from `origin/main`
- [x] Author `docs/architecture/VIDEO_TO_CODE_MULTIPASS.md` with Mermaid (no style colors)
- [x] Map passes to existing code: `studio-agent-graph.ts`, `agent_graph.py`, Linked SOP, harness grind guard
- [x] Cross-link from `HARNESS_DECOUPLING_SPEC.md`
- [x] Commit, push, open PR (#2911)

## 3. Definition of Done (Success Verification)
* **Expected Outcome:** One canonical flowchart doc that shows multi-pass ingest → safety route → intent/packs → generate → self-correct → handoff, with brain/sandbox and grind-guard escalations.
* **Verification Method:** Diff review; Mermaid parses without reserved-ID / style violations; every node cites a real module or SOP policy.
* **Proof Artifact:** https://github.com/groupthinking/EventRelay/pull/2911 (Closes #2912)

## 4. Post-Task Reflection
* **What was done:** Added canonical multipass flowchart; retired linear CapabilityRouter diagram as primary.
* **Why it was needed:** Linear AlwaysOn/Conditional split hid fork-join ingest, safety router, evaluator-optimizer, brain/sandbox, and grind guards already in AgentGraph + harness spec.
* **How it was tested:** Cross-checked node IDs against `studio-agent-graph.ts` / `agent_graph.py` / Linked SOP / harness states; Mermaid avoids style colors and reserved subgraph pitfalls.
