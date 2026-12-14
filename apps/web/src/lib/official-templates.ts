/**
 * Official starters for Export, and a hold-gate for Deploy.
 *
 * Templates are the vendor CLI/repo, not invented architecture.
 * Signed-in Deploy stays held only while runnable vendor checks (Vercel
 * Deployment Checks, Shopify CLI, GitHub Actions) are still open.
 * Anonymous viewers and non-runnable pack tools (SeaDance, Cluely, …)
 * get honest skip/unknown — they do not hold Deploy.
 */

import { OFFICIAL_CATALOG, type ChecklistItem, type LinkedSop } from '@/lib/linked-sop';

export type StudioViewer = 'anonymous' | 'signed-in';
export type StackCheckStatus = 'pending' | 'done' | 'skip' | 'unknown';

/** Stacks UVAI can actually verify in-product. Pack-named tools are unknown. */
const RUNNABLE_STACKS = new Set(['vercel', 'shopify', 'github']);

export interface OfficialTemplate {
  id:
    | 'vercel-next'
    | 'shopify-cli'
    | 'webflow-devlink'
    | 'google-gemini-live'
    | 'openai-responses'
    | 'nvidia-genai'
    | 'groq-appgen'
    | 'xdk';
  stack: string;
  name: string;
  clone: string;
  repo: string;
  docsUrl: string;
}

export const OFFICIAL_TEMPLATES: readonly OfficialTemplate[] = [
  {
    id: 'vercel-next',
    stack: 'vercel',
    name: 'create-next-app',
    clone: 'npx create-next-app@latest',
    repo: 'https://github.com/vercel/next.js/tree/canary/packages/create-next-app',
    docsUrl: 'https://nextjs.org/docs/app/getting-started/installation',
  },
  {
    id: 'shopify-cli',
    stack: 'shopify',
    name: 'Shopify CLI app',
    clone: 'npm init @shopify/app@latest',
    repo: 'https://github.com/Shopify/cli',
    docsUrl: 'https://shopify.dev/docs/apps/build/cli-for-apps',
  },
  {
    id: 'webflow-devlink',
    stack: 'webflow',
    name: 'Webflow DevLink & MCP Examples',
    clone: 'git clone https://github.com/webflow/devlink-examples.git',
    repo: 'https://github.com/webflow/devlink-examples',
    docsUrl: 'https://developers.webflow.com',
  },
  {
    id: 'google-gemini-live',
    stack: 'gemini',
    name: 'Gemini Live API Web Console',
    clone: 'git clone https://github.com/google-gemini/live-api-web-console.git',
    repo: 'https://github.com/google-gemini/live-api-web-console',
    docsUrl: 'https://ai.google.dev/gemini-api/docs/live',
  },
  {
    id: 'openai-responses',
    stack: 'openai',
    name: 'OpenAI Responses Starter App',
    clone: 'git clone https://github.com/openai/openai-responses-starter-app.git',
    repo: 'https://github.com/openai/openai-responses-starter-app',
    docsUrl: 'https://platform.openai.com/docs',
  },
  {
    id: 'nvidia-genai',
    stack: 'nvidia',
    name: 'NVIDIA GenerativeAIExamples',
    clone: 'git clone https://github.com/NVIDIA/GenerativeAIExamples.git',
    repo: 'https://github.com/NVIDIA/GenerativeAIExamples',
    docsUrl: 'https://docs.nvidia.com/nim',
  },
  {
    id: 'groq-appgen',
    stack: 'groq',
    name: 'Groq AppGen Starter',
    clone: 'git clone https://github.com/groq/groq-appgen.git',
    repo: 'https://github.com/groq/groq-appgen',
    docsUrl: 'https://console.groq.com/docs',
  },
  {
    id: 'xdk',
    stack: 'x',
    name: 'XDK (X API SDK generator)',
    clone: 'git clone https://github.com/xdevplatform/xdk.git',
    repo: 'https://github.com/xdevplatform/xdk',
    docsUrl: 'https://github.com/xdevplatform/xdk-python',
  },
];

export function detectedStacks(sop: LinkedSop | null | undefined): Set<string> {
  const stacks = new Set<string>();
  for (const item of sop?.checklist || []) {
    if (item.source === 'stack' && item.stack) stacks.add(item.stack);
  }
  for (const entity of sop?.entities || []) {
    const entry = OFFICIAL_CATALOG.find((item) => item.name === entity.name);
    if (entry?.stack) stacks.add(entry.stack);
  }
  return stacks;
}

export function stackCheckItems(sop: LinkedSop | null | undefined): ChecklistItem[] {
  return (sop?.checklist || []).filter((item) => item.source === 'stack');
}

export function isRunnableStackCheck(item: ChecklistItem): boolean {
  return item.source === 'stack' && Boolean(item.stack && RUNNABLE_STACKS.has(item.stack));
}

export function stackCheckStatus(
  item: ChecklistItem,
  completedIds: Iterable<string>,
  viewer: StudioViewer = 'anonymous',
): StackCheckStatus {
  const done = new Set(completedIds);
  if (done.has(item.id)) return 'done';
  if (!isRunnableStackCheck(item)) return 'unknown';
  if (viewer === 'anonymous') return 'skip';
  return 'pending';
}

export function stackCheckStatusLabel(status: StackCheckStatus): string {
  switch (status) {
    case 'done':
      return 'Done';
    case 'pending':
      return 'Pending';
    case 'skip':
      return 'Skip — not runnable while signed out';
    case 'unknown':
      return 'Can be skipped — not a production hold. UVAI cannot run this check.';
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export interface StudioStackCheckView {
  id: string;
  title: string;
  status: StackCheckStatus;
  statusLabel: string;
  holdsShip: boolean;
}

export function studioStackCheckView(
  item: ChecklistItem,
  completedIds: Iterable<string>,
  viewer: StudioViewer = 'anonymous',
): StudioStackCheckView {
  const status = stackCheckStatus(item, completedIds, viewer);
  return {
    id: item.id,
    title: item.title,
    status,
    statusLabel: stackCheckStatusLabel(status),
    holdsShip: status === 'pending',
  };
}

export interface PickOfficialTemplateOptions {
  /**
   * Prefer the official template for this stack when it is present (e.g. `x`
   * when the Capability Pack generator family is `xdk`). Aligns Export with
   * the displayed generator family when multiple starters match.
   */
  preferredStack?: string | null;
  /** Extra stacks to treat as detected (force-added packs / manifest). */
  extraStacks?: Iterable<string>;
}

export function pickOfficialTemplate(
  sop: LinkedSop | null | undefined,
  options?: PickOfficialTemplateOptions,
): OfficialTemplate | null {
  const stacks = detectedStacks(sop);
  for (const stack of options?.extraStacks || []) {
    const normalized = stack.trim();
    if (normalized) stacks.add(normalized);
  }
  const preferred = options?.preferredStack?.trim();
  if (preferred && stacks.has(preferred)) {
    const match = OFFICIAL_TEMPLATES.find((template) => template.stack === preferred);
    if (match) return match;
  }
  for (const template of OFFICIAL_TEMPLATES) {
    if (stacks.has(template.stack)) return template;
  }
  return null;
}

export interface DeployHoldOptions {
  /**
   * When set, only pending runnable checks whose `stack` is in this list may
   * hold Deploy (activated Capability Packs). Omit to use all SOP stack checks.
   */
  activatedHoldStacks?: Iterable<string>;
}

export function deployHoldReason(
  sop: LinkedSop | null | undefined,
  completedIds: Iterable<string>,
  viewer: StudioViewer = 'anonymous',
  options?: DeployHoldOptions,
): string | null {
  const holdStacks = options?.activatedHoldStacks
    ? new Set([...options.activatedHoldStacks])
    : null;
  const pending = stackCheckItems(sop).filter((item) => {
    if (stackCheckStatus(item, completedIds, viewer) !== 'pending') return false;
    if (holdStacks && (!item.stack || !holdStacks.has(item.stack))) return false;
    return true;
  });
  if (pending.length === 0) return null;
  return `Production is held until ${pending.length} stack check(s) pass. Next: ${pending[0].title}`;
}

function nextAppFiles(projectName: string): Record<string, string> {
  return {
    'package.json': `${JSON.stringify({
      name: projectName,
      private: true,
      scripts: {
        dev: 'next dev',
        build: 'next build',
        start: 'next start',
      },
      dependencies: {
        next: '^15.5.0',
        react: '^19.1.0',
        'react-dom': '^19.1.0',
      },
      devDependencies: {
        '@types/node': '^22',
        '@types/react': '^19',
        '@types/react-dom': '^19',
        typescript: '^5',
      },
    }, null, 2)}\n`,
    'tsconfig.json': `${JSON.stringify({
      compilerOptions: {
        target: 'ES2017',
        lib: ['dom', 'dom.iterable', 'esnext'],
        allowJs: true,
        skipLibCheck: true,
        strict: true,
        noEmit: true,
        esModuleInterop: true,
        module: 'esnext',
        moduleResolution: 'bundler',
        resolveJsonModule: true,
        isolatedModules: true,
        jsx: 'preserve',
        incremental: true,
        plugins: [{ name: 'next' }],
        paths: { '@/*': ['./*'] },
      },
      include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts'],
      exclude: ['node_modules'],
    }, null, 2)}\n`,
    'next.config.ts': `import type { NextConfig } from 'next';\n\nconst nextConfig: NextConfig = {};\n\nexport default nextConfig;\n`,
    'app/layout.tsx': `export default function RootLayout({\n  children,\n}: Readonly<{ children: React.ReactNode }>) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n`,
    'app/page.tsx': `export default function Page() {\n  return (\n    <main>\n      <h1>${projectName}</h1>\n      <p>Official Next.js App Router starter. Prefer <code>npx create-next-app@latest</code> when scaffolding a new repo.</p>\n    </main>\n  );\n}\n`,
  };
}

function shopifyGuide(projectName: string, template: OfficialTemplate): string {
  return `# ${projectName} — Shopify CLI

Use the official CLI. Do not invent a storefront plugin.

\`\`\`bash
${template.clone}
\`\`\`

Docs: ${template.docsUrl}
CLI source: ${template.repo}
`;
}

export function officialTemplateFiles(
  projectName: string,
  sop: LinkedSop | null | undefined,
  options?: PickOfficialTemplateOptions,
): Record<string, string> {
  const template = pickOfficialTemplate(sop, options);
  if (!template) return {};
  if (template.id === 'vercel-next') {
    return {
      ...nextAppFiles(projectName),
      'TEMPLATE.md': `# Official template\n\n${template.clone}\n\n${template.repo}\n\n${template.docsUrl}\n`,
    };
  }
  if (template.id === 'shopify-cli') {
    return { 'SHOPIFY.md': shopifyGuide(projectName, template) };
  }
  return {
    'TEMPLATE.md': `# ${projectName} — ${template.name}\n\n\`\`\`bash\n${template.clone}\n\`\`\`\n\nRepo: ${template.repo}\nDocs: ${template.docsUrl}\n`,
  };
}
