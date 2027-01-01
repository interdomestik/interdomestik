import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js';
import { expect, vi } from 'vitest';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import { runSequentially } from '../../../../database/test/in-order';
import { asPrincipal } from '../../../../database/test/wp09-import.fixture';
import {
  audit,
  decideDirect,
  directList,
  grant,
  insertTimedEvidence,
} from '../../../../database/test/wp18-import.fixture';
import { prepareGroups, submissionMac } from '../evidence.server';
import { fixtureEvidence } from '../fixture.server';
import { importMac } from '../mac.server';
import { follow, type Boundary, type Mark } from '../matrix-boundaries.test-support';
import { DIRECT, session, type Portal } from './portal-lane.test-support';
import { APPROVE, reviewFixture, type ReviewModule } from './portal-review-fixture.test-support';
import { decisionMac, type Scope } from '../protocol.server';
import type { MatrixCell, MatrixStep } from './recovery-matrix.test-support';

// One request on real PostgreSQL, with changes that commit on a second connection while it runs.
export type World = {
  db: DisposableClient;
  observer: DisposableClient;
  staff: Portal;
  review: ReviewModule;
};
/** A change before the first statement that matches, after the event listed before it. */
type Event = Readonly<{ before: Boundary; run: () => Promise<void> }>;
type Ask = MatrixCell['ask'];

/** Runs `before` ahead of every statement of `ask`, on whatever connection it uses. */
export const gate = {
  before: null as ((text: string) => Promise<void>) | null,
  follow: follow([]),
  /** The SQLSTATE of each refused statement of the last request. */
  refused: [] as string[],
};
export function watchStatements() {
  const { execute } = PostgresJsPreparedQuery.prototype;
  return vi.spyOn(PostgresJsPreparedQuery.prototype, 'execute').mockImplementation(async function (
    this: PostgresJsPreparedQuery<never>,
    ...values
  ) {
    if (!gate.before) return execute.apply(this, values);
    const { queryString } = this as unknown as { queryString: string };
    await gate.before(queryString);
    try {
      return await execute.apply(this, values);
    } catch (error) {
      const { code, cause } = error as { code?: string; cause?: { code?: string } };
      gate.refused.push(code ?? cause?.code ?? 'none');
      throw error;
    }
  });
}

// Queue the owner's fixture writes in their original order on one connection.
// The restricted setup starts only after the transaction commits.
function matrixFixture({ db, staff, review }: World) {
  return db.begin(async tx => {
    const writes: PromiseLike<unknown>[] = [];
    const base = await reviewFixture(db, staff, review, {
      tx,
      write: query => {
        writes.push(query);
        return Promise.resolve();
      },
    });
    await Promise.all(writes);
    return base;
  });
}

/** A new tenant for every cell, one prepared request, and changes on a second connection. */
export async function openCell(world: World, portal: 'staff' | 'review', name: string) {
  const { observer } = world;
  const base = await matrixFixture(world);
  const { s, fixture, live, as, upload, prepare, reviewer, submitted, load, choose } = base;
  const staffSide = portal === 'staff';
  const [actor, other] = staffSide ? [s.staff, base.peer] : [s.decider, s.other];
  const role = staffSide ? ('staff' as const) : ('tenant_admin' as const);
  const scopeOf = (by: string): Scope => ({
    tenant: s.tenant,
    entity: s.entity,
    actor: by,
    role,
    authority: session(s, by, role),
    provider: fixtureEvidence(fixture, live),
    mac: importMac(s.tenant)!,
  });
  const input = upload(DIRECT);
  const [group] = await prepareGroups(scopeOf(actor), input.bytes, new Date());
  const { digest, rows } = group;
  const column = staffSide ? 'submit' : 'decide';
  const first = s[column];

  let key: string;
  let listId = '';
  let operations: Record<string, Ask>;
  if (staffSide) {
    const mine = as(actor);
    const { retained, proof } = await prepare(mine, input);
    key = retained.key;
    operations = {
      list: () => mine.list({ page: 1 }),
      preview: () => mine.preview({ mode: 'new', ...input }),
      renew: () => mine.preview({ mode: 'renew', ...retained }),
      submit: () => mine.submit({ ...retained, proof, verified: true }),
      outcome: () => mine.outcome(retained),
    };
  } else {
    const mine = reviewer(actor);
    const [target] = await submitted(DIRECT);
    listId = target.listId;
    const { view } = await load(mine, target);
    const { retained, proof } = await choose(mine, target, APPROVE);
    key = retained.key;
    operations = {
      list: () => mine.list({ pendingPage: 1, historyPage: 1 }),
      load: () => mine.review({ mode: 'load', ...target }),
      prepare: () => mine.review({ mode: 'prepare', ...target, ...APPROVE, view }),
      renew: () => mine.review({ mode: 'renew', ...retained }),
      decide: () => mine.decide({ ...retained, proof, confirmed: true }),
      outcome: () => mine.outcome(retained),
    };
  }

  /** Why each scheduled write of this request did not commit where it was due. */
  let waited: string[] = [];
  async function commit(by: string) {
    const [{ id: assignment }] = await observer`select id from membership_import_assignments
      where staff_user_id=${by} and source_key='direct' and revoked_at is null`;
    // An identical request keeps its key only under the assignment it was prepared with.
    const used = by === actor && assignment === first ? key : `matrix-${by}`;
    const file = scopeOf(by).mac('file', input.bytes);
    await asPrincipal(observer, { tenant: s.tenant, actor: by, role }, async tx => {
      await tx`set local lock_timeout='250ms'`;
      const lock = JSON.stringify(['wp18', s.tenant, column, used]);
      await tx`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      if (!staffSide) {
        const { entity } = s;
        const request = { operation: 'decide', entity, listId, key: used, digest } as const;
        const mac = decisionMac(scopeOf(by), { ...request, choice: 'approved' });
        if (!(await decideDirect(tx, s, listId, by, assignment, 'approved', { key: used, mac })))
          waited.push('decided');
        return;
      }
      const [{ alias, evidenceClass, ref, through }] = rows;
      const { list, receipt } = await directList(
        tx,
        s,
        { upload_key: used, upload_fingerprint: file, digest, submitted_by: by, verified_by: by },
        {
          email_alias_key: alias,
          evidence_class: evidenceClass,
          evidence_ref: ref,
          source_paid_through: through,
        }
      );
      const request_mac = submissionMac(scopeOf(by), used, file, [group], [null]);
      const own = { ...receipt, actor_id: by, assignment_id: assignment, request_mac };
      await insertTimedEvidence(tx, 'membership_import_receipts', { ...own, digest: list.digest });
      await audit(tx, own);
    }).catch((error: { code?: string; cause?: { code?: string } }) => {
      // The request holds the lock or the row, or its effect came first: this write is refused.
      const code = error.code ?? error.cause?.code;
      if (code !== '55P03' && code !== '23505') throw error;
      waited.push(code);
    });
  }
  async function change(step: MatrixStep) {
    if (step === 'own' || step === 'peer') return commit(step === 'own' ? actor : other);
    if (step === 'expire') throw new Error('The in-memory matrix covers the clock.');
    const ended = await observer`update membership_import_assignments
      set revoked_at=now(),revoked_by=${s.user} where id=${s[column]} and revoked_at is null`;
    expect(ended.count, `${step} of a live assignment`).toBe(1);
    if (step === 'replace')
      s[column] = await grant(observer, s, actor, staffSide ? 'import' : 'decision', 'direct');
  }

  /** Another person's individual reservation under the other source, outside the inventory. */
  async function reserveOutside() {
    const by = base.peer;
    const [{ id: assignment }] = await observer`select id from membership_import_assignments
      where staff_user_id=${by} and source_key='broker' and revoked_at is null`;
    await asPrincipal(observer, { tenant: s.tenant, actor: by, role: 'staff' }, async tx => {
      const alias = scopeOf(by).mac('alias', 'outside@example.test');
      const { receipt } = await directList(
        tx,
        s,
        { source_key: 'broker', submitted_by: by, verified_by: by },
        { email_alias_key: alias }
      );
      const own = { ...receipt, actor_id: by, assignment_id: assignment };
      await insertTimedEvidence(tx, 'membership_import_receipts', own);
      await audit(tx, own);
    });
  }

  let marks: readonly Mark[] = [];
  let events: readonly Event[] = [];
  let fired = 0;
  const cell: MatrixCell = {
    ask: async () => {
      Object.assign(gate, { follow: follow(marks), refused: [] });
      let next = 0;
      gate.before = async text => {
        if (events[next]?.before.text.test(text)) {
          const { run } = events[next];
          next += 1;
          fired += 1;
          await run();
        }
        await runSequentially(gate.follow.before(text), async step => {
          fired += 1;
          await change(step);
        });
      };
      try {
        return await operations[name]();
      } finally {
        gate.before = null;
      }
    },
    change,
    schedule: next => {
      marks = next;
      events = [];
      fired = 0;
      waited = [];
    },
    fired: () => fired,
    late: () => waited.length,
    receipts: async () => {
      const [found] = await observer`select count(*)::int as all,
        count(*) filter (where actor_id=${actor})::int as own,
        (select count(*)::int from membership_import_lists
          where tenant_id=${s.tenant} and digest=${digest}) as lists,
        coalesce((select max(decision) from membership_import_lists
          where tenant_id=${s.tenant} and digest=${digest}),'pending') as state,
        (select count(*)::int from audit_log where tenant_id=${s.tenant}
          and action like 'member_import.%') as audits,
        (select count(*)::int from membership_import_receipts where tenant_id=${s.tenant}) as every
        from membership_import_receipts
        where tenant_id=${s.tenant} and digest=${digest} and operation=${column}`;
      const twice = found.all > 1 || found.lists > 1 || found.audits !== found.every;
      return { own: found.own, all: found.all, twice, state: found.state };
    },
    faults: () => [],
  };
  const on = (...next: Event[]) => {
    events = next;
    fired = 0;
  };
  return { ...cell, on, waited: () => waited, reserveOutside, tenant: s.tenant, actor, role };
}
export type OpenCell = Awaited<ReturnType<typeof openCell>>;
