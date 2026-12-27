import { ClaimsAddressProvider } from '@/components/admin/claims/claims-address';
import { AdminClaimsFilters } from '@/components/admin/claims/claims-filters';
import { createRecordingTenantTransaction } from '@/test/recording-tenant-transaction';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { RawClaimRow } from '../mappers';
import { getAdminClaimsV2 } from '../server/getAdminClaimsV2';
import type { AdminClaimsV2Filters, LifecycleStats } from '../types';
import { ZERO_STATS } from './__tests__/admin-claims-page-fixtures';
import { ClaimsLifecycleTabs } from './ClaimsLifecycleTabs';

const state = vi.hoisted(() => ({ query: '', replace: vi.fn(), withTenantContext: vi.fn() }));

vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: state.withTenantContext,
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(state.query),
  usePathname: () => '/sq/admin/claims',
  useRouter: () => ({ replace: state.replace }),
}));

function claim(status: RawClaimRow['claim']['status']): RawClaimRow {
  return {
    claim: {
      id: status,
      title: `Case ${status}`,
      status,
      userId: 'member-a',
      claimNumber: null,
      staffId: null,
      category: null,
      currency: null,
      createdAt: null,
      updatedAt: null,
      assignedAt: null,
      statusUpdatedAt: null,
      origin: null,
      originRefId: null,
    },
    claimant: null,
    staff: null,
    branch: null,
  };
}

const court = claim('court');
const resolved = claim('resolved');
const stats = { ...ZERO_STATS, legal: 1, completed: 1 };

async function readList(filters: AdminClaimsV2Filters, rows: RawClaimRow[]) {
  const { tx } = createRecordingTenantTransaction([
    rows,
    ...(rows.length ? [[]] : []),
    [stats],
    [{ totalCount: rows.length }],
  ]);
  state.withTenantContext.mockImplementation((_context, run) => run(tx));
  const result = await getAdminClaimsV2(
    { tenantId: 'tenant-a', userId: 'admin-a', role: 'admin', branchId: null },
    filters
  );
  if (result.kind !== 'ok') throw new Error('Expected the claim list to load');
  return result;
}

const page = (counts: LifecycleStats = stats) => (
  <ClaimsAddressProvider>
    <AdminClaimsFilters />
    <ClaimsLifecycleTabs stats={counts} />
  </ClaimsAddressProvider>
);
const stageOptions = () =>
  within(screen.getByLabelText('case_list.columns.stage')).getAllByRole('option');
const label = (stage: string) =>
  stageOptions().find(option => option.getAttribute('value') === stage);
const expectNoCounts = () =>
  expect(stageOptions().some(option => /\d/.test(option.textContent ?? ''))).toBe(false);

it('hides stage numbers for Closed and restores counts matching the unfiltered stage lists', async () => {
  state.query = 'view=list';
  const open = await readList({}, [court, resolved]);
  const view = render(page(open.stats));
  expect(label('all')).toHaveTextContent(`(${open.pagination.totalCount})`);

  fireEvent.click(screen.getByTestId('claims-tab-closed'));
  expectNoCounts();

  state.query = 'view=list&status=closed';
  const closed = await readList({ status: 'closed' }, [resolved]);
  view.rerender(page(closed.stats));
  expect(closed.rows.map(row => row.status)).toEqual(['resolved']);
  expectNoCounts();
  expect(label('legal')).toHaveTextContent(/^lifecycle_tabs\.legal$/);

  fireEvent.click(screen.getByTestId('claims-tab-all'));
  expectNoCounts();

  state.query = 'view=list';
  view.rerender(page(open.stats));
  expect(label('all')).toHaveTextContent(`(${open.pagination.totalCount})`);
  const legal = await readList({ lifecycleStage: 'legal' }, [court]);
  const completed = await readList({ lifecycleStage: 'completed' }, [resolved]);
  expect(label('legal')).toHaveTextContent(`(${legal.pagination.totalCount})`);
  expect(label('completed')).toHaveTextContent(`(${completed.pagination.totalCount})`);
});

it.each([
  'search=ana',
  'assigned=unassigned',
  'diaspora=diaspora',
  'assignee=me',
  'branch=b1',
  'priority=sla',
  'futureFilter=on',
  'futureFlag=',
])('hides all stage counts with %s in the address', query => {
  state.query = `view=list&lifecycle=legal&page=3&${query}`;
  render(page());
  expectNoCounts();
});

it('hides counts while a typed search is waiting to navigate', () => {
  state.query = 'view=list';
  render(page());
  fireEvent.change(screen.getByLabelText('case_list.search'), { target: { value: 'ana' } });
  expectNoCounts();
});
