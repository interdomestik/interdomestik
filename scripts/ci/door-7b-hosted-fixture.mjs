import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { read } from './door-7b-hosted-runtime.mjs';
import { PUBLIC_KEYS } from './release-artifact/config.mjs';
import { encode, sha256 } from './release-identity/entry.mjs';
import { makeRecord, signedRecord } from './release-identity-test-record.mjs';
import { doorSigner } from './release-identity-test-support.mjs';

const web = fileURLToPath(new URL('../../apps/web/', import.meta.url));
const cli = createRequire(join(web, 'package.json')).resolve('@playwright/test/cli');
const { actors, actorNames, resources, transfers, coverage } = read('catalogue');
const { selection } = read('outcomes');
const { pdf } = read('documents');
const { origin } = read('hosted-origin');
const source = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const storage = 'abcdefghijklmnopqrst';
const storageOrigin = `https://${storage}.supabase.co`;
const indexed = (keys, value) => Object.fromEntries(keys.map(k => [k, value(k)]));
const evidence = sha256('synthetic');

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), '7b-h-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (file, bytes) => writeFileSync(join(dir, file), bytes);
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: tmpdir(),
    PW_EXTERNAL_SERVER: '1',
    PW_DOOR_7B_HOSTED: '1',
    PW_DOOR_7B_ORIGIN: origin,
    NEXT_PUBLIC_SUPABASE_URL: storageOrigin,
    PW_7B_RELEASE_DIR: dir,
  };
  const binding = {
    deployEnvironment: 'staging',
    origin,
    supabaseUrl: storageOrigin,
    productionRef: 'z'.repeat(20),
    billingTestMode: '0',
    publicBillingTestMode: '0',
    cspMode: 'off',
    publicKeyFingerprints: indexed(PUBLIC_KEYS, () => evidence),
  };
  const config = encode({
    version: 1,
    environment: 'staging',
    origin,
    teamId: 'team_synthetic',
    projectId: 'prj_synthetic',
    target: 'preview',
    production: false,
    docker: binding,
    vercel: binding,
  });
  const record = makeRecord({
    environment: 'staging',
    door: new URL(origin).hostname,
    commitSha: source,
    projectId: 'prj_synthetic',
    teamId: 'team_synthetic',
    configSha256: sha256(config),
  });
  const signed = signedRecord(encode(record));
  const alias = {
    alias: record.door,
    deploymentId: record.deploymentId,
    projectId: record.projectId,
    redirect: null,
  };
  write('alias.json', encode(alias));
  write('door.json', signed.recordBytes);
  write('door.sig', signed.recordSignature);
  write('config.json', config);
  const plan = {
    run: '40bfb8c7-47b7-4cc1-a0ef-9c71bf7a1c65',
    source,
    record,
    doorKey: doorSigner.key.split(' ', 2).join(' '),
    revoked: [],
    syntheticOnly: true,
    ingress: evidence,
    w3: evidence,
    w3d: evidence,
    w6: evidence,
    w6r: evidence,
    storage: {
      project: storage,
      adapter: 'real',
      dataApi: false,
      objectPolicies: 0,
      'claim-evidence': { public: false, size: 52428800, approvedMimeCount: 19 },
      policies: { public: false, size: 15000000, approvedMimeCount: 4 },
      approvedAccess: true,
      legacy: 'absent',
      configurationEvidence: evidence,
    },
    accounts: indexed(actorNames, k => ({
      id: k,
      branchId: null,
      email: k + '@example.invalid',
      landing: '/' + actors[k].locale + '/home',
    })),
    documents: indexed(resources, k => ({ claimId: k, documentId: 'd-' + k })),
    office: null,
    multipart: { trigger: 'open', file: 'file', submit: 'submit', intentHeader: 'x-upload-intent' },
  };
  function pin(next) {
    const bytes = encode(next);
    env.PW_7B_APPROVAL_SHA256 = sha256(bytes);
    write('approval.json', bytes);
  }
  pin(plan);
  return { env, plan, alias, pin, write, dir };
}

export function node(args, env) {
  const result = spawnSync(process.execPath, args, {
    cwd: web,
    env,
    encoding: 'utf8',
    timeout: 240_000,
  });
  if (result.error) throw result.error;
  return result;
}

export function receipts(plan, approval) {
  const measured = {
    run: plan.run,
    approval,
    cases: selection(plan),
    matrix: coverage(),
    published: indexed(transfers, k => 'doc-' + k),
  };
  const browser = encode(measured);
  const owner = {
    browserSha256: sha256(browser),
    audit: indexed(actorNames, a => indexed(resources, r => sha256(a + r))),
    transfers: indexed(transfers, k => ({
      documentId: measured.published[k],
      audit: evidence,
      publications: 1,
      objectSha256: pdf(plan.run + '-' + k).hash,
    })),
    overwriteDenied: evidence,
    lostResponseReconciled: evidence,
    failedUploadRecovered: evidence,
    uploadCredential: { outcome: 'expired', evidence },
    office: null,
  };
  return { measured, browser, owner };
}

// Stage one deletion in a disposable index. The real files, HEAD and user index stay intact.
export function changedIndex(dir, file) {
  const GIT_INDEX_FILE = join(dir, 'test-index');
  const options = { cwd: join(web, '../..'), env: { GIT_INDEX_FILE, TMPDIR: tmpdir() } };
  execFileSync('/usr/bin/git', ['read-tree', 'HEAD'], options);
  execFileSync('/usr/bin/git', ['update-index', '--force-remove', '--', file], options);
  return GIT_INDEX_FILE;
}

// Keep Git and signature verification real. Stop at the Playwright subprocess.
const offline = `
  import child from 'node:child_process';
  import { syncBuiltinESMExports } from 'node:module';
  const spawn = child.spawnSync;
  child.spawnSync = (command, ...rest) =>
    command === process.execPath ? {status: 0} : spawn(command, ...rest);
  syncBuiltinESMExports();
`;
export const launchArgs = [
  '--import',
  'data:text/javascript,' + encodeURIComponent(offline),
  '../../scripts/ci/door-7b-hosted.mjs',
  'run',
];

export { web, cli, read, source, evidence, storageOrigin, fixture };
