import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRIOR_PAID_CSV_HEADER } from '../prior-paid-import/csv';
import { prepareGroups } from './evidence.server';
import { fixtureSheet } from './fixture.server';
import { evaluateUpload } from './portal-reads.server';
import {
  at,
  code,
  DIRECT,
  directScope,
  fixture,
  installPortalEnvironment,
  population,
  scope,
  staff,
} from './portal-unit.test-support';
import { Refusal, type Population, type PortalCheck } from './protocol.server';

// The order of the read-only check over already read rows. The PostgreSQL lane proves the queries.
const mocks = vi.hoisted(() => ({
  rows: [] as unknown[][],
  population: null as unknown,
  receipts: vi.fn(),
}));
vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: (_authority: unknown, work: (tx: unknown) => Promise<unknown>) => {
    const steps = ['from', 'innerJoin', 'where', 'orderBy', 'limit'];
    const query = () => {
      const chain: Promise<unknown[]> = Promise.resolve(mocks.rows.shift() ?? []);
      return Object.assign(chain, Object.fromEntries(steps.map(step => [step, () => chain])));
    };
    return work({ select: query });
  },
}));
vi.mock('./access.server', () => ({
  principal: (_tx: unknown, s: { portal: PortalCheck }) => {
    s.portal.population = mocks.population as Population;
    return Promise.resolve({ at, instant: at.toISOString() });
  },
  assignment: () => Promise.resolve('assignment-0'),
}));
vi.mock('./receipts.server', async importOriginal => ({
  ...(await importOriginal<typeof import('./receipts.server')>()),
  receipts: mocks.receipts,
  outcome: () => [{ listId: 'list-1', digest: 'd', recorded: 'submitted', current: 'pending' }],
}));

installPortalEnvironment();
beforeEach(() => {
  mocks.rows = [];
  mocks.population = population();
});

describe('content that was already uploaded', () => {
  const bytes = fixtureSheet(fixture, DIRECT);
  const evaluate = (predecessor: string | null, key = 'attempted') => {
    const portal: PortalCheck = {
      predecessor,
      population: null,
      compare: () => {
        throw new Refusal('import_unavailable');
      },
    };
    return evaluateUpload({ ...scope(), portal }, fixture, { bytes, key, file: 'file' });
  };
  /** The list of `key`, recorded as a correction of `previous`, with its visible receipts. */
  async function uploaded(key: string, previous: string | null, visible = true) {
    const [{ digest }] = await prepareGroups(scope(), bytes, at);
    mocks.rows = [[{ key }], [{ listId: 'list-1', previous, submitter: staff, verifier: staff }]];
    mocks.receipts.mockResolvedValue(
      visible
        ? [{ id: 'list-1', digest, fingerprint: 'file', origin: 'prior_paid_individual' }]
        : []
    );
  }
  const prior = (id: string): NonNullable<Population['predecessor']> => ({
    ...directScope.target,
    id,
    assignmentId: 'assignment-0',
  });
  const refusal = async (work: Promise<unknown>) => {
    const error: unknown = await work.then(
      () => null,
      (reason: unknown) => reason
    );
    return code(() => {
      if (error) throw error;
    });
  };

  it('names an earlier upload only from a visible receipt of another key', async () => {
    await uploaded('another', null);
    expect(await evaluate(null)).toMatchObject({
      status: 'existing_upload',
      lists: [{ listId: 'list-1' }],
    });
    // This key's own list and one whose receipt is hidden read alike and name nobody.
    for (const key of ['attempted', 'another']) {
      await uploaded(key, null, false);
      expect(await evaluate(null)).toEqual({ status: 'recorded' });
    }
  });

  it('refuses an invalid predecessor although the content was uploaded before', async () => {
    // Undecided, foreign, replaced and unknown selectors all read as no predecessor.
    await uploaded('another', null);
    expect(await refusal(evaluate('undecided'))).toBe('forbidden');
    mocks.population = population({ predecessor: { ...prior('rejected'), source: 'broker' } });
    await uploaded('another', null);
    expect(await refusal(evaluate('rejected'))).toBe('conflict');
  });

  it('keeps the earlier answer for a valid predecessor and for the recorded correction', async () => {
    mocks.population = population({ predecessor: prior('rejected') });
    await uploaded('another', null);
    expect(await evaluate('rejected')).toMatchObject({ status: 'existing_upload' });
    // The same correction under a second key: the first one already replaced the rejected list.
    mocks.population = population();
    await uploaded('another', 'rejected');
    expect(await evaluate('rejected')).toMatchObject({ status: 'existing_upload' });
  });
});

it('dispatches nine columns only for a new preview and after entity admission', async () => {
  const bytes = new TextEncoder().encode(
    PRIOR_PAID_CSV_HEADER + '\nGiven,Family,one@example.test,individual,,,ref,2040-12-31,sq'
  );
  const portal: PortalCheck = {
    predecessor: null,
    population: null,
    compare: () => {
      throw new Error('format-only preview reached comparison');
    },
  };
  const request = { bytes, key: 'attempted', file: 'file', mode: 'new' as const };
  const evaluate = (q: typeof request | Omit<typeof request, 'mode'>) =>
    evaluateUpload({ ...scope(), portal }, fixture, q);
  const v1Refusal = {
    status: 'format',
    preview: { ok: false, lines: [{ line: 1, issues: [{ code: 'header' }] }] },
  };
  expect(await evaluate({ bytes, key: 'attempted', file: 'file' })).toEqual(v1Refusal);
  await expect(evaluate(request)).resolves.toEqual({
    status: 'format',
    preview: { ok: true, version: 2, rowCount: 1 },
  });
  mocks.population = { ...population(), assignments: [] };
  await expect(evaluate(request)).rejects.toMatchObject({ code: 'forbidden' });
});
