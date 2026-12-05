import { describe, expect, it } from 'vitest';

import { validatePriorPaidFinanceProof } from './command-contract';

const subject = {
  tenantId: 'home',
  legalEntityId: 'entity',
  listId: 'list',
  origin: 'prior_paid_individual',
  listDigest: 'a'.repeat(64),
  importRowId: 'row',
  memberUserId: 'member',
  memberVerifiedAt: '2026-12-01T10:00:00.000Z',
  evidenceClass: 'invoice',
  evidenceRef: 'invoice:opaque',
  sourcePaidThrough: '2027-01-01',
} as const;
const evidence = {
  ...subject,
  handle: 'source-v1',
  targetKind: 'individual_source',
  targetId: 'source',
  state: 'available',
  objectVersion: 'object-v1',
  contentDigest: 'b'.repeat(64),
  recorderUserId: 'recorder',
  recorderAuthorityVersion: 'recorder-v1',
  recordedAt: '2026-12-01T10:00:00.000Z',
} as const;
const principal = {
  tenantId: 'home',
  homeTenantId: 'home',
  actorUserId: 'finance',
  databaseActorUserId: 'finance',
  databaseTenantId: 'home',
  sessionExpiresAt: '2027-01-01T00:00:00Z',
  authenticated: true,
} as const;
const designation = {
  tenantId: 'home',
  legalEntityId: 'entity',
  targetKind: 'individual_source',
  targetId: 'source',
  actorUserId: 'finance',
  issuerUserId: 'issuer',
  designationId: 'designation',
  revision: 1,
  validFrom: '2026-01-01T00:00:00Z',
  validUntil: '2027-01-01T00:00:00Z',
  revoked: false,
} as const;
const scope = { kind: 'individual_source', id: 'source' } as const;
const at = new Date('2026-12-05T10:00:00Z');

function check(patch: Record<string, unknown> = {}) {
  return validatePriorPaidFinanceProof({
    principal,
    designation,
    subject,
    evidence,
    scope,
    sourceVersionHandle: evidence.handle,
    at,
    ...patch,
  });
}

describe('resolved Finance proof contract', () => {
  it('accepts an exact independently recorded invoice version', () => {
    expect(check()).toEqual({ ok: true });
  });
  it.each(['receipt', 'invoice'])('accepts the approved evidence class %s', evidenceClass => {
    expect(
      check({ subject: { ...subject, evidenceClass }, evidence: { ...evidence, evidenceClass } })
    ).toEqual({ ok: true });
  });
  it('refuses a missing source without reflecting private input', () => {
    expect(check({ evidence: null })).toEqual({ ok: false, code: 'proof_unavailable' });
  });
});

it.each(Object.keys(subject))('refuses authoritative source substituted %s', key => {
  expect(check({ evidence: { ...evidence, [key]: 'substituted' } }).ok).toBe(false);
});
it.each(['inaccessible', 'replaced', 'revoked'])('refuses source state %s', state => {
  expect(check({ evidence: { ...evidence, state } })).toEqual({
    ok: false,
    code: 'proof_unavailable',
  });
});
it.each(['', 'cash', 'contract', null])('refuses evidence class %s', evidenceClass => {
  expect(
    check({ subject: { ...subject, evidenceClass }, evidence: { ...evidence, evidenceClass } }).ok
  ).toBe(false);
});
it.each([
  'handle',
  'objectVersion',
  'contentDigest',
  'recorderUserId',
  'recorderAuthorityVersion',
  'recordedAt',
])('refuses missing evidence %s', key => {
  expect(check({ evidence: { ...evidence, [key]: '' } }).ok).toBe(false);
});
it.each([
  { authenticated: false },
  { homeTenantId: 'foreign' },
  { databaseActorUserId: 'other-finance' },
  { databaseTenantId: 'foreign' },
  { tenantId: 'foreign' },
  { sessionExpiresAt: '2026-12-05T10:00:00Z' },
  { actorUserId: 'recorder', databaseActorUserId: 'recorder' },
])('refuses principal %j', patch => {
  expect(check({ principal: { ...principal, ...patch } }).ok).toBe(false);
});
it.each([
  { actorUserId: 'other-finance' },
  { tenantId: 'foreign' },
  { legalEntityId: 'foreign' },
  { targetKind: 'company_year' },
  { targetId: 'other-source' },
  { revoked: true },
  { validUntil: '2026-12-05T10:00:00Z' },
  { validFrom: '2026-12-06T00:00:00Z' },
  { issuerUserId: 'finance' },
  { revision: 0 },
])('refuses designation %j', patch => {
  expect(check({ designation: { ...designation, ...patch } }).ok).toBe(false);
});
it.each(['2026-02-30', 'infinity', '2026-12-04', '', 'not-a-day'])(
  'refuses preserved day %s',
  sourcePaidThrough => {
    expect(
      check({
        subject: { ...subject, sourcePaidThrough },
        evidence: { ...evidence, sourcePaidThrough },
      }).ok
    ).toBe(false);
  }
);
it('accepts today according to Skopje civil time', () => {
  const sourcePaidThrough = '2026-12-05';
  expect(
    check({
      subject: { ...subject, sourcePaidThrough },
      evidence: { ...evidence, sourcePaidThrough },
    })
  ).toEqual({ ok: true });
});
it('refuses raw caller metadata added to the resolved handle contract', () => {
  const result = check({ evidence: { ...evidence, rawPaymentData: 'private-sentinel' } });
  expect(result.ok).toBe(false);
  expect(JSON.stringify(result)).not.toContain('private-sentinel');
});
it('does not mutate the supplied source', () => {
  expect(check({ evidence: Object.freeze({ ...evidence }) })).toEqual({ ok: true });
  expect(evidence.state).toBe('available');
});

it('rejects a same-tenant designation for another source even when the caller repeats that source', () => {
  expect(
    check({
      scope: { kind: 'individual_source', id: 'foreign-source' },
      designation: { ...designation, targetId: 'foreign-source' },
    })
  ).toEqual({ ok: false, code: 'proof_mismatch' });
});
it('rejects a resolver response for another requested immutable handle', () => {
  expect(check({ sourceVersionHandle: 'requested-v2' })).toEqual({
    ok: false,
    code: 'proof_mismatch',
  });
});
it('rejects an actual evidence recorder with an otherwise valid Finance designation', () => {
  expect(check({ evidence: { ...evidence, recorderUserId: principal.actorUserId } })).toEqual({
    ok: false,
    code: 'forbidden',
  });
});
it.each([
  ['listDigest', 'c'.repeat(64)],
  ['memberVerifiedAt', '2026-12-02T10:00:00.000Z'],
  ['sourcePaidThrough', '2027-01-02'],
  ['evidenceClass', 'receipt'],
  ['origin', 'prior_paid_company'],
])('rejects structurally valid substituted %s with an exact mismatch', (key, value) => {
  expect(check({ evidence: { ...evidence, [key]: value } })).toEqual({
    ok: false,
    code: 'proof_mismatch',
  });
});
it('binds a company Finance proof to the authoritative exact year', () => {
  const source = {
    ...evidence,
    origin: 'prior_paid_company',
    targetKind: 'company_year',
    targetId: 'year',
  };
  const companyDesignation = { ...designation, targetKind: 'company_year', targetId: 'year' };
  const company = {
    subject: { ...subject, origin: 'prior_paid_company' },
    evidence: source,
    designation: companyDesignation,
    scope: { kind: 'company_year', id: 'year' },
  };
  expect(check(company)).toEqual({ ok: true });
  expect(
    check({
      ...company,
      scope: { kind: 'company_year', id: 'other-year' },
      designation: { ...companyDesignation, targetId: 'other-year' },
    })
  ).toEqual({ ok: false, code: 'proof_mismatch' });
});
