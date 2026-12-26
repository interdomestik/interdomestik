// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SRC, clientUses, listModules, readModule } from './area-namespaces.test-support';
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
  // Of `common` it hands down only the two answers to a language that was not saved.
  'app/[locale]/components/public-frame.tsx': ['common', 'nav'],
  'app/track/[token]/page.tsx': ['claims-tracking'],
  'app/[locale]/(auth)/login/saved-draft-sign-in.tsx': ['freeStart'],
  'components/claims/claim-draft-intake/index.tsx': ['freeStart'],
};

// Modules whose translator has no namespace and keys the walk cannot read, with what they use.
const DYNAMIC_KEYS: Record<string, readonly i18n.MessageNamespace[]> = {
  'app/[locale]/components/home/closed-situation-guidance.tsx': [
    'accidentJourney',
    'flightJourney',
    'freeStart',
    'hero',
    'injuryJourney',
    'propertyJourney',
  ],
  // Its title key is read at each caller, from the `titleKey` attribute.
  'components/ui/localized-page-skeleton.tsx': ['common'],
};

// Accepted although not a plain form: a namespaced translator built inside an array.
const LISTED_FORMS = ["components/pricing/pricing-table/index.tsx useTranslations('pricing')"];

const LOCALES = ['de', 'en', 'mk', 'sq', 'sr'];

// The top keys of a catalogue file: its own name, except for these.
const TOP_KEYS: Record<string, readonly string[]> = {
  admin: [],
  'admin-audit-log': ['admin'],
  'admin-branches': ['admin'],
  'admin-claims': ['admin', 'admin_claims'],
  'admin-commissions': ['admin'],
  'admin-common': ['admin'],
  'admin-dashboard': ['admin'],
  'admin-failed-deliveries': ['admin'],
  'admin-leads': ['admin'],
  'admin-settings': ['admin'],
  'admin-users': ['admin'],
  'agent-commissions': ['agent'],
  freeStartResult: ['freeStart'],
  freeStartResultEvidence: ['freeStart'],
  'membership-success': ['membership'],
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

// Parsed once while the file loads: reading every module takes longer than one test may.
const modules = listModules();
const routes = modules
  .map(([file]) => file)
  .filter(file => file.startsWith('app/') && ROUTE_FILE.test(file));

async function catalogue(namespaces: readonly i18n.MessageNamespace[]) {
  return i18n.pickMessages(await i18n.loadAllMessages('en', { strict: true }), namespaces);
}

// A key may begin with a namespace, or by mistake with the file name of one: both are looked up.
const NAMESPACES = [
  ...new Set([
    ...Object.keys(await i18n.loadAllMessages('en', { strict: true })),
    ...i18n.MESSAGE_NAMESPACES,
  ]),
];

/**
 * The hooks of a module with its own provider may also run outside it (the component around the
 * provider), so in an area walk its own list counts for that module too.
 */
async function missing(entries: readonly string[], namespaces: readonly i18n.MessageNamespace[]) {
  const handed = await catalogue(namespaces);
  const result: string[] = [];
  const stops = new Set(Object.keys(OWN_PROVIDERS));
  for (const use of clientUses(entries, stops, DYNAMIC_KEYS, NAMESPACES)) {
    const own = OWN_PROVIDERS[use.file];
    if (has(handed, use.key) || (own && has(await catalogue(own), use.key))) continue;
    result.push(`${use.key}  <- ${use.file}`);
  }
  return [...new Set(result)].sort((a, b) => a.localeCompare(b));
}

function isFilled(value: unknown): boolean {
  return (
    !!value && typeof value === 'object' && !Array.isArray(value) && !!Object.keys(value).length
  );
}

describe('client message namespaces per area', () => {
  it('knows every client provider, one in each listed module', () => {
    const counts = modules.map(([file, module]) => [file, module.providers] as const);
    const listed = [...AREA_PROVIDERS, ...Object.keys(OWN_PROVIDERS)];
    expect(Object.fromEntries(counts.filter(([, count]) => count > 0))).toEqual(
      Object.fromEntries(listed.map(file => [file, 1]))
    );
  });

  it('meets next-intl only in the plain forms it can check', () => {
    const found = modules.flatMap(([, module]) => module.findings);
    const form = (finding: string) => finding.replace(/:\d+ /, ' ');
    expect(found.filter(finding => !LISTED_FORMS.includes(form(finding)))).toEqual([]);
    expect(found.map(form)).toEqual(expect.arrayContaining(LISTED_FORMS));
  });

  it('lists only modules whose keys it cannot read', () => {
    expect(Object.keys(DYNAMIC_KEYS).filter(file => !readModule(file).open)).toEqual([]);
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

  it.each(LOCALES)('%s keeps every catalogue file under its namespace key', locale => {
    const dir = path.join(SRC, 'messages', locale);
    const names = readdirSync(dir)
      .filter(file => file.endsWith('.json'))
      .map(file => file.slice(0, -'.json'.length));
    names.sort((a, b) => a.localeCompare(b));
    expect(names).toEqual([...i18n.MESSAGE_NAMESPACES].sort((a, b) => a.localeCompare(b)));
    const wrong = names.filter(name => {
      const content = JSON.parse(readFileSync(path.join(dir, `${name}.json`), 'utf8')) as object;
      const tops = Object.entries(content);
      const keys = tops.map(([key]) => key).sort((a, b) => a.localeCompare(b));
      return (
        !tops.every(([, value]) => isFilled(value)) ||
        keys.join() !== (TOP_KEYS[name] ?? [name]).join()
      );
    });
    expect(wrong).toEqual([]);
  });
});
