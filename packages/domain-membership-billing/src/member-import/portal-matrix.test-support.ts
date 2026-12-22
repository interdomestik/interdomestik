import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js';
import { expect, vi } from 'vitest';
import type { DisposableClient } from '../../../database/src/disposable-client';
import { asPrincipal } from '../../../database/test/wp09-import.fixture';
import {
  audit,
  decideDirect,
  directList,
  grant,
  insertTimedEvidence,
} from '../../../database/test/wp18-import.fixture';
import { prepareGroups, submissionMac } from './evidence.server';
import { fixtureEvidence } from './fixture.server';
import { importMac } from './mac.server';
import { DIRECT, session, type Portal } from './portal-lane.test-support';
import { APPROVE, reviewFixture, type ReviewModule } from './portal-review-fixture.test-support';
import { decisionMac, type Scope } from './protocol.server';
import {
  runMatrix,
  showsOwn,
  summary,
  type MatrixCell,
  type MatrixStep,
  type Operation,
} from './recovery-matrix.test-support';

type World = {
  db: DisposableClient;
  observer: DisposableClient;
  staff: Portal;
  review: ReviewModule;
};
type Mark = readonly [number, MatrixStep];
type Ask = MatrixCell['ask'];

/** Runs `before(n)` ahead of the nth statement of `ask`, on whatever connection it uses. */
const gate = { before: null as ((statement: number) => Promise<void>) | null, statements: 0 };
function watchStatements() {
  const { execute } = PostgresJsPreparedQuery.prototype;
  return vi.spyOn(PostgresJsPreparedQuery.prototype, 'execute').mockImplementation(async function (
    this: PostgresJsPreparedQuery<never>,
    ...values
  ) {
    if (gate.before) await gate.before((gate.statements += 1));
    return execute.apply(this, values);
  });
}

/** A new tenant for every cell, one prepared request, and changes on a second connection. */
async function openCell(world: World, portal: 'staff' | 'review', name: string) {
  const { db, observer } = world;
  const base = await reviewFixture(db, world.staff, world.review);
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
        await decideDirect(tx, s, listId, by, assignment, 'approved', used, mac);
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
    });
  }
  async function change(step: MatrixStep) {
    if (step === 'own' || step === 'peer') return commit(step === 'own' ? actor : other);
    if (step === 'expire') throw new Error('The in-memory matrix covers the clock.');
    await observer`update membership_import_assignments
      set revoked_at=now(),revoked_by=${s.user} where id=${s[column]}`;
    if (step === 'replace')
      s[column] = await grant(observer, s, actor, staffSide ? 'import' : 'decision', 'direct');
  }

  let marks: readonly Mark[] = [];
  let fired = 0;
  const cell: MatrixCell = {
    ask: async () => {
      gate.statements = 0;
      gate.before = async statement => {
        for (const [at, step] of marks)
          if (at === statement) {
            fired += 1;
            await change(step);
          }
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
      fired = 0;
    },
    fired: () => fired,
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
  return cell;
}

const read: Operation = { keyed: false, writes: false };
const attempt: Operation = { keyed: true, writes: false };
const command: Operation = { keyed: true, writes: true };
const OPERATIONS = [
  ['staff', 'list', read],
  ['staff', 'preview', read],
  ['staff', 'renew', attempt],
  ['staff', 'submit', command],
  ['staff', 'outcome', attempt],
  ['review', 'list', read],
  ['review', 'load', read],
  ['review', 'prepare', read],
  ['review', 'renew', attempt],
  ['review', 'decide', command],
  ['review', 'outcome', attempt],
] as const;

/** The recovery matrix over the real policies, locks and constraints. */
export async function portalMatrix(world: World) {
  const watch = watchStatements();
  const faults: string[] = [];
  let cells = 0;
  try {
    for (const [portal, name, operation] of OPERATIONS) {
      const run = async (from: MatrixStep[], during: [MatrixStep, MatrixStep?]) => {
        const open = () => openCell(world, portal, name);
        const found = await runMatrix(open, operation, { from, during });
        expect(found.cells, `${portal} ${name}`).toBeGreaterThan(5);
        cells += found.cells;
        faults.push(...found.faults.map(fault => `${portal} ${name} ${from} ${during} ${fault}`));
        return found.answers;
      };
      const compare = (own: Set<string>, peer: Set<string>) => {
        for (const answer of own)
          if (!showsOwn(answer) && !peer.has(answer))
            faults.push(`${portal} ${name} tells own from peer | ${answer}`);
      };
      compare(await run(['own'], ['replace']), await run(['peer'], ['replace']));
      compare(await run([], ['own', 'replace']), await run([], ['peer', 'replace']));
      await run([], ['replace', 'own']);
    }
  } finally {
    watch.mockRestore();
  }
  process.stdout.write(`recovery matrix on PostgreSQL, cells: ${cells}\n`);
  expect(summary(faults)).toEqual({});
}
