import { describe, expect, it } from 'vitest';

import { inspectEligibilityCensus, type ActiveCoverage } from './census';
import type { PeriodBinding } from './types';

const source = { activeInventory: true, individual: true, company: true, imported: true };
const asOf = '2026-12-03';

function active(kind: string | null, periodId = kind ?? 'unknown'): ActiveCoverage {
  return { tenantId: 'tenant-a', periodId, memberId: 'member-a', legalEntityId: 'entity-a', kind };
}

function validBinding(): PeriodBinding {
  return {
    ...active('individual'),
    kind: 'individual',
    startsOn: '2026-01-01',
    endsBefore: '2027-01-01',
    sourceRootId: 'sale-a',
    sourceVersion: 'paid-v1',
    sourceAvailable: true,
    revoked: false,
    evidence: {
      tenantId: 'tenant-a',
      memberId: 'member-a',
      legalEntityId: 'entity-a',
      sourceRootId: 'sale-a',
      sourceVersion: 'paid-v1',
      kind: 'individual',
      saleId: 'sale-a',
      paymentSaleId: 'sale-a',
      amountMinor: '100',
      paymentAmountMinor: '100',
      currency: 'MKD',
      paymentCurrency: 'MKD',
      channel: 'cash',
      verified: true,
      staffReferenceVerified: true,
      recorderId: 'operator-a',
      verifierId: 'operator-b',
      adapterApplied: false,
      paymentReused: false,
      buyerBound: true,
    },
  };
}

describe('synthetic eligibility census', () => {
  it('counts an active period without a provenance binding independently for each kind', () => {
    const inventory = [active('individual'), active('company'), active('imported')];
    expect(inspectEligibilityCensus(inventory, [], asOf, source)).toEqual({
      ok: false,
      exceptions: { individual: 1, company: 1, imported: 1 },
      unclassified: 0,
      unavailable: [],
    });
  });

  it('reports zero exceptions for an active period with verified matching provenance', () => {
    expect(
      inspectEligibilityCensus([active('individual')], [validBinding()], asOf, source)
    ).toEqual({
      ok: true,
      exceptions: { individual: 0, company: 0, imported: 0 },
      unclassified: 0,
      unavailable: [],
    });
  });

  it.each([
    { tenantId: 'tenant-b' },
    { memberId: 'other-member' },
    { legalEntityId: 'other-entity' },
    { revoked: true },
  ])('counts a missing, mismatched, or revoked binding (%j)', change => {
    const result = inspectEligibilityCensus(
      [active('individual')],
      [{ ...validBinding(), ...change }],
      asOf,
      source
    );
    expect(result.ok).toBe(false);
    expect(result.exceptions.individual).toBe(1);
  });

  it('refuses ambiguous duplicates instead of selecting the first candidate', () => {
    const binding = validBinding();
    const result = inspectEligibilityCensus(
      [active('individual')],
      [binding, { ...binding, sourceVersion: 'v2' }],
      asOf,
      source
    );
    expect(result.ok).toBe(false);
    expect(result.exceptions.individual).toBe(1);
  });

  it('does not let three numerical zeros hide unknown kinds or unavailable source data', () => {
    expect(
      inspectEligibilityCensus([active(null), active('legacy')], [], asOf, {
        ...source,
        activeInventory: false,
        company: false,
      })
    ).toEqual({
      ok: false,
      exceptions: { individual: 0, company: 0, imported: 0 },
      unclassified: 2,
      unavailable: ['activeInventory', 'company'],
    });
  });

  it('flags a source that became unavailable for a visible binding', () => {
    const result = inspectEligibilityCensus(
      [active('individual')],
      [{ ...validBinding(), sourceAvailable: false }],
      asOf,
      source
    );
    expect(result.ok).toBe(false);
    expect(result.unavailable).toEqual(['individual']);
  });
});
