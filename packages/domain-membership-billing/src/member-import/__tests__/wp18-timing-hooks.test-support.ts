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

/** Register only from the WP18 real-DB matrix, which has exactly one Vitest case. */
export function installTimingHooks() {
  if (process.env.WP18_RLS_TIMINGS !== '1' || process.env.BILLING_RLS_INTEGRATION !== '1') return;
  const cleanup: Array<() => void> = [];
  const sql = sqlObserver();

  function restoreOthers() {
    for (const stop of cleanup.splice(0).reverse()) stop();
  }

  function watch<A extends unknown[], R, K extends string>(
    module: Record<K, (...args: A) => R>,
    key: K
  ) {
    const original = module[key];
    const spy = vi.spyOn(module, key);
    // Vitest's generic namespace spy erases the parameter tuple.
    (spy.mockImplementation as (run: (...args: A) => R) => unknown)((...args) => {
      spy.mockClear();
      return timedGroup('helper', key, () => original(...args));
    });
    cleanup.push(() => spy.mockRestore());
  }

  beforeEach(() => {
    const timings = startTimings();
    cleanup.push(
      () => timings.finish(),
      () => sql.restore()
    );
    const { withDisposableClient } = disposable;
    const clients = vi
      .spyOn(disposable, 'withDisposableClient')
      .mockImplementation((url, options, work) => {
        clients.mockClear();
        const name = options.applicationName;
        if (!clientNames.has(name)) return withDisposableClient(url, options, work);
        return timedGroup('helper', name, () =>
          withDisposableClient(url, options, client => {
            sql.attach(client);
            return work(client);
          })
        );
      });
    cleanup.push(() => clients.mockRestore());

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
