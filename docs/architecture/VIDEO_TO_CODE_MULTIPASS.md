# Video-to-Code Multipass Architecture

**Status:** Canonical flowchart (docs only). Replaces the linear SOP sketch:

`CapabilityRouter → AlwaysOn_Core / Conditional_Packs → Formalize_Gates`

**Product invariant:** One loop — YouTube URL → evidence → intent → generate → verify → package/deploy hold ([GEMINI.md](../../GEMINI.md), [docs/ONE_LOOP.md](../ONE_LOOP.md)).

**Code anchors:**

| Concern | Source |
|---|---|
| Studio graph nodes + evaluator-optimizer | [apps/web/src/lib/studio-agent-graph.ts](../../apps/web/src/lib/studio-agent-graph.ts) |
| DAG / fork-join / self-correction | [src/youtube_extension/services/agents/agent_graph.py](../../src/youtube_extension/services/agents/agent_graph.py) |
| Handoff envelopes | [src/youtube_extension/services/agents/agent_handoff.py](../../src/youtube_extension/services/agents/agent_handoff.py) |
| Brain vs sandbox, L1/L2/L3, grind guard | [docs/architecture/HARNESS_DECOUPLING_SPEC.md](./HARNESS_DECOUPLING_SPEC.md) |
| Intent + stage-gated stacks | [apps/web/src/lib/linked-sop.ts](../../apps/web/src/lib/linked-sop.ts) |
| Deploy hold on activated checks | [apps/web/src/lib/official-templates.ts](../../apps/web/src/lib/official-templates.ts) |
| Evidence-gated WDK ETL | [apps/web/src/workflows/video-to-actions.ts](../../apps/web/src/workflows/video-to-actions.ts) |
| Visualizer roles | [apps/web/src/lib/agent-types.ts](../../apps/web/src/lib/agent-types.ts) |

---

## 1. What changed vs the linear router

| Linear sketch (rejected as primary) | Multipass (canonical) |
|---|---|
| Single CapabilityRouter fork into AlwaysOn vs Conditional packs | **Outcome & Safety Router** after multimodal evidence; packs are a **manifest** produced in Pass 3 |
| Formalize_Gates as one box after packs | Formalization is continuous: quality gates each pass + evaluator loop + deploy hold |
| Flat generate → execute | **Generator ↔ Evaluator** cycle with **implemented** max-iteration stop, then package handoff; full grind-guard budgets are harness **policy** (not wired in loops yet) |
| Implicit single process | **Persistent Brain** (trajectory, SOP, receipts) vs **Ephemeral Sandbox** (ASR, vision, codegen workers) |

Stage-gated capability packs remain. They are **inputs to Pass 3–6**, not a top-level binary split that replaces the agent graph.

---

## 2. End-to-end multipass flowchart

```mermaid
flowchart TD
  url[YouTubeURL]

  subgraph brain [PersistentBrain_OrchestrationPlane]
    l1[L1_WorkingMemory]
    l2[L2_SessionTrajectory]
    l3[L3_DurableReceipts]
  end

  subgraph pass1 [Pass1_Ingest_ForkJoin]
    ingestOrch[Transcript_and_Frame_Ingest]
    transcriptA[TranscriptAnalyst]
    visualA[VisualAnalyst]
    audioA[AudioAnalyst]
    joinEvidence[Join_EvidenceBundle]
  end

  subgraph pass2 [Pass2_Outcome_and_Safety_Router]
    safetyRouter[ConditionalRouter]
    unsafeHold[Unsafe_or_QualityFail_Hold]
    escalateAuth[Target_AWAITING_AUTHORIZATION]
  end

  subgraph pass3 [Pass3_Intent_and_PackManifest]
    linkedSop[LinkedSOP_Named_and_Implied]
    packManifest[CapabilityPackManifest]
    alwaysCore[CoreGates_AlwaysOn]
    optPacks[ConditionalPacks_RequirementGated]
  end

  subgraph pass4 [Pass4_Generate_Sandbox]
    pickGen[Select_One_GeneratorFamily]
    sandboxWorker[Ephemeral_Codegen_Worker]
  end

  subgraph pass5 [Pass5_Evaluator_Optimizer]
    evaluator[SelfCorrection_Evaluator]
    refine[Inject_Critique_and_Retry]
    converged[Converged_Package]
    maxIterStop[Implemented_MaxIterations_Stop]
    grindGuard[Target_GrindGuard_Budgets]
    budgetStop[Target_SUSPENDED_BUDGET_EXCEEDED]
  end

  subgraph pass6 [Pass6_Package_and_Deploy_Handoff]
    packageHandoff[Package_Handoff]
    stackHold[DeployHold_ActivatedChecks]
    shipOrWait[Ship_or_Hold]
  end

  url --> ingestOrch
  ingestOrch --> transcriptA
  ingestOrch --> visualA
  ingestOrch --> audioA
  transcriptA --> joinEvidence
  visualA --> joinEvidence
  audioA --> joinEvidence
  joinEvidence --> safetyRouter

  safetyRouter -->|"unsafe_or_evidence_fail"| unsafeHold
  unsafeHold --> escalateAuth
  safetyRouter -->|"safe_and_quality_passed"| linkedSop

  linkedSop --> packManifest
  packManifest --> alwaysCore
  packManifest --> optPacks
  alwaysCore --> pickGen
  optPacks --> pickGen

  pickGen --> sandboxWorker
  sandboxWorker --> evaluator
  evaluator -->|"fail_and_iterations_remain"| refine
  refine --> sandboxWorker
  evaluator -->|"pass"| converged
  evaluator -->|"max_iterations_reached"| maxIterStop
  grindGuard -.->|"policy_not_wired"| budgetStop
  budgetStop -.-> l3

  converged --> packageHandoff
  maxIterStop --> packageHandoff
  packageHandoff --> stackHold
  stackHold --> shipOrWait

  joinEvidence --> l1
  linkedSop --> l2
  shipOrWait --> l3
  escalateAuth --> l3
```

---

## 3. Pass contracts

### Pass 1 — Ingest (fork-join)

- **Enter:** validated `https` YouTube URL.
- **Do:** parallel transcript / visual / audio analysts; join into an evidence bundle with provenance ([video-to-actions](../../apps/web/src/workflows/video-to-actions.ts) quality gates).
- **Exit:** `EvidenceBundle` or hard fail (no fabricated transcript).
- **Plane:** Sandbox workers; Brain keeps run id + trajectory pointers (L2).

### Pass 2 — Outcome & Safety Router

- Studio node: `conditional_router` ([studio-agent-graph](../../apps/web/src/lib/studio-agent-graph.ts)).
- Routes on `unsafe`, missing video id, or failed quality — not on “which slash-command pack.”
- **Implemented today:** fail-closed hold / non-ready graph state (no package promotion while `unsafe` or evidence missing).
- **Harness policy (not yet a runtime enum on this path):** clean escalation to `AWAITING_AUTHORIZATION` with serialized intermediate state ([HARNESS_DECOUPLING_SPEC](./HARNESS_DECOUPLING_SPEC.md) §2.3).

### Pass 3 — Intent + Capability Pack Manifest

- Compile Linked SOP: named steps, implied “required by intent,” stack checks only for detected stacks.
- Emit `CapabilityPackManifest` via [`capability-packs.ts`](../../apps/web/src/lib/capability-packs.ts) (policy: [STAGE_GATED_SKILL_PACKS.md](./STAGE_GATED_SKILL_PACKS.md)):
  - **Always-on core:** evidence/provenance, intent checklist, no placeholder secrets.
  - **Conditional packs:** database, Vercel/functions/CI, design-system, CE dogfood/browser, Agent SDK, Cursor SDK, X/XDK — only when entities/stacks require them (Studio **Add pack** may force-add).
- This is where the old “AlwaysOn / Conditional” idea lives — **as a manifest**, after safety, not instead of the graph.

### Pass 4 — Generate (one family)

- Pick **exactly one** generator family from the manifest: scaffold/official template, Cursor SDK automation, Agent SDK bot, or XDK client — never all at once.
- Run inside an **ephemeral sandbox**; Brain retains plan + pack manifest if the worker dies.

### Pass 5 — Evaluator-Optimizer (cyclic)

- **Implemented:** `execute_self_correction_loop` / `runStudioSelfCorrectionLoop` (default `max_iterations` / `maxIterations` = 3).
- Evaluator returns `(passed, critique)`; critique reinjected as differential feedback.
- On exhaustion, loops return `success: false` / non-converged graph state with an iteration-limit error — they do **not** emit `SUSPENDED_BUDGET_EXCEEDED` or write a budget receipt.
- **Harness policy (target, not wired in these loops):** token ceiling, tool-call bound, and wall-clock/cost caps that serialize state and transition to `SUSPENDED_BUDGET_EXCEEDED` ([HARNESS_DECOUPLING_SPEC](./HARNESS_DECOUPLING_SPEC.md) §2.3).

### Pass 6 — Package & Deploy Handoff

- Studio node: `package_handoff`.
- `deployHoldReason` until **activated** stack checks clear ([official-templates](../../apps/web/src/lib/official-templates.ts)).
- Durable receipt to L3 (concept tracker / audit store).

---

## 4. Studio node chain (UI / trace alignment)

```mermaid
flowchart LR
  n1[transcript_ingest] --> n2[conditional_router]
  n2 --> n3[parallel_crew]
  n3 --> n4[self_correction_loop]
  n4 --> n5[package_handoff]
```

`parallel_crew` in the Studio graph corresponds to Pass 1 analysts (and any Pass 3–4 specialist fan-out). `self_correction_loop` is Pass 5. Pack selection is metadata on the handoff payload between Pass 2 and Pass 4 — not a separate top-level sibling of the graph.

---

## 5. Brain / Sandbox overlay

```mermaid
flowchart TB
  subgraph orchestration [Brain_Persistent]
    orch[AgentGraph_Orchestrator]
    handoff[AgentHandoffEnvelope]
    kv[Trajectory_and_SOP_State]
  end

  subgraph workers [Sandbox_Ephemeral]
    asr[ASR_Worker]
    vision[Vision_Worker]
    codegen[Codegen_Worker]
    browser[Browser_CE_Worker]
  end

  orch --> handoff
  handoff --> asr
  handoff --> vision
  handoff --> codegen
  handoff --> browser
  asr --> kv
  vision --> kv
  codegen --> kv
  browser --> kv
```

Workers are disposable. Orchestrator state, Linked SOP, pack manifest, and receipts survive worker restart ([HARNESS_DECOUPLING_SPEC](./HARNESS_DECOUPLING_SPEC.md)).

---

## 6. Non-goals

- Do not implement archived VideoToCodeSDK / LangGraph / Flask second roots ([docs/analysis/VIDEOTOCODESDK_MULTI_AGENT_FRAMEWORK.md](../analysis/VIDEOTOCODESDK_MULTI_AGENT_FRAMEWORK.md) is historical research only).
- Do not load every slash-command pack on every video.
- Do not treat CapabilityRouter as the primary architecture diagram.

---

## 7. Supersedes

This document supersedes the linear Mermaid used in the SOP skill-routing evaluation:

```text
YouTubeURL → Ingest → Intent → CapabilityRouter → AlwaysOn_Core / Conditional_Packs
  → Formalize_Gates → Generate → Verify → Execute
```

Use §2 (multipass) + §4 (Studio chain) + §5 (brain/sandbox) as the shared reference for Studio Canvas, AgentFlowVisualizer, and future CapabilityPack wiring.
