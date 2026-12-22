import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comparePopulation, prepareGroups } from './evidence.server';
import {
  completePopulation,
  fixtureEvidence,
  fixtureSheet,
  registeredFixture,
} from './fixture.server';
import { importMac } from './mac.server';
import {
  issueFreshness,
  issueIntent,
  PROOF_LIFETIME_MS,
  readIntent,
  requireFreshness,
  shownGroups,
} from './proof.server';
import { Refusal, type PortalCheck, type Population, type Scope } from './protocol.server';
import { openStaffImportPortal } from './staff.server';
import { vectorKey } from './synthetic.test-support';

const mocks = vi.hoisted(() => ({
  readRecorded: vi.fn(),
  evaluateUpload: vi.fn(),
  readStaffImports: vi.fn(),
  execute: vi.fn(),
}));
vi.mock('./portal-reads.server', () => ({
  readRecorded: mocks.readRecorded,
  evaluateUpload: mocks.evaluateUpload,
  readStaffImports: mocks.readStaffImports,
}));
vi.mock('./commands.server', async importOriginal => ({
  ...(await importOriginal<typeof import('./commands.server')>()),
  executeImport: mocks.execute,
}));

const tenant = 'tenant_ks';
const fixture = registeredFixture(tenant)!;
const [{ id: entity }] = fixture.entities;
const [staff, peer, brokerWriter] = fixture.writers;
const at = new Date('2026-12-20T09:00:00Z');
const authorityOf = (userId = staff, role = 'staff', home = tenant) =>
  mintTestTenantAuthority(home, { purpose: 'session', userId, role });
const live = vi.fn();
const context = (session = 'session-a', authority = authorityOf()) => ({
  authority,
  session,
  live,
});
const DIRECT = 0;
const BROKER = 4;
const COMPANY = 6;

const grantFor = (index: number) => {
  const { entity: scopeEntity, target } = fixture.scopes[index];
  return {
    id: `assignment-${index}`,
    entity: scopeEntity,
    source: target.source,
    sponsor: target.sponsor,
  };
};
const [directScope, brokerScope, companyScope] = fixture.scopes;
function population(patch: Partial<Population> = {}): Population {
  return {
    at,
    complete: true,
    assignments: [0, 1, 2].map(grantFor),
    reservations: [],
    years: [
      { id: companyScope.target.year!, entity, sponsor: companyScope.target.sponsor!, limit: 2 },
    ],
    predecessor: null,
    ...patch,
  };
}
const mac = () => importMac(tenant)!;
function claim(
  index: number,
  scope = directScope,
  patch: Partial<Population['reservations'][number]> = {}
): Population['reservations'][number] {
  return {
    entity,
    origin: scope.target.origin,
    source: scope.target.source,
    sponsor: scope.target.sponsor,
    year: scope.target.year,
    alias: mac()('alias', fixture.rows[index].row.email),
    member: null,
    submitter: staff,
    released: false,
    slot: null,
    ...patch,
  };
}
function scope(): Scope {
  return {
    tenant,
    entity,
    actor: staff,
    role: 'staff',
    authority: authorityOf(),
    provider: fixtureEvidence(fixture, live),
    mac: mac(),
  };
}
const request = { key: 'key', file: 'file', predecessor: null };
const code = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (error instanceof Refusal) return error.code;
    throw error;
  }
  return 'admitted';
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', vectorKey);
  live.mockResolvedValue({ tenantId: tenant, tenantActive: true, sessionActive: true });
  mocks.readRecorded.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

describe('closed synthetic population', () => {
  it('has a portal for registered fixture tenants only', () => {
    expect(openStaffImportPortal(context())).not.toBeNull();
    expect(
      openStaffImportPortal(context('session-a', authorityOf(staff, 'staff', 'tenant_al')))
    ).toBeNull();
    expect(openStaffImportPortal({ ...context(), authority: {} as never })).toBeNull();
  });

  it('supplies evidence for exact fixture rows and refuses any changed cell, entity or tenant', async () => {
    const provider = fixtureEvidence(fixture, live);
    const { row } = fixture.rows[DIRECT];
    expect(await provider.source(tenant, entity, row)).toMatchObject({
      target: directScope.target,
    });
    for (const changed of [
      { ...row, first_name: 'Other' },
      { ...row, payment_reference: 'REAL-1' },
      { ...row, source: 'broker' as const },
    ])
      expect(await provider.source(tenant, entity, changed)).toBeNull();
    expect(await provider.source(tenant, 'other', row)).toBeNull();
    expect(await provider.source('tenant_mk', entity, row)).toBeNull();
    await expect(
      prepareGroups({ ...scope(), provider }, fixtureSheet(fixture, DIRECT, BROKER, COMPANY), at)
    ).resolves.toHaveLength(3);
  });

  it('gives a direct-only actor one answer before and after a hidden broker commit', () => {
    // RLS hides the broker list, so the rows read are identical. Coverage alone decides.
    const directOnly = population({ assignments: [grantFor(0)], years: [] });
    expect(code(() => completePopulation(fixture, mac(), directOnly))).toBe('import_unavailable');
    const covered = population({
      reservations: [claim(BROKER, brokerScope, { submitter: brokerWriter })],
    });
    expect(completePopulation(fixture, mac(), covered).sources[1].reservations).toHaveLength(1);
  });

  it.each<[string, () => Partial<Population>]>([
    ['truncated facts', () => ({ complete: false })],
    [
      'an ambiguous assignment',
      () => ({ assignments: [...[0, 1, 2].map(grantFor), { ...grantFor(0), id: 'second' }] }),
    ],
    [
      'an assignment outside the inventory',
      () => ({
        assignments: [...[0, 1, 2].map(grantFor), { ...grantFor(0), id: 'x', source: 'partner' }],
      }),
    ],
    [
      'an unknown contract year',
      () => ({
        years: [
          ...population().years,
          { id: 'other', entity, sponsor: companyScope.target.sponsor!, limit: 2 },
        ],
      }),
    ],
    [
      'an unknown writer',
      () => ({ reservations: [claim(DIRECT, directScope, { submitter: 'x' })] }),
    ],
    ['an unknown alias', () => ({ reservations: [claim(DIRECT, directScope, { alias: 'x' })] })],
    ['a bound member', () => ({ reservations: [claim(DIRECT, directScope, { member: 'm' })] })],
    [
      'an unsupported origin under a known sponsor',
      () => ({ reservations: [claim(COMPANY, companyScope, { origin: 'new_company' })] }),
    ],
  ])('closes on %s', (_name, patch) => {
    expect(code(() => completePopulation(fixture, mac(), population(patch())))).toBe(
      'import_unavailable'
    );
  });

  it('classifies visible collisions and occupied seats, and admits a clear population', async () => {
    const compare = async (facts: Population, ...rows: number[]) => {
      const s = scope();
      const portal: PortalCheck = {
        predecessor: null,
        population: facts,
        compare(replay, groups) {
          const { sources, capacity } = completePopulation(fixture, s.mac, facts);
          const years = groups.map(group => group.target.year);
          return {
            expected: {
              observation: 'o',
              sourcePopulation: sources.map(({ key, reservations }) => ({
                key,
                reservationCount: reservations.length,
              })),
            },
            observed: {
              observation: 'o',
              replay,
              sources,
              capacity: capacity.filter(item => years.includes(item.companyYear)),
            },
          };
        },
      };
      const groups = await prepareGroups(s, fixtureSheet(fixture, ...rows), at);
      return comparePopulation({ ...s, portal }, groups, 'key', 'file', null);
    };
    await expect(compare(population(), DIRECT, COMPANY)).resolves.toBeUndefined();
    // A rejected list keeps its unreleased claims, so its aliases still collide.
    await expect(compare(population({ reservations: [claim(DIRECT)] }), DIRECT)).rejects.toThrow(
      'conflict'
    );
    const seated = [COMPANY, COMPANY + 1].map((row, i) =>
      claim(row, companyScope, { slot: i + 1 })
    );
    await expect(compare(population({ reservations: seated }), COMPANY + 2)).rejects.toThrow(
      'conflict'
    );
    await expect(
      compare(population({ reservations: seated.slice(0, 1) }), COMPANY + 2)
    ).resolves.toBeUndefined();
  });
});

describe('intent and freshness tokens', () => {
  const groups = [{ digest: 'digest', previous: null, assignmentId: 'assignment-0', capacity: 2 }];

  it('binds key, file, predecessor, session, actor and ordered groups without disclosing them', () => {
    const s = scope();
    const token = issueIntent(s, 'session-a', request, groups);
    expect(token).toMatch(/^[0-9a-f]{64}\.[0-9a-f]{64}$/u);
    expect(readIntent(s, 'session-a', request, token).binds(groups)).toBe(true);
    for (const [other, session, changed] of [
      [s, 'session-b', request],
      [{ ...s, actor: peer }, 'session-a', request],
      [{ ...s, entity: 'other' }, 'session-a', request],
      [s, 'session-a', { ...request, key: 'next' }],
      [s, 'session-a', { ...request, file: 'next' }],
      [s, 'session-a', { ...request, predecessor: 'list' }],
    ] as const)
      expect(code(() => readIntent(other, session, changed, token))).toBe('conflict');
    const { binds } = readIntent(s, 'session-a', request, token);
    expect(binds([{ ...groups[0], digest: 'next' }])).toBe(false);
    expect(binds([{ ...groups[0], assignmentId: 'replacement' }])).toBe(false);
    expect(binds([{ ...groups[0], previous: 'list' }])).toBe(false);
    expect(binds([...groups, ...groups])).toBe(false);
  });

  it('allows a new effect only before expiry and for the evidence shown', () => {
    const s = scope();
    const { proof, expiresAt } = issueFreshness(s, 'intent', groups, at);
    expect(expiresAt).toBe(at.getTime() + PROOF_LIFETIME_MS);
    const verify = (shown = groups, instant = at, intent = 'intent', value = proof) =>
      code(() => requireFreshness(s, intent, shown, value, instant));
    expect(verify(groups, new Date(expiresAt - 1))).toBe('admitted');
    expect(verify(groups, new Date(expiresAt))).toBe('stale');
    expect(verify([{ ...groups[0], capacity: 1 }])).toBe('stale');
    expect(verify(groups, at, 'other')).toBe('stale');
    const extended = `${expiresAt + 60_000}.${proof.split('.')[1]}`;
    expect(verify(groups, at, 'intent', extended)).toBe('stale');
  });

  it('maps a predecessor to its one matching group under the same assignment', async () => {
    const prepared = await prepareGroups(scope(), fixtureSheet(fixture, DIRECT, BROKER), at);
    const prior = { id: 'rejected', assignmentId: 'assignment-1', ...brokerScope.target };
    const portal = (predecessor: Population['predecessor'], selected: string | null = 'rejected') =>
      ({
        predecessor: selected,
        population: population({ predecessor }),
        compare: vi.fn(),
      }) satisfies PortalCheck;
    expect(shownGroups(entity, portal(prior), prepared).map(group => group.previous)).toEqual([
      null,
      'rejected',
    ]);
    expect(code(() => shownGroups(entity, portal(null), prepared))).toBe('forbidden');
    const replaced = { ...prior, assignmentId: 'replaced' };
    expect(code(() => shownGroups(entity, portal(replaced), prepared))).toBe('conflict');
    const company = { ...prior, ...companyScope.target };
    expect(code(() => shownGroups(entity, portal(company), prepared))).toBe('conflict');
    expect(shownGroups(entity, portal(null, null), prepared).every(g => g.previous === null)).toBe(
      true
    );
  });
});

describe('staff portal operations', () => {
  const bytes = fixtureSheet(fixture, DIRECT);
  const shown = [{ digest: 'd', previous: null, assignmentId: 'assignment-0', capacity: null }];
  const list = {
    listId: 'list-1',
    digest: 'secret-digest',
    recorded: 'submitted',
    current: 'pending',
  };
  const group = { position: 1, rowCount: 1, label: { kind: 'direct' } };
  const evaluated = (patch = {}) => ({ status: 'eligible', at, shown, groups: [group], ...patch });
  const portal = (session?: string, authority = authorityOf()) =>
    openStaffImportPortal(context(session, authority))!;

  async function issued() {
    mocks.evaluateUpload.mockResolvedValueOnce(evaluated());
    const result = await portal().preview({ mode: 'new', entity, bytes, predecessor: null });
    if (!result.ok || result.value.status !== 'eligible') throw new Error('expected eligible');
    const { key, intent, proof } = result.value;
    return { retained: { entity, bytes, predecessor: null, key, intent }, proof };
  }

  it('issues a key only for a complete eligible preview and returns no server-side fact', async () => {
    const { retained, proof } = await issued();
    expect(retained.key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(JSON.stringify([retained.intent, proof])).not.toMatch(/assignment|session|secret/u);
    mocks.evaluateUpload.mockRejectedValueOnce(new Refusal('import_unavailable'));
    expect(await portal().preview({ mode: 'new', entity, bytes, predecessor: null })).toEqual({
      ok: false,
      code: 'import_unavailable',
    });
    const format = { status: 'format', preview: { ok: false, lines: [] } };
    mocks.evaluateUpload.mockResolvedValueOnce(format);
    expect(await portal().preview({ mode: 'new', entity, bytes, predecessor: null })).toEqual({
      ok: true,
      value: format,
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('recovers an exact receipt for all three callers without evidence, proof or a write', async () => {
    const { retained } = await issued();
    mocks.evaluateUpload.mockClear();
    mocks.readRecorded.mockResolvedValue([{ ...list, current: 'approved' }]);
    const expired = `1.${'a'.repeat(64)}`;
    const answers = [
      await portal().outcome(retained),
      await portal().preview({ mode: 'renew', ...retained }),
      await portal().submit({ ...retained, proof: expired, verified: true }),
    ];
    for (const answer of answers)
      expect(answer).toEqual({
        ok: true,
        value: {
          status: 'recorded',
          lists: [{ listId: 'list-1', recorded: 'submitted', current: 'approved' }],
        },
      });
    expect(mocks.evaluateUpload).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('refuses a changed request, another session and another actor before any receipt read', async () => {
    const { retained } = await issued();
    const changed = { ...retained, bytes: fixtureSheet(fixture, DIRECT + 1) };
    expect(await portal().outcome(changed)).toEqual({ ok: false, code: 'conflict' });
    expect(await portal().outcome({ ...retained, predecessor: 'list-9' })).toMatchObject({
      code: 'conflict',
    });
    expect(await portal('session-b').outcome(retained)).toMatchObject({ code: 'conflict' });
    expect(await portal('session-a', authorityOf(peer)).outcome(retained)).toMatchObject({
      code: 'conflict',
    });
    expect(mocks.readRecorded).not.toHaveBeenCalled();
  });

  it('never reads an absent, incomplete or failed lookup as a rollback', async () => {
    const { retained } = await issued();
    expect(await portal().outcome(retained)).toEqual({ ok: true, value: { status: 'unknown' } });
    for (const failure of [new Error('connection lost'), new Refusal('conflict')]) {
      mocks.readRecorded.mockRejectedValueOnce(failure);
      expect(await portal().outcome(retained)).toEqual({ ok: false, code: 'unknown' });
    }
    mocks.readRecorded.mockRejectedValueOnce(new Refusal('forbidden'));
    expect(await portal().outcome(retained)).toEqual({ ok: false, code: 'forbidden' });
  });

  it('requires a fresh proof for a new effect and renews it under the original key', async () => {
    const { retained } = await issued();
    const expired = `1.${'a'.repeat(64)}`;
    mocks.evaluateUpload.mockResolvedValue(evaluated());
    expect(await portal().submit({ ...retained, proof: expired, verified: true })).toEqual({
      ok: false,
      code: 'stale',
    });
    expect(mocks.execute).not.toHaveBeenCalled();

    const renewed = await portal().preview({ mode: 'renew', ...retained });
    if (!renewed.ok || renewed.value.status !== 'eligible') throw new Error('expected eligible');
    expect(renewed.value).toMatchObject({ key: retained.key, intent: retained.intent });
    mocks.execute.mockResolvedValue({ ok: true, lists: [list] });
    mocks.readRecorded.mockResolvedValueOnce(null).mockResolvedValueOnce([list]);
    expect(
      await portal().submit({ ...retained, proof: renewed.value.proof, verified: true })
    ).toMatchObject({ ok: true, value: { status: 'recorded' } });
    expect(mocks.execute).toHaveBeenCalledOnce();
    expect(mocks.execute.mock.calls[0][2]).toMatchObject({
      operation: 'submit',
      key: retained.key,
      predecessors: [null],
    });
  });

  it('prefers a receipt that lands while renewal finds the sheet expired', async () => {
    const { retained } = await issued();
    mocks.evaluateUpload.mockResolvedValue({ status: 'format', preview: { ok: false, lines: [] } });
    mocks.readRecorded.mockResolvedValueOnce(null).mockResolvedValueOnce([list]);
    expect(await portal().preview({ mode: 'renew', ...retained })).toMatchObject({
      value: { status: 'recorded' },
    });
  });

  it('refuses renewal when current evidence no longer matches the immutable intent', async () => {
    const { retained } = await issued();
    mocks.evaluateUpload.mockResolvedValue(
      evaluated({ shown: [{ ...shown[0], assignmentId: 'replacement' }] })
    );
    expect(await portal().preview({ mode: 'renew', ...retained })).toEqual({
      ok: false,
      code: 'conflict',
    });
  });

  it('reports an ambiguous attempt as unknown, and a receipt found afterwards as recorded', async () => {
    const { retained, proof } = await issued();
    mocks.evaluateUpload.mockResolvedValue(evaluated());
    mocks.execute.mockResolvedValue({ ok: false, code: 'import_unavailable' });
    const attempt = { ...retained, proof, verified: true };
    expect(await portal().submit(attempt)).toEqual({ ok: false, code: 'unknown' });
    mocks.readRecorded.mockResolvedValueOnce(null).mockResolvedValueOnce([list]);
    expect(await portal().submit(attempt)).toMatchObject({ value: { status: 'recorded' } });
    mocks.readRecorded.mockReset();
    mocks.readRecorded.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('lost'));
    mocks.execute.mockResolvedValue({ ok: false, code: 'conflict' });
    expect(await portal().submit(attempt)).toEqual({ ok: false, code: 'unknown' });
  });

  it('separates an earlier upload under another key from the attempted key', async () => {
    const { retained, proof } = await issued();
    mocks.evaluateUpload.mockResolvedValue(evaluated());
    mocks.execute.mockResolvedValue({ ok: true, lists: [list] });
    expect(await portal().submit({ ...retained, proof, verified: true })).toEqual({
      ok: true,
      value: {
        status: 'existing_upload',
        lists: [{ listId: 'list-1', recorded: 'submitted', current: 'pending' }],
      },
    });
  });

  it('requires explicit self-verification and rejects injected fields', async () => {
    const { retained, proof } = await issued();
    for (const input of [
      { ...retained, proof },
      { ...retained, proof, verified: false },
      { ...retained, proof, verified: true, actor: peer },
      { ...retained, proof, verified: true, tenant },
      { ...retained, proof, verified: true, assignmentId: 'a' },
    ])
      expect(await portal().submit(input)).toEqual({ ok: false, code: 'invalid' });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['another role', () => portal('session-a', authorityOf(staff, 'tenant_admin'))],
    ['no live session identifier', () => portal(' ')],
  ])('refuses %s before any database read', async (_name, build) => {
    const input = { mode: 'new', entity, bytes, predecessor: null };
    expect(await build().preview(input)).toEqual({ ok: false, code: 'forbidden' });
    expect(await build().list({ page: 1 })).toEqual({ ok: false, code: 'forbidden' });
    expect(mocks.evaluateUpload).not.toHaveBeenCalled();
    expect(mocks.readStaffImports).not.toHaveBeenCalled();
  });

  it('refuses a dead session, an inactive tenant and an entity outside the fixture', async () => {
    const input = { mode: 'new', entity, bytes, predecessor: null };
    for (const fact of [
      null,
      { tenantId: tenant, tenantActive: false, sessionActive: true },
      { tenantId: tenant, tenantActive: true, sessionActive: false },
      { tenantId: 'tenant_mk', tenantActive: true, sessionActive: true },
    ]) {
      live.mockResolvedValue(fact);
      expect(await portal().preview(input)).toEqual({ ok: false, code: 'forbidden' });
    }
    expect(await portal().preview({ ...input, entity: 'other' })).toEqual({
      ok: false,
      code: 'forbidden',
    });
    expect(mocks.evaluateUpload).not.toHaveBeenCalled();
  });
});
