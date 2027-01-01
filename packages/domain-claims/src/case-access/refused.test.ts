import { describe, expect, it } from 'vitest';

import { findCrossTenantAttempts, type RefusedAccess, type TenantAccess } from './refused';

const attempt = (subjectId: string, change: Partial<RefusedAccess> = {}): RefusedAccess => ({
  refusalId: `refusal-${subjectId}`,
  day: '2026-12-24',
  actorId: 'person',
  actorRole: 'staff',
  subject: 'claim',
  subjectId,
  declaredForeign: false,
  ...change,
});
const tenant = (
  tenantId: string,
  refused: RefusedAccess[],
  claims: string[],
  documents: string[] = []
): TenantAccess => ({
  tenantId,
  refused,
  visible: { claim: new Set(claims), document: new Set(documents) },
});
const crossings = (tenants: TenantAccess[]) =>
  findCrossTenantAttempts(tenants).flatMap(row => row.attempts.map(item => item.subjectId));

describe('attempts across tenants', () => {
  it('finds a case and a document that only another tenant can see', () => {
    const refused = [attempt('case-b'), attempt('doc-b', { subject: 'document' })];
    const tenants = [tenant('a', refused, []), tenant('b', [], ['case-b'], ['doc-b'])];
    expect(crossings(tenants)).toEqual(['case-b', 'doc-b']);
  });

  it('leaves out the own case, a granted case, an unknown id and another kind of id', () => {
    const refused = ['own', 'granted', 'nowhere', 'doc-b'].map(id => attempt(id));
    const tenants = [
      tenant('a', refused, ['own', 'granted']),
      tenant('b', [], ['granted'], ['doc-b']),
    ];
    expect(crossings(tenants)).toEqual([]);
  });

  it('believes a refusal that names the crossing itself', () => {
    expect(crossings([tenant('a', [attempt('case-b', { declaredForeign: true })], [])])).toEqual([
      'case-b',
    ]);
  });

  it('excludes malformed targets even with a crossing reason or an id matching the sentinel', () => {
    const refused = [attempt('unknown', { declaredForeign: true }), attempt('unknown')];
    expect(crossings([tenant('a', refused, []), tenant('b', [], ['unknown'])])).toEqual([]);
  });
});
