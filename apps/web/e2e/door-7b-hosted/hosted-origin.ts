import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { configuration, ORIGINS } from '../../../../scripts/ci/release-artifact/config.mjs';
import { sha256 } from '../../../../scripts/ci/release-identity/entry.mjs';
import { authenticateRecord } from '../../../../scripts/ci/release-identity/record.mjs';
import { parseBytes } from '../../../../scripts/ci/release-identity/strict-json.mjs';
import { actorNames, resources } from './catalogue';

export const origin = ORIGINS.staging;
// Playwright loads this as CommonJS. The native Node runner sets cwd to its own web app.
const root = execFileSync('/usr/bin/git', ['rev-parse', '--show-toplevel'], {
  cwd: typeof __dirname === 'string' ? __dirname : process.cwd(),
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
}).trim();
export const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
export const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const account = z.strictObject({
  id,
  branchId: id.nullable(),
  email: z.email(),
  landing: z.string().regex(/^\/[a-z]{2}\/[\w/-]+$/u),
});
export const documentRef = z.strictObject({ claimId: id, documentId: id });
const bucket = (size: number, mimeCount: number) =>
  z.strictObject({
    public: z.literal(false),
    size: z.literal(size),
    approvedMimeCount: z.literal(mimeCount),
  });
const storage = z.strictObject({
  project: z.string().regex(/^[a-z0-9]{20}$/u),
  adapter: z.literal('real'),
  dataApi: z.literal(false),
  objectPolicies: z.literal(0),
  'claim-evidence': bucket(52_428_800, 19),
  policies: bucket(15_000_000, 4),
  approvedAccess: z.literal(true),
  legacy: z.enum(['absent', 'expired', 'invalidated']),
  configurationEvidence: digest,
});

// The owner pins the exact release plan independently of the signed deployment and alias observation.
const approval = z.strictObject({
  run: z.uuid(),
  source: z.string().regex(/^[a-f0-9]{40}$/u),
  record: z.record(z.string(), z.unknown()),
  doorKey: z.string(),
  revoked: z.array(digest),
  syntheticOnly: z.literal(true),
  ingress: digest,
  w3d: digest,
  w3: digest,
  w6: digest,
  w6r: digest,
  storage,
  accounts: z.record(z.enum(actorNames), account),
  documents: z.record(z.enum(resources), documentRef),
  office: documentRef.nullable(),
  multipart: z.strictObject({
    trigger: id,
    file: id,
    submit: id,
    intentHeader: z.string().regex(/^x-[a-z0-9-]*intent[a-z0-9-]*$/u),
  }),
});
export type Plan = z.infer<typeof approval>;
export function requireProof(condition: unknown): asserts condition {
  if (!condition) throw new Error('Hosted 7b evidence refused');
}

export function checkEnvironment(env: NodeJS.ProcessEnv) {
  requireProof(env.PW_EXTERNAL_SERVER === '1' && env.PW_DOOR_7B_HOSTED === '1');
  requireProof(env.PW_DOOR_7B_ORIGIN === origin);
  for (const key of [
    'PW_TEST_CONNECT_WS_ENDPOINT',
    'SELENIUM_REMOTE_URL',
    'PWDEBUG',
    'DEBUG',
    'PW_DOOR_7B',
    'INTERDOMESTIK_E2E_FAKE_STORAGE_SIGNING',
    'E2E_DETERMINISTIC',
    'E2E_MODE',
    'NEXT_PUBLIC_E2E_MODE',
    'DATABASE_URL',
    'DATABASE_URL_RLS',
    'SUPABASE_SERVICE_ROLE_KEY',
    'VERCEL_TOKEN',
  ]) {
    requireProof(!env[key]);
  }
}

function unique(values: string[]) {
  requireProof(new Set(values).size === values.length);
}

function fixtures(plan: Plan) {
  const people = Object.values(plan.accounts);
  unique(people.map(a => a.id));
  unique(people.map(a => a.email.toLowerCase()));
  const docs = Object.values(plan.documents);
  if (plan.office) docs.push(plan.office);
  unique(docs.map(d => d.documentId));
  unique(docs.map(d => d.claimId));
}

function releaseDirectory(input: string | undefined) {
  requireProof(input && isAbsolute(input));
  const declared = resolve(input);
  const physical = realpathSync.native(declared);
  for (const path of [declared, physical]) {
    requireProof(path !== root && !path.startsWith(root + sep));
  }
  return physical;
}

export function admit(env: NodeJS.ProcessEnv, source: string) {
  checkEnvironment(env);
  const releaseDir = releaseDirectory(env.PW_7B_RELEASE_DIR);
  const file = (name: string) => readFileSync(join(releaseDir, name));
  const bytes = file('approval.json');
  requireProof(sha256(bytes) === env.PW_7B_APPROVAL_SHA256);
  const plan = approval.parse(parseBytes(bytes, 'APPROVAL', 64 * 1024));
  fixtures(plan);
  const { record } = authenticateRecord(
    {
      recordBytes: file('door.json'),
      recordSignature: file('door.sig'),
    },
    {
      record: plan.record,
      firstRelease: plan.record.predecessorRecordSha256 === null,
      origin,
      doorKey: plan.doorKey,
      revokedSha256: plan.revoked,
    }
  );
  requireProof(
    record.environment === 'staging' && plan.source === source && record.commitSha === source
  );
  const profile = configuration(file('config.json'), record.configSha256, 'staging');
  requireProof(profile.projectId === record.projectId && profile.teamId === record.teamId);
  const storageOrigin = `https://${plan.storage.project}.supabase.co`;
  requireProof(profile.vercel.supabaseUrl === storageOrigin);
  requireProof(env.NEXT_PUBLIC_SUPABASE_URL === storageOrigin);
  requireProof(!env.SUPABASE_URL || env.SUPABASE_URL === storageOrigin);
  const observed = parseBytes(file('alias.json'), 'ALIAS');
  requireProof(
    observed.alias === record.door &&
      observed.projectId === record.projectId &&
      observed.deploymentId === record.deploymentId &&
      !observed.redirect
  );
  return { plan, storageOrigin, source, releaseDir };
}

export function hosted() {
  try {
    checkEnvironment(process.env);
    const source = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    return admit(process.env, source);
  } catch {
    throw new Error('Hosted 7b requires an approved staging release');
  }
}

export function permitted(url: URL, storage: string, method: string) {
  if (url.username || url.password) return false;
  if (url.origin === origin) return true;
  return (
    url.origin === storage &&
    ['OPTIONS', 'PUT'].includes(method) &&
    url.pathname.startsWith('/storage/v1/object/upload/sign/claim-evidence/pii/tenants/')
  );
}
