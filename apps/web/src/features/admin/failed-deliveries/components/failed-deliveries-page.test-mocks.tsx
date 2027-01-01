import type { readRenewalNoticeAttention } from '@/actions/renewal-notice-attention';
import { vi } from 'vitest';

// Shared page-level mocks for the FailedDeliveriesPage tests. Import this module before the page
// so the mocks are registered first.
const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  list: vi.fn(),
  renewals: vi.fn<typeof readRenewalNoticeAttention>(() =>
    Promise.resolve({ success: false, code: 'FORBIDDEN', error: 'Forbidden' })
  ),
  notFound: vi.fn(() => {
    throw new Error('notFound');
  }),
}));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@/components/admin/admin-page-header', () => ({ AdminPageHeader: () => null }));
vi.mock('@/actions/notification-deliveries', () => ({
  listFailedNotificationDeliveries: mocks.list,
}));
vi.mock('@/actions/renewal-notice-attention', () => ({
  readRenewalNoticeAttention: mocks.renewals,
}));
vi.mock('./RedriveDeliveryButton', () => ({
  RedriveDeliveryButton: ({ id }: { id: string }) => <button data-redrive={id}>redrive</button>,
}));

export const hoisted = mocks;
