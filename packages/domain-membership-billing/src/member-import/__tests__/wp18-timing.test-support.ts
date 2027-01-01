import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, type Hash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { sqlShape } from './wp18-sql-shape.test-support';

type Metric = { count: number; ms: number };
type Phase =
  'fixture' | 'fingerprint' | 'request' | 'replay' | 'readback' | 'lockWait' | 'lockProbe';
type FixtureFingerprint = { fingerprint: string; tables: Record<string, number> };
type Evidence = { hash: Hash; cells: number; valid: boolean; fixture?: string };
type Group = Metric & {
  kind: 'helper' | 'matrix' | 'probe';
  name: string;
  phases: Record<Phase, Metric>;
  cases?: { completed: number; early: number; late: number; faults: number; answers: number };
  evidence?: Evidence;
  sqlstates: Record<string, number>;
  waitEvents: Record<string, number>;
};
const metric = (): Metric => ({ count: 0, ms: 0 });
const add = (entry: Metric, ms: number) => {
  entry.count += 1;
  entry.ms += ms;
};
const increment = (counts: Record<string, number>, name: string) => {
  counts[name] = (counts[name] ?? 0) + 1;
};

const context = new AsyncLocalStorage<Group>();
let active: ReturnType<typeof startTimings> | undefined;

export function startTimings() {
  const start = performance.now();
  const groups = new Map<string, Group>();
  const sql = new Map<string, Metric>();
  const sqlTotal = metric();
  const output = {
    groups,
    fullEvidence: process.env.WP18_RLS_FINGERPRINT === 'all',
    recordSql(group: Group | undefined, query: string, elapsed: number, state?: string) {
      const shape = sqlShape(query);
      const stats = sql.get(shape) ?? metric();
      add(stats, elapsed);
      sql.set(shape, stats);
      add(sqlTotal, elapsed);
      if (group && state) increment(group.sqlstates, state);
      if (group && state === '55P03') add(group.phases.lockWait, elapsed);
    },
    finish() {
      active = undefined;
      const emit = (row: object) =>
        process.stdout.write(JSON.stringify({ wp18RlsTimings: 1, ...row }) + '\n');
      for (const { evidence, ...group } of groups.values()) {
        const cells = group.phases.fixture.count;
        const comparison =
          evidence?.valid && evidence.fixture === undefined && evidence.cells === cells && cells > 0
            ? evidence.hash.digest('hex')
            : undefined;
        if (group.cases) emit({ ...group, cases: { cells, ...group.cases }, comparison });
        else emit(group);
      }
      const topSql = [...sql]
        .map(([shape, stats]) => ({ shape, ...stats }))
        .sort((a, b) => b.ms - a.ms || a.shape.localeCompare(b.shape))
        .slice(0, 10);
      emit({
        kind: 'total',
        ms: performance.now() - start,
        count: groups.size,
        sql: sqlTotal,
        topSql,
      });
    },
  };
  active = output;
  return output;
}

function measure<T>(run: () => T, finish: (ms: number, ok: boolean) => void): T {
  const start = performance.now();
  try {
    const value = run();
    if (value instanceof Promise) {
      void value.then(
        () => finish(performance.now() - start, true),
        () => finish(performance.now() - start, false)
      );
    } else {
      finish(performance.now() - start, true);
    }
    return value;
  } catch (error) {
    finish(performance.now() - start, false);
    throw error;
  }
}

export function timedGroup<T>(kind: Group['kind'], name: string, run: () => T): T {
  if (!active) return run();
  const key = `${kind}:${name}`;
  const group: Group = active.groups.get(key) ?? {
    kind,
    name,
    ...metric(),
    phases: {
      fixture: metric(),
      fingerprint: metric(),
      request: metric(),
      replay: metric(),
      readback: metric(),
      lockWait: metric(),
      lockProbe: metric(),
    },
    sqlstates: {},
    waitEvents: {},
    evidence:
      kind === 'matrix' && active.fullEvidence
        ? {
            hash: createHash('sha256').update(JSON.stringify([kind, name]) + '\n'),
            cells: 0,
            valid: true,
          }
        : undefined,
  };
  active.groups.set(key, group);
  return context.run(group, () => measure(run, ms => add(group, ms)));
}

export function timedPhase<T>(phase: Phase, run: () => T): T {
  const group = active && context.getStore();
  if (!group) return run();
  return measure(run, (ms, ok) => {
    add(group.phases[phase], ms);
    if (phase === 'lockProbe' && ok) increment(group.waitEvents, 'Lock');
  });
}

export function startSql() {
  const report = active;
  const group = context.getStore();
  const start = performance.now();
  let settled = false;
  return (text: string, state?: string) => {
    if (settled) return;
    settled = true;
    report?.recordSql(group, text, performance.now() - start, state);
  };
}

export function recordMatrix<
  T extends {
    cells: number;
    early: readonly string[];
    late: readonly string[];
    faults: readonly string[];
    answers: ReadonlySet<string>;
  },
>(result: T): T {
  const group = active && context.getStore();
  if (group?.kind === 'matrix') {
    group.cases = {
      completed: result.cells,
      early: result.early.length,
      late: result.late.length,
      faults: result.faults.length,
      answers: result.answers.size,
    };
    group.evidence?.hash.update(
      JSON.stringify([
        result.cells,
        result.early,
        result.late,
        result.faults,
        [...result.answers].sort((a, b) => Number(a > b) - Number(a < b)),
      ]) + '\n'
    );
  }
  return result;
}

export function wantsFixtureSample() {
  return Boolean(active && context.getStore()?.evidence);
}

export function recordFixture(fixture: FixtureFingerprint) {
  const evidence = active && context.getStore()?.evidence;
  if (!evidence) return;
  if (evidence.fixture !== undefined || fixture.tables.tenants !== 1) evidence.valid = false;
  evidence.fixture = fixture.fingerprint;
}

export function recordCell(cell: readonly unknown[]) {
  const evidence = active && context.getStore()?.evidence;
  if (!evidence) return;
  if (evidence.fixture === undefined) evidence.valid = false;
  evidence.hash.update(JSON.stringify([evidence.cells, cell, evidence.fixture]) + '\n');
  evidence.cells += 1;
  evidence.fixture = undefined;
}
