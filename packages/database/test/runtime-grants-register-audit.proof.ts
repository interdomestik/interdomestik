import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { foreignTenant, homeActor, homeTenant } from './claim-correspondence.fixture';
import { asTenant } from './runtime-grants-restricted.proof';

/**
 * Residual (accepted): the commands themselves are proven under the restricted fixture role; this
 * proof shows the journal-provisioned role holds the same grant and tenant scope.
 *
 * The journal-provisioned runtime role (not a fixture grant) writes the register audit row shape
 * for its own tenant, reads it back, cannot write one for another tenant, and the other tenant
 * cannot read it.
 */
export async function proveRegisterAuditRow(admin: postgres.Sql, login: postgres.Sql) {
  const entityId = randomUUID();
  const row = (id: string, tenant: string) => ({
    id,
    tenant_id: tenant,
    actor_id: homeActor,
    actor_role: 'staff',
    action: 'claim_correspondence.follow_up_set',
    entity_type: 'claim_correspondence',
    entity_id: entityId,
    metadata: { claimId: 'claim-audit-proof' },
  });
  const insert = (tx: postgres.TransactionSql, v: ReturnType<typeof row>) =>
    tx`insert into audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
      values (${v.id}, ${v.tenant_id}, ${v.actor_id}, ${v.actor_role}, ${v.action}, ${v.entity_type},
        ${v.entity_id}, ${tx.json(v.metadata)})
      returning id`;
  const own = randomUUID();
  await asTenant(login, homeTenant, async tx => {
    assert.deepEqual([...(await insert(tx, row(own, homeTenant)))], [{ id: own }]);
    const seen = await tx`select id, metadata->>'claimId' as claim_id from audit_log
      where entity_id = ${entityId}`;
    assert.deepEqual([...seen], [{ id: own, claim_id: 'claim-audit-proof' }]);
  });
  await assert.rejects(
    asTenant(login, homeTenant, tx => insert(tx, row(randomUUID(), foreignTenant))),
    { code: '42501' }
  );
  await asTenant(login, foreignTenant, async tx => {
    assert.equal(
      (await tx`select id from audit_log where entity_id = ${entityId}`).length,
      0,
      'another tenant never reads the row'
    );
  });
  assert.equal((await admin`select id from audit_log where entity_id = ${entityId}`).length, 1);
}
