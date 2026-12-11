import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  expectDenied,
  leaseOf,
  notices,
  seedMember,
  stageRow,
  tenantA,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

const INVALID = /Invalid membership renewal notice transition/;
const PERMISSION = /permission denied/;
const STRANGER = '00000000-0000-4000-8000-000000000000';
const CLEAR =
  'lease_token = null, lease_until = null, authorized_at = null, transport_deadline = null';
const LEASE = "lease_until = now() + interval '10 minutes'";
const AUTHORIZE = "authorized_at = now(), transport_deadline = now() + interval '1 minute'";
const requeue = (code: string) =>
  `state = 'queued', ${CLEAR}, last_error_code = '${code}',
  next_attempt_at = now() + interval '15 minutes'`;
const fail = (code: string) => `state = 'failed', ${CLEAR}, last_error_code = '${code}'`;
const SENT = `state = 'sent', ${CLEAR}, last_error_code = null`;
const skipped = (code: string) => `state = 'skipped', ${CLEAR}, last_error_code = '${code}'`;

it(
  'the runtime role cannot read the lease capability; a live, authorized claim is finished only with its token, once, and a recorded ambiguous outcome is final',
  rlsRun(async ({ admin, peer }) => {
    const real = Date.now();
    const members = ['q', 'qf', 'q7', 'u', 'u2', 'ue', 'ue2', 'a', 'a2', 'a3', 'ah', 'ax'];
    members.push('f', 's', 'k', 'lw');
    for (const member of members) await seedMember(admin, tenantA, member, new Date(real + DAY));
    const { withTenantAuthority } =
      await import('@interdomestik/database/tenant-authority-context');
    const { sql } = await import('@interdomestik/database');
    const a = paymentPortTestScheduledAuthority(tenantA);
    const run = (statement: ReturnType<typeof sql.raw>) =>
      withTenantAuthority(a, tx => tx.execute(statement));
    for (const member of members) {
      await run(
        sql.raw(`insert into membership_renewal_notices
        (id, tenant_id, member_user_id, subscription_id, period_end)
        values ('i', '${tenantA}', '${member}', 'sub-${member}', '2027-01-01')`)
      );
    }
    const ids: Record<string, string> = {};
    for (const row of await notices(admin)) ids[row.member_user_id] = row.id;

    // The runtime role writes a notice; `token` is the lease token the writer holds (the worker
    // that generated it keeps it in memory), presented in the write-only finish_lease column.
    const update = (member: string, set: string, token?: string | null) => {
      const lease = token ? `, finish_lease = '${token}'` : '';
      return run(
        sql.raw(`update membership_renewal_notices set ${set}${lease} where id = '${ids[member]}'`)
      );
    };
    const denied = (member: string, set: string, token?: string | null) =>
      expectDenied(update(member, set, token), INVALID);
    const snapshot = async () => JSON.stringify(await notices(admin));

    // Real states, reached by the legal transitions with the holder's own token.
    const tokens: Record<string, string> = {};
    const claim = async (member: string, attempts = 1) => {
      tokens[member] = crypto.randomUUID();
      await update(
        member,
        `state = 'claimed', attempts = ${attempts}, lease_token = '${tokens[member]}', ${LEASE}`
      );
    };
    const authorize = (member: string) => update(member, AUTHORIZE, tokens[member]);
    for (const member of ['u', 'u2', 'ue', 'ue2', 'a', 'a2', 'a3', 'ah', 'ax', 's', 'lw']) {
      await claim(member);
    }
    for (const member of ['a', 'a2', 'a3', 'ah', 'ax', 's', 'lw']) await authorize(member);
    await update('ah', "last_error_code = 'resend_ambiguous'", tokens.ah);
    await update('s', SENT, tokens.s);
    await update('k', skipped('cancelled'));
    // Time moves by rewinding stored times (the guard is off only for this setup).
    await stageRow(admin, async () => {
      const age = (member: string, set: string) =>
        admin.unsafe(`update membership_renewal_notices set ${set} where id = '${ids[member]}'`);
      await age('ue', "lease_until = now() - interval '1 second'");
      await age('ax', "lease_until = now() - interval '1 second'");
      await age('ue2', "lease_until = now() + interval '1 minute'");
      await age('qf', "next_attempt_at = now() + interval '1 hour'");
      await age('q7', 'attempts = 7');
      await age(
        'f',
        "state = 'failed', attempts = 8, terminal_at = now(), last_error_code = 'lease_expired'"
      );
    });
    const stored = await snapshot();

    // 1. The lease capability is never readable, by any form of read or RETURNING.
    for (const column of ['lease_token', 'finish_lease']) {
      await expectDenied(
        run(sql.raw(`select ${column} from membership_renewal_notices`)),
        PERMISSION
      );
      await expectDenied(
        run(sql.raw(`select id from membership_renewal_notices where ${column} is not null`)),
        PERMISSION
      );
      await expectDenied(
        run(sql.raw(`select id from membership_renewal_notices order by ${column}`)),
        PERMISSION
      );
      await expectDenied(
        run(
          sql.raw(`update membership_renewal_notices set attempts = attempts
          returning ${column}`)
        ),
        PERMISSION
      );
      await expectDenied(
        run(
          sql.raw(`insert into membership_renewal_notices
          (id, tenant_id, member_user_id, subscription_id, period_end)
          values ('z', '${tenantA}', 'q', 'sub-q', '2031-01-01') returning ${column}`)
        ),
        PERMISSION
      );
    }
    await expectDenied(run(sql`select * from membership_renewal_notices`), PERMISSION);
    await expectDenied(run(sql`select m.* from membership_renewal_notices m`), PERMISSION);
    await expectDenied(
      run(sql`select row_to_json(m) from membership_renewal_notices m`),
      PERMISSION
    );
    const readable = (await run(
      sql`select id, state, lease_until, authorized_at, last_error_code
      from membership_renewal_notices where id = ${ids.a}`
    )) as unknown as { state: string }[];
    expect(readable).toHaveLength(1);
    expect(await snapshot()).toBe(stored);

    // 2. A forged finish: every outcome of the allowlist, without the real token. The token of
    // another claim, a random one and none at all are all refused.
    for (const token of [STRANGER, tokens.u, null]) {
      await denied('a', requeue('resend_rejected'), token);
      await denied('a', fail('resend_rejected'), token);
      await denied('a', "last_error_code = 'resend_ambiguous'", token);
      await denied('a', SENT, token);
    }
    // The claimant's OWN valid token does not allow a requeue or fail after authorization: the
    // provider may already hold the message, so only sent or held remain.
    for (const member of ['a', 'a3']) {
      await denied(member, requeue('resend_rejected'), tokens[member]);
      await denied(member, requeue('render_failed'), tokens[member]);
      await denied(member, fail('resend_rejected'), tokens[member]);
      await denied(member, fail('email_suppressed'), tokens[member]);
    }
    for (const token of [STRANGER, tokens.a, null]) {
      await denied('u', AUTHORIZE, token);
      await denied('u', requeue('render_failed'), token);
    }
    // A claim cannot be authorized, finished or replaced by rewriting its lease token.
    await denied('u', `lease_token = '${STRANGER}', attempts = 2`, null);
    await denied('a', `lease_token = '${STRANGER}', attempts = 2`, null);
    await denied('a', `lease_token = '${STRANGER}'`, tokens.a);

    // 3. A stored ambiguous outcome is never replaced, requeued, failed or sent, even by the
    // holder of the real token.
    const held = tokens.ah;
    await denied('ah', requeue('resend_rejected'), held);
    await denied('ah', fail('resend_rejected'), held);
    await denied('ah', SENT, held);
    await denied('ah', "last_error_code = 'timeout'", held);
    await denied('ah', 'last_error_code = null', held);
    await denied('ah', skipped('cancelled'), held);
    await denied('ah', `${requeue('resend_rejected')}`, null);

    // 4. No finish after the lease expired, and no takeover of an authorization.
    const late = tokens.ax;
    await denied('ax', SENT, late);
    await denied('ax', requeue('resend_rejected'), late);
    await denied('ax', fail('resend_rejected'), late);
    await denied('ax', "last_error_code = 'resend_ambiguous'", late);
    await denied('ax', `attempts = 2, lease_token = '${STRANGER}', ${LEASE}`, null);
    await denied('a', `attempts = 2, lease_token = '${STRANGER}', ${LEASE}`, null);
    await denied('ue', AUTHORIZE, tokens.ue);
    // An unauthorized claim cannot be taken over before its lease expires, nor renewed.
    await denied('ue2', `attempts = 2, lease_token = '${STRANGER}', ${LEASE}`, null);
    await denied('u', `${LEASE}, attempts = 2`, null);

    // 5. `sent` needs a live authorized claim and its real token; nothing else becomes sent.
    await denied('u', SENT, tokens.u);
    await denied('q', SENT, STRANGER);
    await denied('q', `state = 'sent', terminal_at = now()`);
    await denied('q', `state = 'claimed', attempts = 1, ${LEASE}`);
    await denied('q', `state = 'claimed', attempts = 2, lease_token = '${STRANGER}', ${LEASE}`);
    await denied('q', "next_attempt_at = now() + interval '1 day'");
    await denied('q', "state = 'failed', last_error_code = 'resend_rejected'");
    await denied('q', 'attempts = 1');
    await denied('qf', `state = 'claimed', attempts = 1, lease_token = '${STRANGER}', ${LEASE}`);
    await denied('u', skipped('resend_rejected'));
    await denied('a', skipped('cancelled'), tokens.a);
    await denied('a', skipped('cancelled'));
    // Finished notices never reopen or change.
    for (const member of ['f', 's', 'k']) {
      await denied(member, "last_error_code = 'other'");
      await denied(member, "state = 'queued', terminal_at = null");
    }
    expect(await snapshot()).toBe(stored);

    // A finish that waits on the row lock past the lease expiry is refused: the lease is judged
    // after the lock is taken, not at statement start.
    await stageRow(admin, async () => {
      await admin.unsafe(
        `update membership_renewal_notices set lease_until = now() + interval '3 seconds'
       where id = '${ids.lw}'`
      );
    });
    const holder = peer.begin(async tx => {
      await tx.unsafe(
        `select id from membership_renewal_notices where id = '${ids.lw}' for update`
      );
      await tx`select pg_sleep(5)`;
    });
    await new Promise(resolve => setTimeout(resolve, 500));
    await expectDenied(update('lw', SENT, tokens.lw), INVALID);
    await holder;

    // 6. The legal transitions work, and the database sets every time.
    const seconds = async (id: string, column: string) =>
      (
        await admin.unsafe(
          `select extract(epoch from ${column} - now())::float8 as s
         from membership_renewal_notices where id = '${id}'`
        )
      )[0].s as number;
    // The caller's lease expiry is ignored: the database sets it to ten minutes from now.
    tokens.q = crypto.randomUUID();
    await update(
      'q',
      `state = 'claimed', attempts = 1, lease_token = '${tokens.q}',
     lease_until = now() + interval '5 days'`
    );
    expect(await seconds(ids.q, 'lease_until')).toBeGreaterThan(9 * 60);
    expect(await seconds(ids.q, 'lease_until')).toBeLessThan(10 * 60 + 5);
    // Takeover of an expired unauthorized claim: attempts +1, and the old token is dead.
    const stale = tokens.ue;
    await claim('ue', 2);
    await denied('ue', AUTHORIZE, stale);
    await authorize('ue');
    // The authorization time is the database's, whatever the caller wrote within the skew.
    await update(
      'ue2',
      "authorized_at = now() - interval '90 seconds', transport_deadline = now() + interval '20 seconds'",
      tokens.ue2
    );
    expect(Math.abs(await seconds(ids.ue2, 'authorized_at'))).toBeLessThan(5);
    // An authorized claim records an ambiguous answer once; sent clears it with the token.
    await update('a', "last_error_code = 'resend_unknown'", tokens.a);
    expect((await notices(admin)).find(row => row.id === ids.a)).toMatchObject({
      state: 'claimed',
      last_error_code: 'resend_unknown',
    });
    await update('a2', SENT, tokens.a2);
    // A definite rejection after authorization is held too (still claimed, authorized, coded).
    await update('a3', "last_error_code = 'resend_rejected'", tokens.a3);
    expect((await notices(admin)).find(row => row.id === ids.a3)).toMatchObject({
      state: 'claimed',
      attempts: 1,
      last_error_code: 'resend_rejected',
    });
    // ...and a held rejection is final for the runtime role as well.
    await denied('a3', requeue('resend_rejected'), tokens.a3);
    await denied('a3', SENT, tokens.a3);
    // The last permitted claim attempt fails the notice.
    await update('q7', "state = 'failed', attempts = 8, last_error_code = 'lease_expired'");
    // A live unauthorized claim requeues with its own token only; skipping needs no token.
    await update('u2', requeue('render_failed'), tokens.u2);
    await update('u', skipped('cancelled'));
    // The proof is checked and never stored; the token itself is only visible to the owner.
    const [leaked] = await admin<{ n: number }[]>`
    select count(*)::int as n from membership_renewal_notices where finish_lease is not null`;
    expect(leaked.n).toBe(0);
    expect(await leaseOf(admin, ids.q)).toBe(tokens.q);
  }),
  120_000
);
