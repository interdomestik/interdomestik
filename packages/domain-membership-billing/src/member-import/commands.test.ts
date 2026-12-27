import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { executeImport, lookupImportOutcome } from './commands.server';
import { comparePopulation, groupSheet, prepareGroups, submissionMac } from './evidence.server';
import { importMac } from './mac.server';
import {
  decisionMac,
  Refusal,
  requestSchema,
  type PortalCheck,
  type Scope,
} from './protocol.server';
import {
  broker,
  company,
  direct,
  sheet,
  synthetic,
  vectorKey,
} from './__tests__/synthetic.test-support';

const tenant = 'tenant';
const authority = mintTestTenantAuthority(tenant, {
  purpose: 'session',
  userId: 'staff',
  role: 'staff',
});
const at = new Date('2026-12-20T09:00:00Z');
const q = { operation: 'submit', entity: 'entity', key: 'one', bytes: sheet(direct) };
function scope(): Scope {
  return {
    tenant,
    authority,
    provider: synthetic().provider,
    actor: 'staff',
    entity: 'entity',
    role: 'staff',
    mac: importMac(tenant)!,
  };
}
beforeEach(() => {
  vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', vectorKey);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it.each([undefined, '', 'a'.repeat(63), 'A'.repeat(64), 'g'.repeat(64), vectorKey + ' '])(
  'fails closed before provider or database use with missing or invalid configuration',
  async bad => {
    vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', bad);
    const { provider } = synthetic();
    const live = vi.spyOn(provider, 'live');
    for (const command of [executeImport, lookupImportOutcome])
      expect(await command(authority, provider, q)).toEqual({
        ok: false,
        code: 'import_unavailable',
      });
    expect(live).not.toHaveBeenCalled();
  }
);

it('pins five domain-separated HMAC vectors including UTF-8, null, empty and binary fields', () => {
  const expected = {
    file: '6edfe54eb575d15f3f78b76619bec8a43f6068105666532e1d910ce5e8e2e325',
    alias: '9c68dc942bf416690d45092c427c94b2f22bf9096763a6c59fe9e3b6f21dc887',
    list: '744f5add0999eb7e127d69d2f63a11385e72b32b84b5b611efd6f917c081a539',
    submit: '2bb593cf640e789fb44a3f7f2b1a60c455c0979ab99b93fd37859895a5babb76',
    decide: '0ec41c6abdb5c569b773f7bf5f4e53b68c7a5984063f9deb218535f04d5d436b',
  };
  const mac = importMac(tenant)!;
  for (const label of ['file', 'alias', 'list', 'submit', 'decide'] as const)
    expect(mac(label, 'é', null, '', 42, new Uint8Array([255, 0]))).toBe(expected[label]);
  expect(importMac(tenant, 'unknown')).toBeNull();
  expect(mac('alias', 'a')).not.toBe(importMac('other')!('alias', 'a'));
  expect(mac('list', 'a', 'bc')).not.toBe(mac('list', 'ab', 'c'));
});

it('retains first target order and dense group order, normalizes aliases and rejects expired rows', () => {
  const rows = groupSheet(
    sheet(
      company,
      direct,
      broker,
      company.replace('two@', 'another@'),
      company.replace('two@', 'new@').replace('fixture-agreement', 'next')
    ),
    at
  );
  expect(rows.map(g => g.map(r => r.line))).toEqual([[2, 5], [3], [4], [6]]);
  expect(rows[1][0].row).toMatchObject({ email: 'una@example.test', phone: '+38970123456' });
  expect(() => groupSheet(sheet(direct.replace('2040-12-31', '2026-12-19')), at)).toThrow(
    'invalid'
  );
  expect(() => groupSheet(sheet(direct.replace('direct', 'new_company')), at)).toThrow('invalid');
});

it('binds exact bytes, normalized rows, order, proof versions, predecessors and decision reasons', async () => {
  const s = scope();
  const bytes = sheet(direct, broker);
  const normalized = sheet(direct.replace('UNA', 'una'), broker);
  const groups = await prepareGroups(s, bytes, at);
  expect(groups).toHaveLength(2);
  expect((await prepareGroups(s, normalized, at))[0].digest).toBe(groups[0].digest);
  const file = s.mac('file', bytes);
  expect(file).not.toBe(s.mac('file', normalized));
  const original = submissionMac(s, 'key', file, groups, [null, null]);
  expect(original).not.toBe(submissionMac(s, 'key', file, [...groups].reverse(), [null, null]));
  expect(original).not.toBe(submissionMac(s, 'key', file, groups, ['previous', null]));
  const d = {
    operation: 'decide',
    key: 'key',
    entity: 'entity',
    listId: 'id',
    digest: groups[0].digest,
    choice: 'rejected',
  } as const;
  expect(decisionMac(s, { ...d, reason: 'duplicate' })).not.toBe(
    decisionMac(s, { ...d, reason: 'proof_invalid' })
  );
  const source = s.provider.source;
  s.provider.source = async (...args) => {
    const fact = (await source(...args))!;
    return { ...fact, evidence: { ...fact.evidence, objectVersion: 'next' } };
  };
  expect((await prepareGroups(s, bytes, at))[0].digest).not.toBe(groups[0].digest);
});

it('refuses withdrawn proof, incomplete population, closed agreement and missing identity', async () => {
  const s = scope();
  const groups = await prepareGroups(s, q.bytes, at);
  const compare = s.provider.comparison;
  s.provider.comparison = async (...args) => {
    const result = await compare(...args);
    return { ...result, observed: { ...result.observed, sources: [] } };
  };
  await expect(comparePopulation(s, groups, 'key', 'file', null)).rejects.toThrow('conflict');
  const source = s.provider.source;
  for (const kind of ['withdrawn', 'ended', 'identity', 'new_company']) {
    s.provider.source = async (...args) => {
      const fact = (await source(...args))!;
      if (kind === 'withdrawn')
        return { ...fact, evidence: { ...fact.evidence, state: 'revoked' } };
      if (kind === 'identity') return { ...fact, normalizedEmail: '' };
      if (kind === 'new_company')
        return { ...fact, target: { ...fact.target, origin: 'new_company' as never } };
      return { ...fact, active: false };
    };
    await expect(prepareGroups(s, sheet(company), at)).rejects.toThrow('conflict');
  }
});

it('rejects identity injection, non-session authorities, home mismatch and dead sessions', async () => {
  const { provider } = synthetic();
  for (const field of [
    'tenant',
    'actor',
    'role',
    'grant',
    'submittedAt',
    'rows',
    'verifiedBy',
    'assignmentId',
  ])
    expect(requestSchema.safeParse({ ...q, [field]: 'injected' }).success).toBe(false);
  for (const token of [
    mintTestTenantAuthority(tenant),
    mintTestTenantAuthority(tenant, {
      purpose: 'session',
      accessTenantId: 'other',
      userId: 'staff',
      role: 'staff',
    }),
  ]) {
    expect(await executeImport(token, provider, q)).toEqual({ ok: false, code: 'forbidden' });
  }
  provider.live = async () => ({ tenantId: tenant, tenantActive: false, sessionActive: true });
  expect(await executeImport(authority, provider, q)).toEqual({ ok: false, code: 'forbidden' });
  provider.live = async () => null;
  expect(await executeImport(authority, provider, q)).toEqual({ ok: false, code: 'forbidden' });
});

it('leaves a portal write unknown when the lookup after a lost acknowledgement is refused', async () => {
  const modes: string[] = [];
  vi.doMock('./attempt.server', () => ({
    attempt: (_scope: Scope, _request: unknown, mode: string) => {
      modes.push(mode);
      // The assignment ended after the commit, so the same lookup is refused.
      return Promise.reject(
        mode === 'write' ? new Error('connection lost') : new Refusal('forbidden')
      );
    },
  }));
  try {
    const { provider } = synthetic();
    const portal: PortalCheck = {
      predecessor: null,
      population: null,
      compare: () => {
        throw new Refusal('import_unavailable');
      },
    };
    expect(await executeImport(authority, provider, q, portal)).toEqual({
      ok: false,
      code: 'import_unavailable',
    });
    // Outside the portal the refusal keeps its own code.
    expect(await executeImport(authority, provider, q)).toEqual({ ok: false, code: 'forbidden' });
    expect(modes).toEqual(['write', 'lookup', 'write', 'lookup']);
  } finally {
    vi.doUnmock('./attempt.server');
  }
});
