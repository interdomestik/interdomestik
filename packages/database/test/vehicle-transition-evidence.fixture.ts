import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import {
  documentInput,
  foreignTenant,
  homeActor,
  homeTenant,
  insertClaim,
  insertDocument,
  seedActors,
} from './claim-correspondence.fixture';
import { asTenant } from './runtime-grants-restricted.proof';
import { runSequentially } from './in-order';

const defaultActor = { id: homeActor, role: 'staff' };
export type Query = postgres.Sql | postgres.TransactionSql;
export const otherStaff = 'vehicle-other-staff';
export const lead = 'vehicle-lead';
export const tenantLead = 'vehicle-tenant-lead';
export const branchManager = 'vehicle-branch-manager';

export async function seedVehicleEvidence(owner: postgres.Sql) {
  await seedActors(owner);
  await runSequentially(
    [
      [otherStaff, 'staff'],
      [lead, 'admin'],
      [tenantLead, 'tenant_admin'],
      [branchManager, 'branch_manager'],
    ],
    async ([id, role]) => {
      const email = `${id}@example.invalid`;
      await owner`insert into "user" (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
      values (${id}, ${homeTenant}, 'Synthetic office role', ${email}, true, ${role}, now(), now())`;
    }
  );
  const claim = await insertClaim(owner);
  const otherClaim = await insertClaim(owner);
  const foreignClaim = await insertClaim(owner, { tenant: foreignTenant });
  const nonVehicleClaim = await insertClaim(owner, { category: 'travel' });
  // Intake and the transition evaluator trim and lowercase the category; the writer must too.
  const paddedVehicleClaim = await insertClaim(owner, { category: ' Vehicle ' });
  const document = await insertDocument(owner, documentInput(claim));
  const paddedDocument = await insertDocument(owner, documentInput(paddedVehicleClaim));
  const otherDocument = await insertDocument(owner, documentInput(otherClaim));
  const foreignDocument = await insertDocument(owner, documentInput(foreignClaim));
  const emptyDocument = await insertDocument(owner, { ...documentInput(claim), file_size: 0 });
  const incompleteDocument = await insertDocument(owner, documentInput(claim));
  const noncanonicalInput = documentInput(claim);
  noncanonicalInput.file_path = `legacy/${noncanonicalInput.id}.pdf`;
  const noncanonicalDocument = await insertDocument(owner, noncanonicalInput);
  const [provenance] = await owner`select public.claim_document_provenance_ok(
    tenant_id, claim_id, id) as valid from claim_documents where id = ${noncanonicalDocument.id}`;
  assert.equal(
    provenance.valid,
    false,
    'the active same-case fixture must have noncanonical provenance'
  );
  await owner`update claim_documents set created_at = null where id = ${incompleteDocument.id}`;
  return {
    claim,
    nonVehicleClaim,
    paddedVehicleClaim,
    paddedDocument,
    document,
    otherDocument,
    foreignDocument,
    emptyDocument,
    incompleteDocument,
    noncanonicalDocument,
  };
}

export type EvidenceFixture = Awaited<ReturnType<typeof seedVehicleEvidence>>;
export function evidenceInput(fixture: EvidenceFixture, overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    tenant_id: homeTenant,
    claim_id: fixture.claim.id,
    evidence_type: 'vehicle_valuation_delta',
    evidence_status: 'reviewed',
    recorded_by_id: homeActor,
    source_document_id: fixture.document.id,
    ...overrides,
  };
}

export const insertEvidence = (sql: Query, values: ReturnType<typeof evidenceInput>) =>
  sql`insert into claim_transition_evidence ${sql(values)} returning id`;

export function asActor<T>(
  login: postgres.Sql,
  work: (tx: postgres.TransactionSql) => Promise<T>,
  actor = defaultActor,
  tenant: string | null = homeTenant,
  access: string | null = tenant
) {
  return asTenant(login, tenant, work, access, actor);
}

export async function rolledBack(
  login: postgres.Sql,
  work: (tx: postgres.TransactionSql) => Promise<void>,
  actor = defaultActor
) {
  const rollback = new Error('vehicle-proof-rollback');
  await assert.rejects(
    asActor(
      login,
      async tx => {
        await work(tx);
        throw rollback;
      },
      actor
    ),
    (error: unknown) => {
      if (error === rollback) return true;
      throw error;
    }
  );
}
