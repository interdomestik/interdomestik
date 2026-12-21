import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { createHash } from 'node:crypto';
import type { SheetRow, Source, SyntheticEvidence, Target } from './protocol.server';
import { memberImportTemplate } from './template';

export const vectorKey = Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('hex');
export const direct =
  'Una,Example,UNA@example.test,+389 70123456,sq,direct,,2020-01-01,2040-12-31,proof-a';
export const company =
  'Two,Company,two@example.test,,mk,company,fixture-agreement,2020-01-01,2040-12-31,proof-b';
export const broker = 'Three,Broker,broker@example.test,,sq,broker,,2020-01-01,2040-12-31,proof-c';
export const sheet = (...rows: string[]) =>
  new TextEncoder().encode(memberImportTemplate.csv + rows.join('\n') + '\n');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const start = '2020-01-01T00:00:00Z';
const end = '2041-01-01T00:00:00Z';
const DEFAULT_COMPANY_SCOPE = Object.freeze({ sponsor: 'sponsor', term: 'term', year: 'year' });

function proof(tenantId: string, legalEntityId: string, row: SheetRow, target: Target): Source {
  const actorUserId = 'finance-verifier';
  const principal = {
    authenticated: true,
    tenantId,
    homeTenantId: tenantId,
    actorUserId,
    databaseActorUserId: actorUserId,
    databaseTenantId: tenantId,
    sessionExpiresAt: end,
  };
  const scope = {
    targetKind: target.year ? ('company_year' as const) : ('individual_source' as const),
    targetId: target.year ?? row.source,
  };
  const designation = {
    tenantId,
    legalEntityId,
    ...scope,
    actorUserId,
    issuerUserId: 'issuer',
    designationId: 'designation',
    revision: 1,
    validFrom: start,
    validUntil: end,
    revoked: false,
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
    memberVerifiedAt: start,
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
    recordedAt: start,
  };
  return {
    target,
    active: true,
    agreement: row.company_agreement_reference,
    normalizedEmail: row.email,
    paymentReference: row.payment_reference,
    principal,
    designation,
    subject,
    evidence,
    sourceVersionHandle: evidence.handle,
  };
}

export function synthetic(
  companyScope: { sponsor: string; term: string; year: string } = DEFAULT_COMPANY_SCOPE
) {
  const reviews = new Map<string, Uint8Array>();
  const provider: SyntheticEvidence = {
    kind: 'synthetic',
    async live(authority) {
      return {
        tenantId: readTenantAuthority(authority).tenantId,
        tenantActive: true,
        sessionActive: true,
      };
    },
    async review(_tenant, _entity, list) {
      return reviews.get(list) ?? null;
    },
    async source(tenant, entity, row) {
      const target: Target =
        row.source === 'company'
          ? { origin: 'prior_paid_company', source: null, ...companyScope, revision: 1 }
          : {
              origin: 'prior_paid_individual',
              source: row.source,
              sponsor: null,
              term: null,
              year: null,
              revision: null,
            };
      return proof(tenant, entity, row, target);
    },
    async comparison(_tenant, _entity, replay) {
      const observation = 'observed';
      return {
        expected: { observation, sourcePopulation: [{ key: 'population', reservationCount: 0 }] },
        observed: {
          observation,
          replay,
          sources: [{ key: 'population', reservations: [] }],
          capacity:
            companyScope.year && includeCompany
              ? [{ companyYear: companyScope.year, approved: 10, usedSeatKeys: [] }]
              : [],
        },
      };
    },
  };
  let includeCompany = false;
  return {
    provider,
    reviews,
    companyPopulation(value: boolean) {
      includeCompany = value;
    },
  };
}
