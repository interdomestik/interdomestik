import { createHash } from 'node:crypto';
import type { SheetRow, Source, Target } from './protocol.server';

export const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const START = '2020-01-01T00:00:00Z';
const END = '2041-01-01T00:00:00Z';

/** Synthetic Finance facts of one row. They verify a payment and grant no import authority. */
export function fixtureSource(
  tenantId: string,
  legalEntityId: string,
  row: SheetRow,
  target: Target
): Source {
  const actorUserId = 'finance-verifier';
  const scope = {
    targetKind: target.year ? ('company_year' as const) : ('individual_source' as const),
    targetId: target.year ?? row.source,
  };
  const id = hash(row.email);
  const subject = {
    tenantId,
    legalEntityId,
    listId: 'finance-list',
    origin: target.origin,
    listDigest: hash('finance-list'),
    importRowId: id,
    memberUserId: id,
    memberVerifiedAt: START,
    evidenceClass: 'receipt' as const,
    evidenceRef: 'proof:' + id,
    sourcePaidThrough: row.paid_through_date,
  };
  const evidence = {
    ...subject,
    ...scope,
    state: 'available' as const,
    handle: 'proof-v1',
    objectVersion: 'v1',
    contentDigest: hash(row.payment_reference),
    recorderUserId: 'recorder',
    recorderAuthorityVersion: 'v1',
    recordedAt: START,
  };
  return {
    target,
    active: true,
    agreement: row.company_agreement_reference,
    normalizedEmail: row.email,
    paymentReference: row.payment_reference,
    principal: {
      authenticated: true,
      tenantId,
      homeTenantId: tenantId,
      actorUserId,
      databaseActorUserId: actorUserId,
      databaseTenantId: tenantId,
      sessionExpiresAt: END,
    },
    designation: {
      tenantId,
      legalEntityId,
      ...scope,
      actorUserId,
      issuerUserId: 'issuer',
      designationId: 'designation',
      revision: 1,
      validFrom: START,
      validUntil: END,
      revoked: false,
    },
    subject,
    evidence,
    sourceVersionHandle: evidence.handle,
  };
}
