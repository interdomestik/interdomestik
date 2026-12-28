// @vitest-environment node
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AccountTabLayout from './layout';
import AccountTabPage, { instant, metadata } from './page';

const { getSession, headers } = vi.hoisted(() => ({ getSession: vi.fn(), headers: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession } } }));
vi.mock('next/headers', () => ({ headers }));

const requestHeaders = new Headers({
  'x-tenant-id': 'foreign',
  'x-user-id': 'other',
  'x-role': 'admin',
});

beforeEach(() => {
  getSession.mockReset();
  headers.mockResolvedValue(requestHeaders);
  vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-account-tab-key');
});
afterEach(() => vi.unstubAllEnvs());

it('renders an empty viewer for forged identity without a session', async () => {
  getSession.mockResolvedValue(null);
  expect(renderToStaticMarkup(await AccountTabPage())).toBe('<div data-viewer=""></div>');
});

it.each(['member', 'agent', 'staff', 'admin', 'branch_manager'])(
  'renders only the fresh session viewer for %s despite request identity',
  async role => {
    const user = { id: 'signed-in', tenantId: 'own-tenant', role, email: 'fixture@example.test' };
    getSession.mockResolvedValue({ user, session: { userId: user.id, token: 'fixture-token' } });
    expect(renderToStaticMarkup(await AccountTabPage())).toBe(
      `<div data-viewer="${accountTabViewer(user)}"></div>`
    );
    expect(getSession).toHaveBeenCalledExactlyOnceWith({
      headers: requestHeaders,
      query: { disableCookieCache: true, disableRefresh: true },
    });
  }
);

it('fails the page when the session read fails', async () => {
  const failure = new Error('session backend disconnected');
  getSession.mockRejectedValue(failure);
  await expect(AccountTabPage()).rejects.toBe(failure);
});

it('uses a dynamic noindex page with no surrounding body content', async () => {
  getSession.mockResolvedValue(null);
  expect(instant).toBe(false);
  expect(metadata.robots).toEqual({ index: false });
  expect(
    renderToStaticMarkup(<AccountTabLayout>{await AccountTabPage()}</AccountTabLayout>)
  ).toContain('<body><div data-viewer=""></div></body>');
});
