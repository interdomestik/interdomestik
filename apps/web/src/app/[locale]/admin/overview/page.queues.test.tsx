import mkFailedDeliveries from '@/messages/mk/admin-failed-deliveries.json';
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { hoisted, openSummary, renderOverview, resetOverviewMocks } from './page.test-mocks';

const UNASSIGNED_QUEUE = '/admin/claims?status=active&assigned=unassigned';
const PAYMENT_QUEUE = '/admin/leads';
const FAILED_QUEUE = '/admin/failed-deliveries';

describe('AdminOverviewPage queues', () => {
  beforeEach(resetOverviewMocks);

  it.each([
    { read: { success: false }, count: '', primaryHref: FAILED_QUEUE },
    { read: { success: true }, count: '', primaryHref: FAILED_QUEUE },
    {
      read: { success: true, data: { items: [], cursor: null } },
      count: '0',
      primaryHref: '/admin/claims',
    },
    {
      read: { success: true, data: { items: [{}], cursor: { id: 'next' } } },
      count: '',
      primaryHref: FAILED_QUEUE,
    },
    {
      read: { success: true, data: { items: [{}, {}], cursor: null } },
      count: '2',
      primaryHref: FAILED_QUEUE,
    },
  ])(
    'shows a failed-message count only for a complete read ($count)',
    async ({ read, count, primaryHref }) => {
      hoisted.listFailedMock.mockResolvedValueOnce(read);
      await renderOverview();
      const primary = within(screen.getByTestId('admin-home-primary'));
      expect(primary.getByRole('link')).toHaveAttribute('href', primaryHref);
      const failed = screen.getByTestId('admin-home-failed');
      expect(failed).not.toHaveAttribute('open');
      expect(failed.querySelector('summary strong')?.textContent ?? '').toBe(count);
      expect(failed.querySelector('a')).toHaveAttribute('href', FAILED_QUEUE);
      const emptyMessage = mkFailedDeliveries.admin.failedDeliveries.empty;
      fireEvent.click(failed.querySelector('summary')!);
      if (count === '0') {
        expect(within(failed).getByText(emptyMessage)).toBeVisible();
      } else {
        expect(within(failed).queryByText(emptyMessage)).toBeNull();
      }
      expect(primary.getByRole('heading')).toHaveTextContent(
        primaryHref === '/admin/claims' ? 'Нема работа на чекање' : 'Неуспешни пораки'
      );
      expect(primary.getByRole('heading')).not.toHaveTextContent(' · ');
      expect(Boolean(primary.queryByText('Пораките не можеа да се вчитаат.'))).toBe(
        !('data' in read)
      );
      expect(hoisted.listFailedMock).toHaveBeenCalledExactlyOnceWith({
        status: 'failed',
        limit: 50,
      });
    }
  );

  it.each([
    [55, 3, '/admin/claims/oldest%2Fcase', '3'],
    [0, 3, PAYMENT_QUEUE, '3'],
    [0, '100+', PAYMENT_QUEUE, '100+'],
  ] as const)(
    'prioritizes the first nonempty work queue with %i unassigned claims',
    async (unassignedClaims, paymentVerification, href, count) => {
      const overview = await hoisted.getAdminOverviewDataMock();
      hoisted.getAdminOverviewDataMock.mockResolvedValueOnce({
        ...overview,
        queueCounts: { unassignedClaims, paymentVerification },
        oldestUnassignedClaim: unassignedClaims
          ? { id: 'oldest/case', title: 'Отворен случај' }
          : null,
      });
      hoisted.listFailedMock.mockResolvedValueOnce({
        success: true,
        data: { items: [{}, {}], cursor: null },
      });

      await renderOverview();
      const primary = within(screen.getByTestId('admin-home-primary'));
      expect(primary.getByRole('link')).toHaveAttribute('href', href);
      expect(primary.getByRole('heading')).toHaveTextContent(
        unassignedClaims ? 'Отворен случај' : 'Уплати за проверка'
      );
      expect(screen.queryAllByText('55 недоделени случаи')).toHaveLength(unassignedClaims ? 1 : 0);
      expect(
        screen.getByTestId('admin-home-payments').querySelector('summary strong')
      ).toHaveTextContent(count);
      expect(
        screen.getByTestId('admin-home-failed').querySelector('summary strong')
      ).toHaveTextContent('2');
      const queueLink = openSummary().querySelector('a');
      if (unassignedClaims) {
        expect(queueLink).toBeNull();
      } else {
        expect(queueLink).toHaveAttribute('href', UNASSIGNED_QUEUE);
      }
    }
  );
});
