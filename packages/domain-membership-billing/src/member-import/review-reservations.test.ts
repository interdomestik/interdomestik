import { describe, expect, it, vi } from 'vitest';
import { reviewCell } from './matrix-cells.test-support';
import { store } from './matrix-store.test-support';
import {
  BROKER,
  brokerWriter,
  DIRECT,
  fixture,
  installPortalEnvironment,
  mac,
} from './portal-unit.test-support';

vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: async (
    _authority: unknown,
    work: (tx: unknown) => Promise<unknown>
  ) => (await import('./matrix-store.test-support')).transaction(work),
}));
installPortalEnvironment();

/** Another individual reservation. It has no contract year, like every individual one. */
const reserve = (email: string) =>
  store.lists.push({
    ...store.lists[0],
    id: 'list-2',
    scope: 1,
    digest: 'e'.repeat(64),
    key: 'upload-2',
    file: 'a'.repeat(64),
    by: brokerWriter,
    alias: mac()('alias', email),
  });
const emailOf = (row: number) => fixture.rows[row].row.email;

describe('an individual reservation in the population under review', () => {
  it.each([
    ['a mailbox outside the closed inventory', 'broker@example.test', 'unavailable'],
    ['the reviewed mailbox under another source', emailOf(DIRECT), 'changed'],
  ])('%s ends the approval', async (_name, email, approval) => {
    const load = await reviewCell('load');
    reserve(email);
    expect(await load.ask()).toMatchObject({
      ok: true,
      value: { status: 'pending', evidence: { approval } },
    });

    // The approval was prepared before the reservation was committed.
    const decide = await reviewCell('decide');
    reserve(email);
    expect(await decide.ask()).toEqual({ ok: false, code: 'stale' });
    expect(store.lists.map(({ decided }) => decided)).toEqual([null, null]);
    expect(store.faults).toEqual([]);
  });

  it('of another known person leaves the approval ready', async () => {
    const decide = await reviewCell('decide');
    reserve(emailOf(BROKER));
    expect(await decide.ask()).toMatchObject({ ok: true, value: { recorded: 'approved' } });
    expect(store.lists.find(({ id }) => id === 'list-1')?.decided).not.toBeNull();
  });
});
