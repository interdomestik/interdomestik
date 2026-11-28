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
import { runSequentially } from './in-order';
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
  await runSequentially(fixtures, async ({ name, id, tenant, locks, writable }) => {
    const table = `public.${quoteIdentifier(name)}`;
    await runSequentially(locks, async strength => {
      const probe = (scope: string | null) =>
        asTenant(runtime, scope, tx =>
          rows(tx, `select id from ${table} where id = $1 ${strength}`, [id])
        );
      assert.deepEqual(await probe(tenant), [{ id }], `${name} ${strength}`);
      assert.deepEqual(await probe(null), [], `${name} absent context`);
      assert.deepEqual(await probe(foreignTenant), [], `${name} foreign context`);
    });
    const denial = writable ? '42501' : '23514';
    await runSequentially(['where id = $1', 'where false'], async predicate => {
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
    });
  });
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
  await runSequentially([null, foreignTenant], async tenant => {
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
  });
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
