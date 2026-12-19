import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth', () => ({
  auth: { api: { getSession: () => Promise.resolve({ user: { role: 'admin' } }) } },
}));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next/navigation', () => ({ notFound: vi.fn() }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/i18n/routing', () => ({ Link: (props: ComponentProps<'a'>) => <a {...props} /> }));
vi.mock('@/components/admin/admin-page-header', () => ({ AdminPageHeader: () => null }));
vi.mock('@/actions/audit-log', () => ({ listAuditLog: list }));

import { AuditLogPage } from './AuditLogPage';

async function mountWith(result: unknown) {
  list.mockResolvedValue(result);
  document.body.innerHTML = renderToStaticMarkup(
    await AuditLogPage({ locale: 'en', search: { action: 'claim.status_changed' } })
  );
}
const hrefOf = (testId: string) =>
  document.querySelector(`[data-testid="${testId}"]`)?.getAttribute('href');

// 1a n36: inside the audit log, reset and retry both return to the unfiltered log.
describe('AuditLogPage recovery links', () => {
  beforeEach(() => list.mockReset());

  it('offers a reset link to the unfiltered log even when the filtered result is empty', async () => {
    await mountWith({ success: true, data: { items: [], cursor: null, actions: [] } });

    expect(document.querySelector('[data-testid="audit-log-empty"]')).not.toBeNull();
    expect(hrefOf('audit-log-reset')).toBe('/admin/audit-log');
  });

  it('offers a retry link to the unfiltered log when the read fails', async () => {
    await mountWith({ success: false, error: 'boom' });

    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(hrefOf('audit-log-retry')).toBe('/admin/audit-log');
  });
});
