import { ACCOUNT_TAB_MARKER } from '@/lib/account-tab-browser';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, vi } from 'vitest';
import type { ReactNode } from 'react';
import { AccountTabGuard } from './account-tab-guard';

export const fetchViewer = vi.fn();
export const replace = vi.fn();
export const member = { tenantId: 'fixture-ks', id: 'person-a', role: 'member' };
export const otherMember = { ...member, id: 'person-b' };
export const agent = { ...member, role: 'agent' };
export const staff = { ...member, role: 'staff' };
export const admin = { ...member, role: 'admin' };
export const manager = { ...member, role: 'branch_manager' };
export const otherTenant = { ...member, tenantId: 'fixture-mk' };

beforeEach(() => {
  fetchViewer.mockReset();
  replace.mockReset();
  vi.stubEnv('BETTER_AUTH_SECRET', 'fixture-account-tab-key');
  vi.stubGlobal('fetch', fetchViewer);
  vi.stubGlobal('location', {
    replace,
    href: 'http://localhost/sq/member?search=Synthetic+Person',
    hash: '',
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  delete document.documentElement.dataset.accountTabLeaving;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

export function response(person: typeof member) {
  return htmlResponse(`<div data-viewer="${accountTabViewer(person)}"></div>`);
}

export function htmlResponse(body: string, status = 200) {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

export function marker(person: typeof member) {
  window.localStorage.setItem(ACCOUNT_TAB_MARKER, accountTabViewer(person));
}

export function openTab(person = member) {
  const client = new QueryClient();
  client.setQueryData(['private'], 'Synthetic case');
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <AccountTabGuard viewer={accountTabViewer(person)} landing="/sq">
          <p>Synthetic case</p>
          <input aria-label="Draft" />
        </AccountTabGuard>
      </QueryClientProvider>
    ),
  };
}

export function guardedScreen(person: typeof member, children: ReactNode) {
  return (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ common: { tryAgain: 'Retry' } }}>
      <QueryClientProvider client={new QueryClient()}>
        <AccountTabGuard viewer={accountTabViewer(person)} landing="/sq">
          {children}
        </AccountTabGuard>
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
}

export async function announceMarker() {
  await act(() => {
    fireEvent(window, new StorageEvent('storage', { key: ACCOUNT_TAB_MARKER }));
    return Promise.resolve();
  });
}

export async function pageshow(persisted: boolean) {
  await act(() => {
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted }));
    return Promise.resolve();
  });
}

export function holdResponse() {
  let resolve!: (value: Response) => void;
  fetchViewer.mockReturnValueOnce(new Promise<Response>(done => (resolve = done)));
  return (value: Response) => act(() => Promise.resolve(resolve(value)));
}
