import assert from 'node:assert/strict';
import type postgres from 'postgres';
import {
  foreignActor,
  foreignTenant,
  homeActor,
  homeTenant,
  insertClaim,
} from './claim-correspondence.fixture';
import { runSequentially } from './in-order';
import { asTenant } from './runtime-grants-restricted.proof';
import { uid } from './sponsor-seed.test-support';

export async function proveCaseGrantScope(admin: postgres.Sql, login: postgres.Sql) {
  const unrelated = uid();
  const claim = await insertClaim(admin);
  const id = uid();
  await admin`insert into tenants (id, name, legal_name, country_code)
    values (${unrelated}, 'Unrelated fixture', 'Unrelated fixture', 'MK')`;
  const insert = (tx: postgres.TransactionSql, candidateId: string) => tx`
    insert into case_scoped_access_grants
      (id, tenant_id, access_tenant_id, case_id, actor_id, created_by_id,
        document_classes, correlation_id, expires_at)
    values (${candidateId}, ${homeTenant}, ${foreignTenant}, ${claim.id}, ${foreignActor},
      ${homeActor}, ARRAY['evidence']::text[], ${uid()}, now() + interval '1 day')
    returning id`;
  await asTenant(login, homeTenant, async tx => {
    assert.deepEqual([...(await insert(tx, id))], [{ id }]);
  });
  const verifyStoredGrant = async () => {
    assert.deepEqual(
      [
        ...(await admin`select id, tenant_id, access_tenant_id, actor_id
        from case_scoped_access_grants where case_id = ${claim.id}`),
      ],
      [{ id, tenant_id: homeTenant, access_tenant_id: foreignTenant, actor_id: foreignActor }]
    );
  };
  await verifyStoredGrant();
  await runSequentially([null, unrelated, foreignTenant], async scope => {
    await assert.rejects(
      asTenant(login, scope, tx => insert(tx, uid())),
      { code: '42501' }
    );
    await verifyStoredGrant();
  });
  const scopes = [
    [homeTenant, homeTenant, true],
    [homeTenant, foreignTenant, true],
    [foreignTenant, foreignTenant, true],
    [unrelated, unrelated, false],
    [null, null, false],
  ] as const;
  await runSequentially(scopes, async ([tenant, access, visible]) => {
    const rows = await asTenant(
      login,
      tenant,
      async tx => [...(await tx`select id from case_scoped_access_grants where id = ${id}`)],
      access,
      visible && access === foreignTenant ? { id: foreignActor, role: 'staff' } : undefined
    );
    assert.deepEqual(rows, visible ? [{ id }] : []);
    await verifyStoredGrant();
  });
}

export async function proveLegalActorScope(
  owner: postgres.Sql,
  admin: postgres.Sql,
  login: postgres.Sql
) {
  const otherMember = uid();
  await owner`insert into "user" (id, tenant_id, name, email, role, "emailVerified", "createdAt", "updatedAt")
    values (${otherMember}, ${homeTenant}, 'Other member', ${otherMember + '@example.test'}, 'member', true, now(), now())`;
  const version = uid();
  const hash = 'a'.repeat(64);
  await owner`insert into legal_document_versions (kind, version, locale, text_sha256, review_status)
    values ('terms', ${version}, 'en', ${hash}, 'approved')`;
  const id = uid();
  const insert = (tx: postgres.TransactionSql, row = id) => tx`
    insert into legal_acceptances
      (id, tenant_id, subject_user_id, document_kind, document_version, locale, text_sha256, source_surface)
    values (${row}, ${homeTenant}, ${homeActor}, 'terms', ${version}, 'en', ${hash}, 'member_activation')
    returning id
  `;
  const subject = { id: homeActor, role: 'member' };
  await asTenant(
    login,
    homeTenant,
    async tx => {
      assert.deepEqual([...(await insert(tx))], [{ id }]);
    },
    homeTenant,
    subject
  );
  const read = (tenant: string | null, actor: { id: string; role: string }) =>
    asTenant(
      login,
      tenant,
      async tx => [...(await tx`select id from legal_acceptances where id = ${id}`)],
      tenant,
      actor
    );
  assert.deepEqual(await read(homeTenant, subject), [{ id }]);
  assert.deepEqual(await read(homeTenant, { id: otherMember, role: 'tenant_admin' }), [{ id }]);
  assert.deepEqual(await read(homeTenant, { id: otherMember, role: 'member' }), []);
  assert.deepEqual(await read(homeTenant, { id: otherMember, role: 'staff' }), []);
  assert.deepEqual(await read(foreignTenant, { id: foreignActor, role: 'tenant_admin' }), []);
  assert.deepEqual(await read(null, subject), []);
  const scenarios = [
    { tenant: homeTenant, actor: { id: otherMember, role: 'member' } },
    { tenant: homeTenant, actor: { id: homeActor, role: 'staff' } },
    { tenant: foreignTenant, actor: subject },
  ];
  await runSequentially(scenarios, scenario =>
    assert.rejects(
      asTenant(login, scenario.tenant, tx => insert(tx, uid()), scenario.tenant, scenario.actor),
      { code: '42501' }
    )
  );
  assert.deepEqual(
    [
      ...(await admin`select id, tenant_id, subject_user_id
    from legal_acceptances where document_version = ${version}`),
    ],
    [{ id, tenant_id: homeTenant, subject_user_id: homeActor }]
  );
}
