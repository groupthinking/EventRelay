/**
 * Stage-gated Capability Pack catalog (Pass 3 manifest).
 *
 * Always-on core every run. Conditional packs activate only from Linked SOP
 * stacks/entities, or when the operator force-adds them. Never load the full
 * slash-command list on every video. At most one generator family is selected.
 */

import { OFFICIAL_CATALOG, type LinkedSop } from '@/lib/linked-sop';

export type CapabilityPackStage =
  | 'core'
  | 'intent'
  | 'data'
  | 'runtime'
  | 'design'
  | 'verify'
  | 'ce'
  | 'agent-product'
  | 'cursor-sdk'
  | 'x-api';

export type GeneratorFamily = 'scaffold' | 'cursor-sdk' | 'agent-sdk' | 'xdk';

export interface CapabilityPack {
  id: string;
  stage: CapabilityPackStage;
  title: string;
  alwaysOn: boolean;
  slashCommands: string[];
  /** Match `CatalogEntry.stack` / Linked SOP stack checks. */
  triggerStacks: string[];
  /** Match entity or pack tool names (case-insensitive). */
  triggerEntities: string[];
  /** Runnable stack ids whose checks may hold Deploy when this pack is active. */
  holdStacks: string[];
  generatorFamily?: GeneratorFamily;
}

export interface CapabilityPackManifest {
  activated: CapabilityPack[];
  available: CapabilityPack[];
  forceAddedIds: string[];
  generatorFamily: GeneratorFamily | null;
  holdStacks: string[];
}

/** Preference order when multiple generator families are active. */
const GENERATOR_PRIORITY: GeneratorFamily[] = ['xdk', 'agent-sdk', 'cursor-sdk', 'scaffold'];

export const CAPABILITY_PACKS: readonly CapabilityPack[] = [
  {
    id: 'core',
    stage: 'core',
    title: 'Evidence & intent core',
    alwaysOn: true,
    slashCommands: [],
    triggerStacks: [],
    triggerEntities: [],
    holdStacks: [],
  },
  {
    id: 'workflow',
    stage: 'intent',
    title: 'Durable Workflow DevKit jobs',
    alwaysOn: false,
    slashCommands: ['/workflow'],
    triggerStacks: [],
    triggerEntities: ['workflow', 'workflow devkit', 'durable workflow'],
    holdStacks: [],
  },
  {
    id: 'goal',
    stage: 'intent',
    title: 'Durable /goal objective',
    alwaysOn: false,
    slashCommands: ['/goal'],
    triggerStacks: [],
    triggerEntities: ['goal', '/goal'],
    holdStacks: [],
  },
  {
    id: 'database',
    stage: 'data',
    title: 'Database designer',
    alwaysOn: false,
    slashCommands: ['/database-designer'],
    triggerStacks: ['supabase', 'postgres', 'neon'],
    triggerEntities: ['supabase', 'postgres', 'postgresql', 'drizzle', 'neon', 'database'],
    holdStacks: [],
  },
  {
    id: 'vercel-runtime',
    stage: 'runtime',
    title: 'Vercel runtime & CI',
    alwaysOn: false,
    slashCommands: ['/vercel-functions', '/deployments-cicd'],
    triggerStacks: ['vercel', 'github'],
    triggerEntities: ['vercel', 'next.js', 'nextjs', 'serverless'],
    holdStacks: ['vercel', 'github'],
    generatorFamily: 'scaffold',
  },
  {
    id: 'shopify',
    stage: 'runtime',
    title: 'Shopify CLI app',
    alwaysOn: false,
    slashCommands: [],
    triggerStacks: ['shopify'],
    triggerEntities: ['shopify', 'shopify cli'],
    holdStacks: ['shopify'],
    generatorFamily: 'scaffold',
  },
  {
    id: 'design-system',
    stage: 'design',
    title: 'Design system verify',
    alwaysOn: false,
    slashCommands: ['/verify-design-system'],
    triggerStacks: [],
    triggerEntities: ['design system', 'tokens', 'component library'],
    holdStacks: [],
  },
  {
    id: 'browser-ce',
    stage: 'verify',
    title: 'Browser CE proof',
    alwaysOn: false,
    slashCommands: ['/ce-test-browser'],
    triggerStacks: [],
    triggerEntities: ['browser test', 'playwright', 'cypress', 'prove in browser'],
    holdStacks: [],
  },
  {
    id: 'ce-dogfood',
    stage: 'ce',
    title: 'CE setup & dogfood',
    alwaysOn: false,
    slashCommands: ['/ce-setup', '/ce-dogfood'],
    triggerStacks: [],
    triggerEntities: ['dogfood', 'ce setup', 'cursor engineering'],
    holdStacks: [],
  },
  {
    id: 'agent-sdk',
    stage: 'agent-product',
    title: 'Agent SDK product',
    alwaysOn: false,
    slashCommands: ['/agent-sdk-create-agent', '/agent-sdk-framework-map', '/agent-sdk-otel'],
    triggerStacks: [],
    triggerEntities: ['agent sdk', 'slack bot', 'deployed agent', '@grok/agent-sdk'],
    holdStacks: [],
    generatorFamily: 'agent-sdk',
  },
  {
    id: 'cursor-sdk',
    stage: 'cursor-sdk',
    title: 'Cursor SDK automation',
    alwaysOn: false,
    slashCommands: ['/sdk'],
    triggerStacks: [],
    triggerEntities: ['cursor sdk', '@cursor/sdk', 'cloud agent', 'agent.prompt'],
    holdStacks: [],
    generatorFamily: 'cursor-sdk',
  },
  {
    id: 'x-api',
    stage: 'x-api',
    title: 'X API / XDK',
    alwaysOn: false,
    slashCommands: ['/x-mcp-guide'],
    triggerStacks: ['x'],
    // Require API/SDK intent — not bare social-platform mentions.
    triggerEntities: ['x api', 'twitter api', 'xdk', 'xdk-python', 'x developer'],
    holdStacks: [],
    generatorFamily: 'xdk',
  },
] as const;

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

/** Space and hyphen forms so pack-tool stack ids (`cursor-sdk`) match entity triggers (`cursor sdk`). */
function addSignal(signals: Set<string>, value: string): void {
  const normalized = normalizeName(value);
  if (!normalized) return;
  signals.add(normalized);
  signals.add(normalized.replace(/\s+/g, '-'));
  signals.add(normalized.replace(/-/g, ' '));
}

/**
 * Match surface for packs: Linked SOP entities/aliases plus tool-derived
 * checklist stack ids (Playwright → `playwright`, Cursor SDK → `cursor-sdk`).
 */
function matchSignalsFromSop(sop: LinkedSop | null | undefined): Set<string> {
  const signals = new Set<string>();
  for (const entity of sop?.entities || []) {
    addSignal(signals, entity.name);
    const entry = OFFICIAL_CATALOG.find((item) => item.name === entity.name);
    if (entry) {
      addSignal(signals, entry.name);
      for (const alias of entry.aliases) addSignal(signals, alias);
      if (entry.stack) addSignal(signals, entry.stack);
    }
  }
  for (const item of sop?.checklist || []) {
    if (item.source !== 'stack') continue;
    if (item.stack) addSignal(signals, item.stack);
  }
  return signals;
}

function packMatches(pack: CapabilityPack, signals: Set<string>): boolean {
  if (pack.alwaysOn) return true;
  for (const stack of pack.triggerStacks) {
    if (signals.has(normalizeName(stack)) || signals.has(normalizeName(stack).replace(/\s+/g, '-'))) {
      return true;
    }
  }
  for (const trigger of pack.triggerEntities) {
    const normalized = normalizeName(trigger);
    if (
      signals.has(normalized) ||
      signals.has(normalized.replace(/\s+/g, '-')) ||
      signals.has(normalized.replace(/-/g, ' '))
    ) {
      return true;
    }
  }
  return false;
}

function pickGeneratorFamily(activated: CapabilityPack[]): GeneratorFamily | null {
  const present = new Set(
    activated.map((pack) => pack.generatorFamily).filter((value): value is GeneratorFamily => Boolean(value)),
  );
  for (const family of GENERATOR_PRIORITY) {
    if (present.has(family)) return family;
  }
  return null;
}

export function getCapabilityPack(id: string): CapabilityPack | undefined {
  return CAPABILITY_PACKS.find((pack) => pack.id === id);
}

/**
 * Compile the Pass 3 CapabilityPackManifest from a Linked SOP.
 * `forceAddedIds` are operator Add-pack overrides (must be known catalog ids).
 */
export function compileCapabilityPackManifest(
  sop: LinkedSop | null | undefined,
  forceAddedIds: Iterable<string> = [],
): CapabilityPackManifest {
  const signals = matchSignalsFromSop(sop);
  const forced = new Set(
    [...forceAddedIds]
      .map((id) => id.trim())
      .filter((id) => CAPABILITY_PACKS.some((pack) => pack.id === id && !pack.alwaysOn)),
  );

  const activated: CapabilityPack[] = [];
  const available: CapabilityPack[] = [];

  for (const pack of CAPABILITY_PACKS) {
    const matched = packMatches(pack, signals) || forced.has(pack.id);
    if (matched) {
      activated.push(pack);
    } else if (!pack.alwaysOn) {
      available.push(pack);
    }
  }

  const holdStacks = [
    ...new Set(activated.flatMap((pack) => pack.holdStacks)),
  ].sort();

  return {
    activated,
    available,
    forceAddedIds: [...forced].sort(),
    generatorFamily: pickGeneratorFamily(activated),
    holdStacks,
  };
}

/**
 * Map a Capability Pack manifest to official-template pick options.
 *
 * Prefer the XDK starter when that generator family wins. Only seed
 * `extraStacks` for *force-added* packs (Add pack), and only their primary
 * starter stack — never every alternate trigger (e.g. `github` on
 * `vercel-runtime`), which would steal Shopify/other exports.
 */
export function templateSelectionFromManifest(manifest: CapabilityPackManifest): {
  preferredStack: string | null;
  extraStacks: string[];
} {
  const preferredStack = manifest.generatorFamily === 'xdk' ? 'x' : null;
  const forced = new Set(manifest.forceAddedIds);
  const extraStacks = new Set<string>();
  for (const pack of manifest.activated) {
    if (!forced.has(pack.id)) continue;
    if (pack.generatorFamily === 'xdk') extraStacks.add('x');
    else if (pack.id === 'vercel-runtime') extraStacks.add('vercel');
    else if (pack.id === 'shopify') extraStacks.add('shopify');
  }
  return { preferredStack, extraStacks: [...extraStacks].sort() };
}

export function addCapabilityPack(
  forceAddedIds: Iterable<string>,
  packId: string,
): string[] {
  const pack = getCapabilityPack(packId);
  if (!pack || pack.alwaysOn) return [...new Set(forceAddedIds)].sort();
  return [...new Set([...forceAddedIds, packId])].sort();
}

export function removeCapabilityPack(
  forceAddedIds: Iterable<string>,
  packId: string,
): string[] {
  return [...forceAddedIds].filter((id) => id !== packId).sort();
}
