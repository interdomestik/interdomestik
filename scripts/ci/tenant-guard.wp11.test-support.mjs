import assert from 'node:assert/strict';
import { KERNEL, PACKAGES, pinsOf } from './tenant-guard-test-support.mjs';
import { C1_ADMISSIONS } from './tenant-guard/c1-admissions.mjs';
import { createModuleGraph } from './tenant-guard/modules.mjs';
import { evaluate, sha256 } from './tenant-guard/rules.mjs';

export function runAdmitted(changes, admissions, base = {}) {
  const trusted = new Map(Object.entries({ ...KERNEL, ...base }));
  const sources = new Map(trusted);
  for (const [file, text] of Object.entries(changes)) {
    if (text === null) sources.delete(file);
    else sources.set(file, text);
  }
  const graph = createModuleGraph({
    sources,
    packages: PACKAGES,
    appAliases: [['@/', 'apps/web/src/']],
  });
  return evaluate({
    sources,
    trusted,
    graph,
    contracts: [],
    legacyPins: pinsOf(trusted),
    admissions,
  });
}

const AUTH = 'apps/web/src/lib/auth';
const OTP = 'apps/web/src/app/api/auth/[...all]';
const PROVIDERS = `${AUTH}/providers.ts`;
const BINDING = `${AUTH}/mail-delivery-binding.ts`;
const ROUTE = `${OTP}/neutral-otp-route.ts`;
const SESSION = `${OTP}/neutral-otp-session.ts`;
const CONSUMER = `${AUTH}/wp11-test-consumer.ts`;
const TENANT = 'packages/database/src/tenant.ts';
const AUTHORITY = 'packages/database/src/tenant-authority.ts';

const predecessorIds = [
  'wp10-closed-pilot-member-fence-2026-12',
  'wp10-neutral-otp-session-2026-11',
];
const successorIds =
  'wp11-member-fence-auth-delivery-2026-12 wp11-neutral-otp-delivery-2026-12'.split(' ');
const ADMISSION_IDS = [...predecessorIds, ...successorIds];

const sourceEntry = (file, sha256, units) => ({ file, sha256, units });
const expectedProviders = sourceEntry(
  PROVIDERS,
  '8db689bb613e8399190c31feddf512687c561d8c22d702d7addced9aefabc721',
  ['buildAuthProviders', 'scheduleSignInOtpDelivery']
);
const expectedBinding = sourceEntry(
  BINDING,
  '7b4a7f056015d80f58483192145e3386dadae9f5cdfdbe7295820ddf7c80de99',
  [
    'otpDispatch',
    'activation',
    'withSignInMailBinding',
    'readSignInMailBinding',
    'withActivationMailBinding',
    'readActivationMailBinding',
  ]
);
const expectedRoute = sourceEntry(
  ROUTE,
  '8b037a746e38be771000c77ca37a78abfc1484fa13bc50e269872adebb9a23ee',
  []
);

export function assertWp11AdmissionShape() {
  const [providersBefore, routeBefore, providersAfter, routeAfter] =
    ADMISSION_IDS.map(findAdmission);
  assert.deepEqual(providersAfter.files, [
    ...providersBefore.files.map(file => (file.file === PROVIDERS ? expectedProviders : file)),
    expectedBinding,
  ]);
  assert.deepEqual(
    routeAfter.files,
    routeBefore.files.map(file => (file.file === ROUTE ? expectedRoute : file))
  );
  assert.deepEqual(providersAfter.sinkEdges, providersBefore.sinkEdges);
  assert.deepEqual(routeAfter.sinkEdges, routeBefore.sinkEdges);
}

function findAdmission(id) {
  const admission = C1_ADMISSIONS.find(entry => entry.id === id);
  assert.ok(admission, `missing ${id}`);
  return admission;
}

// As in the admin claims admission test, bind the real policy entries to small source fixtures.
// One retained transaction reaches the provider and session closures independently.
const fixture = {
  [TENANT]: `import { readTenantAuthority } from './tenant-authority';\n${KERNEL[TENANT].replace(
    'return dbRls.transaction(action);',
    'readTenantAuthority(context); return dbRls.transaction(action);'
  )}`,
  [CONSUMER]: [
    "import { withTenantContext } from '@interdomestik/database';",
    "import { buildAuthProviders } from './providers';",
    `import { protectNeutralOtpSession } from '@/${SESSION.slice('apps/web/src/'.length, -3)}';`,
    'export function provider() {',
    '  return withTenantContext({}, tx => buildAuthProviders(tx));',
    '}',
    'export function session() {',
    '  return withTenantContext({}, tx => protectNeutralOtpSession(tx));',
    '}',
  ].join('\n'),
};
const previous = {
  [PROVIDERS]: 'export function buildAuthProviders(tx: any) { return tx.select(); } // previous\n',
  [ROUTE]: 'export function handleNeutralOtpPost() { return true; } // previous\n',
  [SESSION]: 'export function protectNeutralOtpSession(tx: any) { return tx.select(); }\n',
};
const reviewed = {
  ...previous,
  [PROVIDERS]: [
    "import { readSignInMailBinding } from './mail-delivery-binding';",
    'function scheduleSignInOtpDelivery() { return readSignInMailBinding(); }',
    'export function buildAuthProviders(tx: any) {',
    '  if (scheduleSignInOtpDelivery()) return tx.select();',
    '}',
    '',
  ].join('\n'),
  [BINDING]: [
    "import { AsyncLocalStorage } from 'node:async_hooks';",
    'const otpDispatch = new AsyncLocalStorage();',
    'export function readSignInMailBinding() { return otpDispatch.getStore(); }',
    '',
  ].join('\n'),
  [ROUTE]: 'export function handleNeutralOtpPost() { return true; } // reviewed\n',
};
export const wp11BundleDrifts = [
  ...[PROVIDERS, BINDING, ROUTE].map(file => [
    `one changed byte in ${file.split('/').at(-1)}`,
    { [file]: `${reviewed[file].slice(0, -1)} ` },
    file === ROUTE ? 'protectNeutralOtpSession' : 'buildAuthProviders',
  ]),
  ['missing mail-delivery-binding.ts', { [BINDING]: null }, 'buildAuthProviders'],
];

export function judgeWp11({ predecessor = false, priorGuard = false, changes = {} } = {}) {
  const admissions = ADMISSION_IDS.map(findAdmission);
  const shared = Object.fromEntries(
    admissions.flatMap(({ files }) => files.map(({ file }) => [file, 'export {};\n']))
  );
  delete shared[BINDING];
  const bind = (admission, image) => ({
    ...admission,
    files: admission.files.map(entry => ({
      ...entry,
      sha256: sha256(image[entry.file] ?? shared[entry.file]),
    })),
  });
  const pinned = admissions.map((entry, index) => bind(entry, index < 2 ? previous : reviewed));
  const image = predecessor ? previous : reviewed;
  const baseline = { ...fixture, [SESSION]: previous[SESSION].replace('select()', 'select(1)') };
  return runAdmitted(
    { ...shared, ...image, ...changes },
    priorGuard ? pinned.slice(0, 2) : pinned,
    baseline
  );
}

export const wp11KernelDrift = {
  [AUTHORITY]: KERNEL[AUTHORITY].replace('return authority;', 'return {};'),
};
