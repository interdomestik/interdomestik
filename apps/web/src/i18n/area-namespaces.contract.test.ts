// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SRC, clientUses, listFiles } from './area-namespaces.test-support';
import * as i18n from './messages';

// Only the default locale is needed here; the real module also builds Next.js navigation.
vi.mock('./routing', () => ({ routing: { defaultLocale: 'sq' } }));

/**
 * A client component can only translate what its area hands to NextIntlClientProvider. A missing
 * namespace draws raw keys and logs MISSING_MESSAGE, so every namespace the client parts of an
 * area use must be in that area's list.
 */
const BASE = i18n.BASE_NAMESPACES;

// Longest directory first: a route file belongs to the first area that contains it.
const AREAS = [
  ['app/[locale]/(app)/member/', [i18n.APP_NAMESPACES]],
  ['app/[locale]/(app)/', [BASE, i18n.APP_NAMESPACES]],
  ['app/[locale]/(agent)/agent/', [i18n.AGENT_NAMESPACES]],
  ['app/[locale]/(staff)/staff/', [BASE, i18n.STAFF_NAMESPACES]],
  ['app/[locale]/admin/', [BASE, i18n.ADMIN_NAMESPACES]],
  ['app/[locale]/(site)/', [BASE, i18n.SITE_NAMESPACES]],
  ['app/[locale]/(auth)/', [BASE, i18n.AUTH_NAMESPACES]],
  ['app/[locale]/', [BASE]],
] as const;

const ROUTE_FILE = /\/(page|layout|template|default|loading|error|not-found)\.tsx$/;

// Modules that render their own provider, with exactly what they hand down.
const OWN_PROVIDERS: Record<string, readonly i18n.MessageNamespace[]> = {
  'app/[locale]/page.tsx': [...BASE, ...i18n.HOME_NAMESPACES],
  'app/track/[token]/page.tsx': ['claims-tracking'],
  'app/[locale]/(auth)/login/saved-draft-sign-in.tsx': ['freeStart'],
  'components/claims/claim-draft-intake/index.tsx': ['freeStart'],
};

// Files that render a provider fed by the area lists above.
const AREA_PROVIDERS = [
  'app/[locale]/_core.entry.tsx',
  'app/[locale]/(app)/_core.entry.tsx',
  'app/[locale]/(app)/member/_core.entry.tsx',
  'app/[locale]/(auth)/_core.entry.tsx',
  'app/[locale]/(site)/_core.entry.tsx',
  'components/shell/authenticated-shell.tsx',
];

function has(messages: unknown, key: string): boolean {
  let node = messages;
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object' || !(part in node)) return false;
    node = (node as Record<string, unknown>)[part];
  }
  return true;
}

const files = listFiles(SRC);
const routes = files.filter(file => file.startsWith('app/') && ROUTE_FILE.test(file));

async function catalogue(namespaces: readonly i18n.MessageNamespace[]) {
  return i18n.pickMessages(await i18n.loadAllMessages('en', { strict: true }), namespaces);
}

/**
 * The hooks of a module with its own provider may also run outside it (the component around the
 * provider), so in an area walk its own list counts for that module too.
 */
async function missing(entries: readonly string[], namespaces: readonly i18n.MessageNamespace[]) {
  const handed = await catalogue(namespaces);
  const result: string[] = [];
  for (const use of clientUses(entries, new Set(Object.keys(OWN_PROVIDERS)))) {
    const own = OWN_PROVIDERS[use.file];
    if (has(handed, use.key) || (own && has(await catalogue(own), use.key))) continue;
    result.push(`${use.key}  <- ${use.file}`);
  }
  return [...new Set(result)].sort((a, b) => a.localeCompare(b));
}

describe('client message namespaces per area', () => {
  it('knows every module that renders a client provider', () => {
    const providers = files.filter(file =>
      /<NextIntlClientProvider[\s>]/.test(readFileSync(path.join(SRC, file), 'utf8'))
    );
    expect(providers.sort((a, b) => a.localeCompare(b))).toEqual(
      [...AREA_PROVIDERS, ...Object.keys(OWN_PROVIDERS)].sort((a, b) => a.localeCompare(b))
    );
  });

  it.each(AREAS)('%s is handed every namespace its client parts use', async (area, lists) => {
    const entries = routes.filter(
      file => AREAS.find(([prefix]) => file.startsWith(prefix))?.[0] === area
    );
    expect(entries.length).toBeGreaterThan(0);
    const own = entries.filter(file => !OWN_PROVIDERS[file]);
    expect(await missing(own, lists.flat())).toEqual([]);
  });

  // The module's own hooks are judged by the area walk above; this judges what it renders.
  it.each(Object.entries(OWN_PROVIDERS))('%s hands down what it renders', async (file, list) => {
    const below = (await missing([file], list)).filter(line => !line.endsWith(`<- ${file}`));
    expect(below).toEqual([]);
  });

  it('keeps every catalogue file under a namespace key', async () => {
    const all = await i18n.loadAllMessages('en', { strict: true });
    const loose = Object.entries(all).filter(([, value]) => typeof value !== 'object');
    expect(loose.map(([key]) => key)).toEqual([]);
  });
});
