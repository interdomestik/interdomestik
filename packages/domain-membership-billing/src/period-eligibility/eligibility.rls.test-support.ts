import { sql } from 'drizzle-orm';
import type { TenantTransaction } from '@interdomestik/database';

import type { PeriodBinding, PeriodEvidence } from './types';
import { at, tenantA } from './eligibility.fixture';

export function binding(kind: PeriodBinding['kind'], id: string = kind): PeriodBinding {
  const scope = {
    tenantId: tenantA,
    memberId: `member-${id}`,
    legalEntityId: 'entity-a',
    sourceRootId: `root-${id}`,
    sourceVersion: '1',
  };
  const evidence: PeriodEvidence =
    kind === 'individual'
      ? {
          ...scope,
          kind,
          saleId: 'sale-a',
          paymentSaleId: 'sale-a',
          amountMinor: '12000',
          paymentAmountMinor: '12000',
          currency: 'EUR',
          paymentCurrency: 'EUR',
          channel: 'cash',
          verified: true,
          recorderId: 'recorder',
          verifierId: 'verifier',
          adapterApplied: false,
          paymentReused: false,
          buyerBound: true,
          staffReferenceVerified: true,
        }
      : kind === 'company'
        ? {
            ...scope,
            kind,
            contractYearId: 'year-a',
            paymentContractYearId: 'year-a',
            listContractYearId: 'year-a',
            seatContractYearId: 'year-a',
            paymentVerified: true,
            invoiceMatched: true,
            listApproved: true,
            listVerified: true,
            seatInCapacity: true,
            memberBound: true,
          }
        : {
            ...scope,
            kind,
            listApproved: true,
            memberVerified: true,
            evidenceVerified: true,
            evidenceRef: 'invoice:synthetic',
            importRowId: `row-${id}`,
            proofRowId: `row-${id}`,
            decisionRowId: `row-${id}`,
            decisionApproved: true,
            sourcePaidThrough: '2027-01-01',
            origin: 'prior_paid_individual',
          };
  return {
    ...scope,
    periodId: id,
    kind,
    startsOn: '2026-01-01',
    endsBefore: '2027-01-02',
    sourceAvailable: true,
    revoked: false,
    evidence,
  };
}

type Projection = {
  binding: PeriodBinding;
  revoked: boolean;
  version: string;
  tenantId: string;
  periodId: string;
  sourceRootId: string;
};
const selected = sql`p.binding, s.revoked, s.version, p.tenant_id as "tenantId",
  p.period_id as "periodId", p.root_id as "sourceRootId"`;
function project(row: Projection): PeriodBinding {
  const matches =
    row.binding.tenantId === row.tenantId &&
    row.binding.periodId === row.periodId &&
    row.binding.sourceRootId === row.sourceRootId;
  return {
    ...row.binding,
    tenantId: row.tenantId,
    periodId: row.periodId,
    sourceRootId: row.sourceRootId,
    revoked: row.binding.revoked !== false || row.revoked !== false,
    sourceAvailable:
      matches && row.binding.sourceAvailable === true && row.version === row.binding.sourceVersion,
  };
}
export async function read(tx: TenantTransaction, tenantId: string, periodId: string) {
  const [row] = await tx.execute<Projection>(sql`
    select ${selected} from a0_period p inner join a0_source s
      on s.tenant_id = p.tenant_id and s.root_id = p.root_id
    where p.tenant_id = ${tenantId} and p.period_id = ${periodId}`);
  return row ? project(row) : null;
}

export async function list(
  tx: TenantTransaction,
  tenantId: string,
  query: {
    through: string;
    limit: number;
    after?: { endsBefore: string; periodId: string };
  }
) {
  const after = query.after
    ? sql`and (p.binding->>'endsBefore', p.period_id) >
    (${query.after.endsBefore}, ${query.after.periodId})`
    : sql``;
  const rows = await tx.execute<Projection>(sql`
    select ${selected} from a0_period p inner join a0_source s
      on s.tenant_id = p.tenant_id and s.root_id = p.root_id
    where p.tenant_id = ${tenantId} and p.binding->>'endsBefore' <= ${query.through} ${after}
    order by p.binding->>'endsBefore', p.period_id limit ${query.limit}`);
  return rows.map(project);
}

export const source = { list, read, now: () => at };
export function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return { promise, resolve };
}
