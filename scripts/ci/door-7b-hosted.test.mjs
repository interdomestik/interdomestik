import assert from 'node:assert/strict';
import { existsSync, symlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { encode, sha256 } from './release-identity/entry.mjs';
import { byCodeUnit } from './release-identity/errors.mjs';
import {
  web,
  cli,
  read,
  source,
  node,
  receipts,
  changedIndex,
  launchArgs,
  evidence,
  storageOrigin,
  fixture,
} from './door-7b-hosted-fixture.mjs';

const { actors, resources, home } = read('catalogue');
const { admit, origin, permitted } = read('hosted-origin');
const { selection } = read('outcomes');
const { correlate } = read('correlate');
const { delivered, refused, pdf } = read('documents');

test('real runner stays off and rejects every missing switch without disclosing input', t => {
  const { env } = fixture(t);
  for (const key of ['PW_DOOR_7B_HOSTED', 'PW_EXTERNAL_SERVER', 'PW_7B_APPROVAL_SHA256']) {
    const r = node(['../../scripts/ci/door-7b-hosted.mjs', 'run'], {
      ...env,
      [key]: '',
      PW_7B_KS_MEMBER_PASSWORD: 'synthetic-canary',
    });
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim(), 'Hosted 7b refused or incomplete');
    assert.equal(r.stdout, '');
  }
});

test('real Playwright project collects all journeys only for a signed staging candidate', t => {
  const { env, plan, pin, dir } = fixture(t);
  const list = extra =>
    node(
      [cli, 'test', '--config=playwright.door-7b-hosted.config.ts', '--list', '--reporter=list'],
      { ...env, ...extra }
    );
  assert.equal(list({ PW_DOOR_7B_ORIGIN: 'https://interdomestik.com' }).status, 1);
  for (const office of [null, { claimId: 'office', documentId: 'paper' }]) {
    pin({ ...plan, office });
    const r = list({});
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const cases = r.stdout
      .split('\n')
      .filter(s => s.includes('[door-7b-hosted]'))
      .map(s => s.split(' › ').at(-1))
      .sort(byCodeUnit);
    assert.equal(cases.length, office ? 30 : 29);
    assert.equal(cases.includes('closed office document'), Boolean(office));
    assert.deepEqual(cases, selection({ ...plan, office }));
    assert.equal(existsSync(join(dir, 'browser.json')), false);
  }
});

test('release admission rejects adjacent origins, ambient authority, wrong storage and replaced deployments', t => {
  const { env, plan, alias, pin, write } = fixture(t);
  assert.equal(admit(env, source).storageOrigin, storageOrigin);
  for (const target of [
    'https://interdomestik.com',
    'https://preview.vercel.app',
    'https://ks.interdomestik.com',
    origin + '.invalid',
    origin + '/',
    origin + ':444',
    'http://localhost:3111',
    '',
  ]) {
    assert.throws(() => admit({ ...env, PW_DOOR_7B_ORIGIN: target }, source));
  }
  for (const change of [
    { NEXT_PUBLIC_SUPABASE_URL: '' },
    { NEXT_PUBLIC_SUPABASE_URL: origin },
    { INTERDOMESTIK_E2E_FAKE_STORAGE_SIGNING: '1' },
    { PW_TEST_CONNECT_WS_ENDPOINT: 'remote' },
    { DATABASE_URL: 'present' },
    { SUPABASE_SERVICE_ROLE_KEY: 'present' },
    { PW_7B_APPROVAL_SHA256: evidence },
  ]) {
    assert.throws(() => admit({ ...env, ...change }, source));
  }
  assert.throws(() => admit(env, 'b'.repeat(40)));
  for (const patch of [
    { projectId: 'prj_other' },
    { deploymentId: 'dpl_other' },
    { redirect: origin },
  ]) {
    write('alias.json', encode({ ...alias, ...patch }));
    assert.throws(() => admit(env, source));
  }
  write('alias.json', encode(alias));
  for (const storage of [
    { adapter: 'deterministic' },
    { dataApi: true },
    { objectPolicies: 1 },
    { project: 'b'.repeat(20) },
    { policies: { ...plan.storage.policies, public: true } },
  ]) {
    pin({ ...plan, storage: { ...plan.storage, ...storage } });
    assert.throws(() => admit(env, source));
  }
  pin(plan);
  write('door.sig', Buffer.alloc(0));
  assert.throws(() => admit(env, source));
});

test('release admission refuses relative paths, the repository and symlinks back into it', t => {
  const { env, dir } = fixture(t);
  const link = join(dir, 'inside');
  symlinkSync(web, link, 'dir');
  const check = path => admit({ ...env, PW_7B_RELEASE_DIR: path }, source);
  assert.equal(check(dir).source, source);
  for (const path of [relative(process.cwd(), dir), join(web, '../..'), web, link]) {
    assert.throws(() => check(path), { message: 'Hosted 7b evidence refused' });
  }
});

test('run refuses changed release, browser, JSON and transitive aliased inputs before launch', t => {
  const { env, dir, plan } = fixture(t);
  for (const actor of Object.keys(plan.accounts)) env[`PW_7B_${actor}_PASSWORD`] = 'synthetic';
  const clean = node(launchArgs, env);
  assert.equal(clean.status, 0, clean.stderr);
  for (const file of [
    'scripts/ci/release-identity/record.mjs',
    'scripts/ci/release-artifact/config.mjs',
    'packages/database/src/release-migration-path.mts',
    'apps/web/e2e/routes.ts',
    'apps/web/e2e/gate/rate-limit-aware-get.ts',
    'apps/web/src/lib/storage/evidence-bucket.ts',
    'apps/web/src/messages/sq/claims.json',
  ]) {
    const dirty = node(launchArgs, { ...env, GIT_INDEX_FILE: changedIndex(dir, file) });
    assert.equal(dirty.status, 1, file);
    assert.equal(dirty.stderr.trim(), 'Hosted 7b refused or incomplete');
    assert.equal(dirty.stdout, '');
  }
});

test('network policy distinguishes the admitted transfer from another host, bucket or navigation', () => {
  const path =
    '/storage/v1/object/upload/sign/claim-evidence/pii/tenants/tenant_ks/claims/c1/f.pdf';
  const allowed = (url, method = 'PUT') => permitted(new URL(url), storageOrigin, method);
  assert.ok(allowed(origin + '/api/health', 'GET'));
  assert.ok(allowed(storageOrigin + path));
  assert.equal(allowed(storageOrigin + path, 'GET'), false);
  assert.equal(allowed(storageOrigin + path.replace('claim-evidence', 'policies')), false);
  assert.equal(allowed('https://preview.vercel.app' + path), false);
});

test('matrix keeps 17 combinations, both pilot agents, six directions and resource distinctions', () => {
  const all = Object.values(actors);
  assert.equal(all.length, 24);
  assert.equal(resources.length, 9);
  assert.equal(new Set(all.map(a => a.tenant + '/' + a.role)).size, 17);
  const denied = new Set();
  for (const { tenant, allowed } of all)
    for (const key of resources) {
      if (tenant === home(key)) continue;
      assert.ok(!allowed.includes(key));
      denied.add(tenant + '/' + home(key));
    }
  assert.equal(denied.size, 6);
  assert.deepEqual(actors.MK_STAFF.allowed, ['MK_ASSIGNED']);
  assert.deepEqual(actors.KS_STAFF_UNASSIGNED.allowed, ['KS_PEER_STAFF']);
  assert.deepEqual(actors.PILOT_MK_AGENT.allowed, []);
  assert.deepEqual(actors.PILOT_MK_AGENT_2.allowed, []);
});

test('same-size substituted bytes, inline PDF and a denial leaking metadata fail', () => {
  const hash = pdf('one').hash;
  const headers = {
    'content-type': 'application/pdf',
    'content-disposition': 'attachment',
    'cache-control': 'private, no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'content-security-policy':
      "sandbox; default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  };
  const reply = { status: 200, headers, sha256: hash };
  delivered(reply, hash);
  assert.throws(() => delivered(reply, pdf('two').hash));
  assert.throws(() =>
    delivered({ ...reply, headers: { ...headers, 'content-disposition': 'inline' } }, hash)
  );
  const stale = { status: 403, headers: {}, body: { error: 'acceptance_required' } };
  refused(stale, 'stale');
  assert.throws(() => refused(stale, 'deny'));
  assert.throws(() => refused({ ...stale, body: { ...stale.body, url: 'leak' } }, 'stale'));
  assert.throws(() => refused({ ...stale, body: { error: 'Forbidden' } }, 'conceal'));
});

test('office qualification requires the complete fence exactly when intake is included', t => {
  const { env, plan, pin } = fixture(t);
  const office = {
    signing: evidence,
    multipart: evidence,
    initial: evidence,
    confirmation: evidence,
    inbound: evidence,
    grants: evidence,
    picker: evidence,
    sharePacks: evidence,
    restrictedSql: evidence,
    ordinaryControls: evidence,
    bodyReads: 0,
    providerCalls: 0,
    disclosures: 0,
    publications: 0,
  };
  function verify(candidate, fence) {
    pin(candidate);
    const approval = env.PW_7B_APPROVAL_SHA256;
    const { browser, owner } = receipts(candidate, approval);
    const bytes = encode({ ...owner, office: fence });
    return correlate(candidate, approval, browser, bytes, sha256(bytes));
  }
  const included = { ...plan, office: { claimId: 'office', documentId: 'paper' } };
  assert.deepEqual(verify(included, office).office, office);
  assert.throws(() => verify(plan, office));
  assert.throws(() => verify(included, null));
  assert.throws(() => verify(included, { ...office, restrictedSql: null }));
  assert.throws(() => verify(included, { ...office, bodyReads: 1 }));
});

test('verify refuses drift even in a browser-only import with valid pinned evidence', t => {
  const { env, dir, plan, write } = fixture(t);
  const { browser, owner } = receipts(plan, env.PW_7B_APPROVAL_SHA256);
  write('browser.json', browser);
  write('owner.json', encode(owner));
  env.PW_7B_OWNER_SHA256 = sha256(encode(owner));
  const verify = () => node(['../../scripts/ci/door-7b-hosted.mjs', 'verify'], env);
  assert.equal(verify().status, 0);
  env.GIT_INDEX_FILE = changedIndex(dir, 'apps/web/e2e/routes.ts');
  const dirty = verify();
  assert.equal(dirty.status, 1);
  assert.equal(dirty.stderr.trim(), 'Hosted 7b refused or incomplete');
  assert.equal(dirty.stdout, '');
});

test('real verify binds the measured browser run, object digests, provider expiry and every audit', t => {
  const { env, plan, write } = fixture(t);
  const approval = env.PW_7B_APPROVAL_SHA256;
  const { measured, browser, owner } = receipts(plan, approval);
  const run = value =>
    node(['../../scripts/ci/door-7b-hosted.mjs', 'verify'], { ...env, PW_7B_OWNER_SHA256: value });
  write('browser.json', browser);
  write('owner.json', encode(owner));
  const good = run(sha256(encode(owner)));
  assert.equal(good.status, 0, good.stderr);
  assert.equal(run(evidence).status, 1);
  for (const changed of [
    { ...owner, browserSha256: evidence },
    { ...owner, uploadCredential: { outcome: 'intent-expired', evidence } },
    { ...owner, audit: { ...owner.audit, KS_MEMBER: {} } },
    { ...owner, overwriteDenied: null },
    {
      ...owner,
      transfers: { ...owner.transfers, signed: { ...owner.transfers.signed, publications: 2 } },
    },
    {
      ...owner,
      transfers: {
        ...owner.transfers,
        signed: { ...owner.transfers.signed, objectSha256: evidence },
      },
    },
  ]) {
    assert.throws(() =>
      correlate(plan, approval, browser, encode(changed), sha256(encode(changed)))
    );
  }
  const incomplete = encode({ ...measured, cases: measured.cases.slice(1) });
  const wrong = encode({ ...owner, browserSha256: sha256(incomplete) });
  assert.throws(() => correlate(plan, approval, incomplete, wrong, sha256(wrong)));
});
