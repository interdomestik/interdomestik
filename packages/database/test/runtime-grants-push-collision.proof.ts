import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { sponsorRuntimeRole } from '../src/release-sponsor-checkpoint';
import { waitUntilBlocked } from './claim-correspondence-domain.fixture';
import { runSequentially } from './in-order';

type Actor = { id: string; tenantId: string };
type PostPush = (request: Request) => Promise<Response>;

async function proveCollision(
  owner: postgres.Sql,
  admin: postgres.Sql,
  actor: Actor,
  winnerUserId: string,
  post: PostPush,
  origin: string
) {
  const id = randomUUID();
  const endpoint = `https://example.test/push-collision/${id}`;
  const retryKeys = { p256dh: 'retry-p256dh', auth: 'retry-auth' };
  const retryAgent = 'retry-agent';
  let request: Promise<Response> | undefined;

  try {
    const { winner, pendingResponse } = await owner.begin(async tx => {
      const [held] = await tx`
        insert into push_subscriptions
          (id, tenant_id, user_id, endpoint, p256dh, auth, user_agent, updated_at)
        values (${id}, ${actor.tenantId}, ${winnerUserId}, ${endpoint},
          'winner-p256dh', 'winner-auth', 'winner-agent', timestamp '2026-01-02') returning *`;
      const [{ pid: holder }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;

      // The first lookup cannot see the uncommitted winner. The unique index then blocks the insert.
      const response = post(
        new Request(new URL('/api/settings/push', origin), {
          method: 'POST',
          headers: {
            Origin: origin,
            'Sec-Fetch-Site': 'same-origin',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ endpoint, keys: retryKeys, userAgent: retryAgent }),
        })
      );
      request = response;
      void response.catch(() => {});
      await waitUntilBlocked(
        admin,
        async () => {
          const [waiting] = await admin<{ pid: number }[]>`
            select pid from pg_stat_activity
            where datname = current_database() and usename = ${sponsorRuntimeRole}
              and wait_event_type = 'Lock' and wait_event = 'transactionid'
              and ${holder}::int = any(pg_blocking_pids(pid))`;
          return waiting?.pid ?? 0;
        },
        holder
      );
      return { winner: held, pendingResponse: response };
    });

    const response = await pendingResponse;
    const rows = await owner`select * from push_subscriptions where endpoint = ${endpoint}`;
    if (winnerUserId === actor.id) {
      assert.equal(response.status, 200, 'the same owner retries the collided insert');
      assert.deepEqual(await response.json(), { success: true });
      assert.equal(rows.length, 1);
      const [{ updated_at, ...persisted }] = rows;
      const { updated_at: winnerUpdatedAt, ...original } = winner;
      assert.deepEqual(persisted, {
        ...original,
        p256dh: retryKeys.p256dh,
        auth: retryKeys.auth,
        user_agent: retryAgent,
      });
      assert.notDeepEqual(updated_at, winnerUpdatedAt);
    } else {
      assert.equal(response.status, 409, 'the other owner keeps the collided subscription');
      assert.deepEqual(await response.json(), {
        error: 'Push subscription endpoint already registered',
      });
      assert.deepEqual([...rows], [winner]);
    }
  } finally {
    // A failed lock assertion rolls back the winner before waiting for the request to settle.
    if (request) await Promise.allSettled([request]);
  }
}

export async function provePushEndpointCollisions(
  owner: postgres.Sql,
  admin: postgres.Sql,
  actor: Actor,
  post: PostPush,
  origin: string
) {
  const [other] = await owner<{ id: string }[]>`
    select id from "user" where tenant_id = ${actor.tenantId} and id <> ${actor.id}
      and role = 'member' order by id limit 1`;
  assert.ok(other, 'golden seed includes a second member in the same tenant');
  await runSequentially([actor.id, other.id], userId =>
    proveCollision(owner, admin, actor, userId, post, origin)
  );
}
