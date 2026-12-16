import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { require as load } from 'tsx/cjs/api';
import { PUBLIC_KEYS } from './release-artifact/config.mjs';
import { encode, sha256 } from './release-identity/entry.mjs';
import { makeRecord, signedRecord } from './release-identity-test-record.mjs';
import { doorSigner } from './release-identity-test-support.mjs';

const web = fileURLToPath(new URL('../../apps/web/', import.meta.url));
const cli = createRequire(join(web, 'package.json')).resolve('@playwright/test/cli');
const read = name => load(join(web, 'e2e/door-7b-hosted', name + '.ts'), import.meta.url);
const { actors, actorNames, resources } = read('catalogue');
const { origin } = read('hosted-origin');
const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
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

export { web, cli, read, source, indexed, evidence, storageOrigin, fixture };
