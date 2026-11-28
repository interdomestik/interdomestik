import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import {
  documentInput,
  foreignActor,
  foreignTenant,
  homeActor,
  homeTenant,
  insertClaim,
  insertDocument,
  seedActors,
} from './claim-correspondence.fixture';
import { quoteIdentifier } from './rls-test-connection';
import { seedSponsorScope, uid } from './sponsor-seed.test-support';

type Work<T> = (tx: postgres.TransactionSql) => Promise<T>;
export function asTenant<T>(
  login: postgres.Sql,
  tenant: string | null,
  work: Work<T>,
  access = tenant,
  actor?: { id: string; role: string }
) {
  return login.begin(async tx => {
    if (tenant)
      await tx`select set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${access ?? tenant}, true)`;
    if (actor)
      await tx`select set_config('app.current_actor_id', ${actor.id}, true),
      set_config('app.current_actor_role', ${actor.role}, true),
      set_config('app.user_role', ${actor.role}, true)`;
    return work(tx);
  });
}

async function rows<T extends postgres.Row>(
  tx: Pick<postgres.Sql, 'unsafe'>,
  statement: string,
  params: (string | null)[] = []
) {
  return [...(await tx.unsafe<T[]>(statement, params))];
}

export async function seedRuntimeGrantGuards(admin: postgres.Sql) {
  await seedActors(admin);
  const claim = await insertClaim(admin);
  const attachment = documentInput(claim);
  await insertDocument(admin, attachment);
  const evidence = uid();
  await admin`insert into claim_transition_evidence (id, tenant_id, claim_id, evidence_type, evidence_status)
      values (${evidence}, ${homeTenant}, ${claim.id}, 'human_review', 'reviewed')`;

  const scope = await seedSponsorScope(admin);
  const [legal] = await admin<
    { id: string }[]
  >`select id from legal_entities where tenant_id = ${scope.tenant}`;
  const [book] = await admin<
    { id: string }[]
  >`select id from exchange_rate_books where tenant_id = ${scope.tenant}`;
  assert.ok(legal && book);
  const event = randomUUID();
  await admin`insert into domain_events
      (id, tenant_id, actor_id, actor_role, entity_type, entity_id, event_name,
        event_version, aggregate_version, correlation_id, payload)
    values (${event}, ${homeTenant}, ${homeActor}, 'staff', 'claim', ${claim.id},
      'fixture.runtime_grants', 1, 1, ${event}, '{}'::jsonb)`;
  return [
    { name: 'claim_documents', id: attachment.id, tenant: homeTenant, locks: ['for share'] },
    { name: 'claim_transition_evidence', id: evidence, tenant: homeTenant, locks: ['for update'] },
    { name: 'domain_events', id: event, tenant: homeTenant, locks: ['for update skip locked'] },
    {
      name: 'exchange_rate_books',
      id: book.id,
      tenant: scope.tenant,
      locks: ['for update', 'for share'],
    },
    { name: 'legal_entities', id: legal.id, tenant: scope.tenant, locks: ['for share'] },
    {
      name: 'membership_plans',
      id: scope.plan,
      tenant: scope.tenant,
      locks: ['for update', 'for share'],
    },
    { name: 'sponsors', id: scope.sponsors, tenant: scope.tenant, locks: ['for update'] },
    {
      name: 'claim',
      id: claim.id,
      tenant: homeTenant,
      locks: ['for no key update'],
      writable: true,
    },
    { name: 'user', id: homeActor, tenant: homeTenant, locks: ['for key share'], writable: true },
  ];
}

export async function proveRuntimeLockGuards(
  runtime: postgres.Sql,
  expectedRole: string,
  fixtures: Awaited<ReturnType<typeof seedRuntimeGrantGuards>>
) {
  assert.deepEqual(
    [...(await runtime`select session_user as session, current_user as role`)],
    [{ session: expectedRole, role: expectedRole }]
  );
  for (const { name, id, tenant, locks, writable } of fixtures) {
    const table = `public.${quoteIdentifier(name)}`;
    for (const strength of locks) {
      const probe = (scope: string | null) =>
        asTenant(runtime, scope, tx =>
          rows(tx, `select id from ${table} where id = $1 ${strength}`, [id])
        );
      assert.deepEqual(await probe(tenant), [{ id }], `${name} ${strength}`);
      assert.deepEqual(await probe(null), [], `${name} absent context`);
      assert.deepEqual(await probe(foreignTenant), [], `${name} foreign context`);
    }
    const denial = writable ? '42501' : '23514';
    for (const predicate of ['where id = $1', 'where false']) {
      await assert.rejects(
        asTenant(runtime, tenant, tx =>
          tx.unsafe(
            `update ${table} set id = 'x' ${predicate}`,
            predicate.includes('$1') ? [id] : []
          )
        ),
        { code: denial },
        `${name} ${predicate}`
      );
    }
  }
}

export async function provePushTenantOperations(owner: postgres.Sql, login: postgres.Sql) {
  const ids = [uid(), uid()];
  const [id, otherId] = ids;
  const insert = (
    sql: postgres.Sql | postgres.TransactionSql,
    tenant: string,
    user: string,
    id: string
  ) => sql`
    insert into push_subscriptions (id, tenant_id, user_id, endpoint, p256dh, auth, updated_at)
    values (${id}, ${tenant}, ${user}, ${`https://example.test/${id}`}, 'fixture-p256dh', 'fixture-auth', now())
    returning id
  `;
  await asTenant(login, homeTenant, async tx => {
    assert.deepEqual([...(await insert(tx, homeTenant, homeActor, id))], [{ id }]);
  });
  await asTenant(login, foreignTenant, async tx => {
    assert.deepEqual(
      [...(await insert(tx, foreignTenant, foreignActor, otherId))],
      [{ id: otherId }]
    );
  });
  for (const tenant of [null, foreignTenant]) {
    await asTenant(login, tenant, async tx => {
      assert.deepEqual([...(await tx`select id from push_subscriptions where id = ${id}`)], []);
      assert.deepEqual(
        [
          ...(await tx`update push_subscriptions set auth = 'forbidden' where id = ${id} returning id`),
        ],
        []
      );
      assert.deepEqual(
        [...(await tx`delete from push_subscriptions where id = ${id} returning id`)],
        []
      );
    });
    await assert.rejects(
      asTenant(login, tenant, tx => insert(tx, homeTenant, homeActor, uid())),
      { code: '42501' }
    );
  }
  await asTenant(login, homeTenant, async tx => {
    assert.deepEqual(
      [...(await tx`select id from push_subscriptions where id in ${tx(ids)}`)],
      [{ id }]
    );
    assert.deepEqual(
      [
        ...(await tx`update push_subscriptions set auth = 'changed'
      where id = ${id} returning id`),
      ],
      [{ id }]
    );
  });
  assert.deepEqual(
    [...(await owner`select auth from push_subscriptions where id = ${id}`)],
    [{ auth: 'changed' }]
  );
  await asTenant(login, homeTenant, async tx => {
    assert.deepEqual(
      [...(await tx`delete from push_subscriptions where id = ${id} returning id`)],
      [{ id }]
    );
  });
  assert.deepEqual(
    [...(await owner`select id, auth from push_subscriptions where id in ${owner(ids)}`)],
    [{ id: otherId, auth: 'fixture-auth' }]
  );
}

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
  for (const scope of [null, unrelated, foreignTenant]) {
    await assert.rejects(
      asTenant(login, scope, tx => insert(tx, uid())),
      { code: '42501' }
    );
    await verifyStoredGrant();
  }
  for (const [tenant, access, visible] of [
    [homeTenant, homeTenant, true],
    [homeTenant, foreignTenant, true],
    [foreignTenant, foreignTenant, true],
    [unrelated, unrelated, false],
    [null, null, false],
  ] as const) {
    const rows = await asTenant(
      login,
      tenant,
      async tx => [...(await tx`select id from case_scoped_access_grants where id = ${id}`)],
      access,
      visible && access === foreignTenant ? { id: foreignActor, role: 'staff' } : undefined
    );
    assert.deepEqual(rows, visible ? [{ id }] : []);
    await verifyStoredGrant();
  }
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
  for (const scenario of [
    { tenant: homeTenant, actor: { id: otherMember, role: 'member' } },
    { tenant: homeTenant, actor: { id: homeActor, role: 'staff' } },
    { tenant: foreignTenant, actor: subject },
  ]) {
    await assert.rejects(
      asTenant(login, scenario.tenant, tx => insert(tx, uid()), scenario.tenant, scenario.actor),
      { code: '42501' }
    );
  }
  assert.deepEqual(
    [
      ...(await admin`select id, tenant_id, subject_user_id
    from legal_acceptances where document_version = ${version}`),
    ],
    [{ id, tenant_id: homeTenant, subject_user_id: homeActor }]
  );
}
