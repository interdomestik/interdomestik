import { afterEach, beforeEach, it, vi } from 'vitest';
import { withDisposableClient } from '../../../database/src/disposable-client';
import {
  injectClients,
  observedPair,
  resetClients,
} from '../../../database/test/pool-proof.fixture';
import {
  credential,
  runtime,
  withMigrationOwner,
} from '../../../database/test/runtime-grants-fixture';
import { seedImport } from '../../../database/test/wp18-import.fixture';
import { failures, mixed, revokeWhileWaiting } from './__tests__/commands-cases.test-support';
import { portalCoverage } from './__tests__/portal-coverage.test-support';
import { portalMatrix } from './__tests__/portal-matrix.test-support';
import { portalOwnership } from './__tests__/portal-ownership.test-support';
import { portalRecovery } from './__tests__/portal-recovery.test-support';
import { portalReviewRaces } from './__tests__/portal-review-races.test-support';
import { portalReview } from './__tests__/portal-review.test-support';
import { uploadRaces } from './__tests__/races.test-support';
import { installClock, vectorKey } from './__tests__/synthetic.test-support';

// Lets one case end the Finance designation while the clock, the sheet and the grants stay valid.
const finance = vi.hoisted(() => ({ designationEnds: null as string | null }));
vi.mock('./fixture-facts.server', async importOriginal => {
  const original = await importOriginal<typeof import('./fixture-facts.server')>();
  const fixtureSource: typeof original.fixtureSource = (...facts) => {
    const source = original.fixtureSource(...facts);
    const validUntil = finance.designationEnds ?? source.designation.validUntil;
    return { ...source, designation: { ...source.designation, validUntil } };
  };
  return { ...original, fixtureSource };
});

beforeEach(() => {
  vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', vectorKey);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it(
  'executes restricted Billing commands, reauthorizes waiters and rolls back every failed effect',
  { skip: process.env.BILLING_RLS_INTEGRATION !== '1', timeout: 1_800_000 },
  async () => {
    await withMigrationOwner('late', async (_owner, db, url, password) => {
      await installClock(db, runtime, decodeURIComponent(url.pathname.slice(1)));
      await withDisposableClient(
        credential(url, runtime, password),
        { applicationName: 'wp18_commands' },
        async login => {
          const [{ database }] = await db`select current_database() as database`;
          const previous = process.env.DB_RLS_ROLE;
          injectClients(db, login, runtime, database);
          delete process.env.DB_RLS_ROLE;
          try {
            await import('@interdomestik/database/free-start-drafts');
            await observedPair();
            const commands = await import('./commands.server');
            await mixed(db, await seedImport(db), commands);
            await withDisposableClient(
              url.href,
              { applicationName: 'wp18_fresh_observer' },
              async observer => {
                await revokeWhileWaiting(db, observer, await seedImport(db), commands);
                await failures(db, observer, await seedImport(db), commands);
                await uploadRaces(db, observer, commands.executeImport);
                const portal = await import('./staff.server');
                await portalRecovery(db, observer, portal, finance);
                await portalOwnership(db, observer, portal, commands);
                await portalCoverage(db, observer, portal);
                const review = await import('./review.server');
                await portalReview(db, observer, portal, review);
                await portalReviewRaces(db, observer, portal, review);
                await portalMatrix({ db, observer, staff: portal, review });
              }
            );
          } finally {
            await resetClients();
            if (previous !== undefined) process.env.DB_RLS_ROLE = previous;
          }
        }
      );
    });
  }
);
