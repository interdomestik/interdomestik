import { afterEach, beforeEach, vi } from 'vitest';
import * as disposable from '../../../../database/src/disposable-client';
import * as locks from '../../../../database/test/exchange-rates-lock.fixture';
import * as pools from '../../../../database/test/pool-proof.fixture';
import * as migration from '../../../../database/test/runtime-grants-fixture';
import * as fixtures from '../../../../database/test/wp18-import.fixture';
import * as commands from './commands-cases.test-support';
import * as coverage from './portal-coverage.test-support';
import * as ownership from './portal-ownership.test-support';
import * as recovery from './portal-recovery.test-support';
import * as reviewRaces from './portal-review-races.test-support';
import * as review from './portal-review.test-support';
import * as races from './races.test-support';
import * as synthetic from './synthetic.test-support';
import { sqlObserver } from './wp18-sql-observer.test-support';
import { startTimings, timedGroup, timedPhase } from './wp18-timing.test-support';

const clientNames = new Set([
  'runtime_grants_maintenance',
  'runtime_grants_owner',
  'wp04_scratch_admin',
  'wp04_scratch',
  'wp18_commands',
  'wp18_fresh_observer',
]);

const measuredReads = [
  'select "membership_import_lists"."id", "membership_import_lists"."digest",',
  'select "membership_import_lists"."id", "membership_import_lists"."legal_entity_id",',
  'select "membership_import_assignments"."id", "membership_import_assignments"."legal_entity_id",',
  'select "membership_import_rows"."source_row", "membership_import_rows"."email_alias_key",',
];

type BeginWork = Parameters<disposable.DisposableClient['begin']>[1];
type TransactionClient = Parameters<BeginWork>[0];
type TimedHelper = (...args: never[]) => unknown;

function prepareMeasuredReads(client: disposable.DisposableClient) {
  // postgres.js creates a new transaction client for each begin, on the same connection.
  function wrap(work: BeginWork): BeginWork {
    return (tx: TransactionClient) => {
      const { unsafe } = tx;
      tx.unsafe = (query, params, options) =>
        params?.length &&
        options?.prepare === undefined &&
        measuredReads.some(prefix => query.startsWith(prefix))
          ? unsafe(query, params, { ...options, prepare: true })
          : unsafe(query, params, options);
      return work(tx);
    };
  }

  client.begin = new Proxy(client.begin, {
    apply(begin, _receiver, args: [BeginWork] | [string, BeginWork]) {
      return args.length === 1 ? begin(wrap(args[0])) : begin(args[0], wrap(args[1]));
    },
  });
}

/** Register only from the WP18 real-DB matrix, which has exactly one Vitest case. */
export function installTimingHooks() {
  if (process.env.BILLING_RLS_INTEGRATION !== '1') return;
  const observe = process.env.WP18_RLS_TIMINGS === '1';
  const prepare = process.env.WP18_RLS_PREPARE !== '0';
  if (!observe && !prepare) return;
  const cleanup: Array<() => void> = [];
  const sql = observe ? sqlObserver() : undefined;

  function restoreOthers() {
    for (const stop of cleanup.splice(0).reverse()) stop();
  }

  function watch<K extends string>(module: Record<K, TimedHelper>, key: K) {
    // The helper registry relays each call without interpreting its arguments or result.
    const helpers: Record<string, TimedHelper> = module;
    const name: string = key;
    const original = helpers[name];
    const spy = vi.spyOn(helpers, name);
    spy.mockImplementation((...args) => {
      spy.mockClear();
      return timedGroup('helper', name, () => original(...args));
    });
    cleanup.push(() => spy.mockRestore());
  }

  beforeEach(() => {
    if (sql) {
      const timings = startTimings();
      cleanup.push(timings.finish, sql.restore);
    }
    const { withDisposableClient } = disposable;
    const clients = vi
      .spyOn(disposable, 'withDisposableClient')
      .mockImplementation((url, options, work) => {
        clients.mockClear();
        const name = options.applicationName;
        if (!clientNames.has(name)) return withDisposableClient(url, options, work);
        return timedGroup('helper', name, () =>
          withDisposableClient(url, options, client => {
            if (prepare && name === 'wp18_commands') prepareMeasuredReads(client);
            sql?.attach(client);
            return work(client);
          })
        );
      });
    cleanup.push(() => clients.mockRestore());

    if (!observe) return;

    const { waitForLockWaiters } = locks;
    const poll = vi.spyOn(locks, 'waitForLockWaiters').mockImplementation((...args) => {
      poll.mockClear();
      return timedPhase('lockProbe', () => waitForLockWaiters(...args));
    });
    cleanup.push(() => poll.mockRestore());

    watch(migration, 'withMigrationOwner');
    watch(migration, 'credential');
    watch(pools, 'injectClients');
    watch(pools, 'observedPair');
    watch(pools, 'resetClients');
    watch(fixtures, 'seedImport');
    watch(synthetic, 'installClock');
    watch(commands, 'mixed');
    watch(commands, 'revokeWhileWaiting');
    watch(commands, 'failures');
    watch(races, 'uploadRaces');
    watch(recovery, 'portalRecovery');
    watch(ownership, 'portalOwnership');
    watch(coverage, 'portalCoverage');
    watch(review, 'portalReview');
    watch(reviewRaces, 'portalReviewRaces');
  });

  afterEach(restoreOthers);
}
