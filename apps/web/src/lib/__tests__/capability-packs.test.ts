import { describe, expect, it } from 'vitest';
import {
  addCapabilityPack,
  CAPABILITY_PACKS,
  compileCapabilityPackManifest,
  removeCapabilityPack,
  templateSelectionFromManifest,
} from '@/lib/capability-packs';
import { compileLinkedSop } from '@/lib/linked-sop';
import { deployHoldReason, pickOfficialTemplate } from '@/lib/official-templates';

describe('capability packs', () => {
  it('always activates the core pack and never dumps every slash-command', () => {
    const sop = compileLinkedSop({
      transcript: 'The host talks about bagels and local news.',
      segments: [{ start: 0, duration: 2, text: 'The host talks about bagels and local news.' }],
    });
    const manifest = compileCapabilityPackManifest(sop);
    expect(manifest.activated.map((pack) => pack.id)).toEqual(['core']);
    expect(manifest.activated.flatMap((pack) => pack.slashCommands)).toEqual([]);
    expect(manifest.available.length).toBeGreaterThan(0);
    expect(manifest.generatorFamily).toBeNull();
    expect(manifest.holdStacks).toEqual([]);
  });

  it('activates vercel-runtime from Vercel/Next pack tools and holds those stacks', () => {
    const sop = compileLinkedSop({
      transcript: 'Deploy this Next.js app on Vercel.',
      segments: [{ start: 4, duration: 3, text: 'Deploy this Next.js app on Vercel.' }],
      packTools: [{ name: 'Next.js' }, { name: 'Vercel' }],
    });
    const manifest = compileCapabilityPackManifest(sop);
    expect(manifest.activated.map((pack) => pack.id)).toContain('core');
    expect(manifest.activated.map((pack) => pack.id)).toContain('vercel-runtime');
    expect(manifest.generatorFamily).toBe('scaffold');
    expect(manifest.holdStacks).toEqual(expect.arrayContaining(['vercel']));
    expect(
      deployHoldReason(sop, [], 'signed-in', { activatedHoldStacks: manifest.holdStacks }),
    ).toMatch(/held/i);
  });

  it('activates packs from tool-derived SOP stack ids (Playwright, Cursor SDK, Agent SDK)', () => {
    const sop = compileLinkedSop({
      transcript: 'Grounded tools only.',
      packTools: [{ name: 'Playwright' }, { name: 'Cursor SDK' }, { name: 'Agent SDK' }],
    });
    const stackIds = sop.checklist.filter((item) => item.source === 'stack').map((item) => item.stack);
    expect(stackIds).toEqual(expect.arrayContaining(['playwright', 'cursor-sdk', 'agent-sdk']));

    const manifest = compileCapabilityPackManifest(sop);
    expect(manifest.activated.map((pack) => pack.id)).toEqual(
      expect.arrayContaining(['core', 'browser-ce', 'cursor-sdk', 'agent-sdk']),
    );
    // Agent SDK outranks Cursor SDK in generator preference.
    expect(manifest.generatorFamily).toBe('agent-sdk');
  });

  it('activates x-api / XDK only when X stack entities are present', () => {
    const withoutX = compileLinkedSop({
      transcript: 'Ship on Vercel with Next.js.',
      packTools: [{ name: 'Vercel' }, { name: 'Next.js' }],
    });
    expect(compileCapabilityPackManifest(withoutX).activated.some((pack) => pack.id === 'x-api')).toBe(
      false,
    );

    const withX = compileLinkedSop({
      transcript: 'Post with the X API using XDK.',
      segments: [{ start: 1, duration: 2, text: 'Post with the X API using XDK.' }],
      packTools: [{ name: 'XDK' }, { name: 'X' }],
    });
    const manifest = compileCapabilityPackManifest(withX);
    expect(manifest.activated.some((pack) => pack.id === 'x-api')).toBe(true);
    expect(manifest.generatorFamily).toBe('xdk');
    expect(manifest.activated.find((pack) => pack.id === 'x-api')?.slashCommands).toContain(
      '/x-mcp-guide',
    );
  });

  it('does not activate x-api from casual Twitter / social outros', () => {
    const outro = compileLinkedSop({
      transcript: 'Thanks for watching. Follow me on Twitter and visit x.com for updates.',
      segments: [
        {
          start: 90,
          duration: 4,
          text: 'Thanks for watching. Follow me on Twitter and visit x.com for updates.',
        },
      ],
    });
    expect(outro.entities.some((entity) => entity.name === 'X' || entity.name === 'XDK')).toBe(false);
    const manifest = compileCapabilityPackManifest(outro);
    expect(manifest.activated.map((pack) => pack.id)).toEqual(['core']);
    expect(manifest.generatorFamily).toBeNull();
  });

  it('force-adds optional packs via Add pack without inventing unknown ids', () => {
    const sop = compileLinkedSop({
      transcript: 'Plain talk.',
      packTools: [],
    });
    const withForced = compileCapabilityPackManifest(sop, addCapabilityPack([], 'database'));
    expect(withForced.forceAddedIds).toEqual(['database']);
    expect(withForced.activated.map((pack) => pack.id)).toEqual(
      expect.arrayContaining(['core', 'database']),
    );
    expect(withForced.available.some((pack) => pack.id === 'database')).toBe(false);

    const cleared = compileCapabilityPackManifest(sop, removeCapabilityPack(['database'], 'database'));
    expect(cleared.forceAddedIds).toEqual([]);
    expect(cleared.activated.map((pack) => pack.id)).toEqual(['core']);

    const ignored = compileCapabilityPackManifest(sop, ['not-a-real-pack', 'core']);
    expect(ignored.forceAddedIds).toEqual([]);
  });

  it('scopes deploy hold to activated pack holdStacks only', () => {
    const sop = compileLinkedSop({
      transcript: 'Vercel and Shopify in one talk.',
      packTools: [{ name: 'Vercel' }, { name: 'Shopify CLI' }],
    });
    const vercelOnly = compileCapabilityPackManifest(sop);
    // Both stacks detected on SOP; force a vercel-only hold set.
    expect(
      deployHoldReason(sop, [], 'signed-in', { activatedHoldStacks: ['vercel'] }),
    ).toMatch(/Vercel|Deployment Checks|GitHub/i);
    expect(
      deployHoldReason(sop, [], 'signed-in', { activatedHoldStacks: [] }),
    ).toBeNull();
    expect(vercelOnly.holdStacks.length).toBeGreaterThan(0);
  });

  it('keeps the catalog ids stable for Studio Add pack', () => {
    expect(CAPABILITY_PACKS.map((pack) => pack.id)).toEqual([
      'core',
      'workflow',
      'goal',
      'database',
      'vercel-runtime',
      'shopify',
      'design-system',
      'browser-ce',
      'ce-dogfood',
      'agent-sdk',
      'cursor-sdk',
      'x-api',
    ]);
  });

  it('does not let vercel-runtime github triggers steal Shopify Export starters', () => {
    const sop = compileLinkedSop({
      transcript: 'Use the Shopify CLI and push with GitHub.',
      segments: [{ start: 2, duration: 3, text: 'Use the Shopify CLI and push with GitHub.' }],
      packTools: [{ name: 'Shopify CLI' }, { name: 'GitHub' }],
    });
    const manifest = compileCapabilityPackManifest(sop);
    // GitHub activates vercel-runtime, but Export must still pick Shopify.
    expect(manifest.activated.map((pack) => pack.id)).toEqual(
      expect.arrayContaining(['shopify', 'vercel-runtime']),
    );
    const options = templateSelectionFromManifest(manifest);
    expect(options.extraStacks).toEqual([]);
    expect(pickOfficialTemplate(sop, options)?.id).toBe('shopify-cli');
  });

  it('seeds starter stacks only for force-added packs', () => {
    const sop = compileLinkedSop({
      transcript: 'Plain bagel talk.',
      packTools: [],
    });
    const forced = compileCapabilityPackManifest(sop, addCapabilityPack([], 'x-api'));
    const options = templateSelectionFromManifest(forced);
    expect(options.preferredStack).toBe('x');
    expect(options.extraStacks).toEqual(['x']);
    expect(pickOfficialTemplate(sop, options)?.id).toBe('xdk');
  });
});
