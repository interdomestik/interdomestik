import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { digest, records, ref } from './wp09-import-records.fixture';
import { insert, seedSponsorScope, START, type Row } from './sponsor-seed.test-support';
import { seedSubjects } from './wp07-membership-periods.rows';

export const revisionTable = 'membership_prior_paid_list_revisions';
export type Connection = postgres.Sql | postgres.TransactionSql;

export async function seedRevisionLists(db: postgres.Sql) {
  const { first, second, other } = await seedSubjects(db);
  const entity = randomUUID();
  const otherEntity = randomUUID();
  await insert(db, 'legal_entities', {
    id: entity,
    tenant_id: first.tenant,
    legal_name: 'Prior-paid fixture',
    country_code: 'MK',
    updated_at: START,
  });
  await insert(db, 'legal_entities', {
    id: otherEntity,
    tenant_id: other.tenant,
    legal_name: 'Foreign prior-paid fixture',
    country_code: 'XK',
    updated_at: START,
  });
  async function list(tenant: string, legalEntity: string, actor: string) {
    const id = randomUUID();
    const fingerprint = digest(id);
    await db.begin(async tx => {
      await insert(tx, 'membership_import_lists', {
        id,
        tenant_id: tenant,
        legal_entity_id: legalEntity,
        origin: 'prior_paid_individual',
        source_key: 'b1-fixture',
        upload_key: id,
        upload_position: 1,
        upload_list_count: 1,
        upload_fingerprint: fingerprint,
        template_version: 'b1-fixture',
        canonicalization_version: 'b1-fixture',
        digest: fingerprint,
        row_count: 1,
        submitted_by: actor,
        submitted_at: START,
        verified_by: actor,
        verified_at: START,
      });
      await insert(tx, 'membership_import_rows', {
        id: randomUUID(),
        tenant_id: tenant,
        legal_entity_id: legalEntity,
        list_id: id,
        origin: 'prior_paid_individual',
        source_row: 1,
        email_alias_key: digest('row-' + id),
        evidence_class: 'invoice',
        evidence_ref: ref('invoice'),
        source_paid_through: '2041-01-01',
      });
    });
    return {
      tenant_id: tenant,
      legal_entity_id: legalEntity,
      list_id: id,
      origin: 'prior_paid_individual',
      digest: fingerprint,
      actor_user_id: actor,
    };
  }
  const home = await list(String(first.tenant), entity, String(first.member));
  const foreign = await list(String(other.tenant), otherEntity, String(other.member));
  return { home, foreign, secondActor: String(second.member), list };
}

export function approval(source: Row): Row {
  return {
    ...source,
    revision: 1,
    event_kind: 'approved',
    predecessor_revision: null,
    occurred_at: START,
    reason_code: null,
  };
}

export function revocation(source: Row): Row {
  return {
    ...source,
    revision: 2,
    event_kind: 'revoked',
    predecessor_revision: 1,
    occurred_at: '2040-01-02T00:00:00.000Z',
    reason_code: 'approval_withdrawn',
  };
}

export function insertRevision(db: Connection, value: Row) {
  return insert(db, revisionTable, value);
}

export async function seedCompanyRevisionList(db: postgres.Sql) {
  const scope = await seedSponsorScope(db);
  const rows = records(scope);
  const list = {
    ...rows.membership_import_lists,
    origin: 'prior_paid_company',
    employer_approver_ref: null,
    employer_approved_at: null,
    employer_approval_ref: null,
    employer_approved_digest: null,
  };
  await db.begin(async tx => {
    await insert(tx, 'sponsor_contract_years', rows.sponsor_contract_years);
    await insert(tx, 'membership_import_lists', list);
    await insert(tx, 'membership_import_rows', {
      ...rows.membership_import_rows,
      origin: list.origin,
      evidence_class: 'invoice',
      evidence_ref: ref('invoice'),
      source_paid_through: '2041-01-01',
    });
    await insert(tx, 'sponsor_contract_year_seats', rows.sponsor_contract_year_seats);
  });
  return {
    tenant_id: scope.tenant,
    legal_entity_id: scope.entity,
    list_id: list.id,
    origin: list.origin,
    digest: list.digest,
    actor_user_id: scope.user,
  };
}
