import messages from '@/messages/en/sponsors.json';
import common from '@/messages/en/common.json';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { AccountTabGuard } from '@/components/shell/account-tab-guard';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { staff } from '@/components/shell/account-tab-guard.test-support';
import { act, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { vi, type Mock } from 'vitest';
import { hold } from './member-import-sealed';
import { MemberImportSession } from './member-import-session';

export function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Answers a pending request and lets React finish the update. */
export const settle = (request: ReturnType<typeof deferred>, value: unknown) =>
  act(async () => {
    request.resolve(value);
    await Promise.resolve();
  });

/** Explicit page event covering the collapse a focus event no longer causes. */
export async function pageList(list: Mock, page: () => void, answer?: unknown) {
  if (answer) list.mockResolvedValueOnce(answer);
  const before = list.mock.calls.length;
  await act(async () => {
    page();
    await Promise.resolve();
  });
  await waitFor(() => {
    if (list.mock.calls.length === before) throw new Error('no list read was started');
  });
  await act(async () => {
    // The screen handles a rejected list; the test observes its resulting card.
    await Promise.resolve(list.mock.results.at(-1)?.value).catch(() => undefined);
  });
}

export function resetImportScreen(kind: Parameters<typeof hold>[0], mocks: Record<string, Mock>) {
  // Every test is a new tab.
  hold(kind, null, null);
  for (const mock of Object.values(mocks)) mock.mockReset();
  // jsdom has no layout, so it cannot scroll.
  Element.prototype.scrollIntoView = vi.fn();
}

/** The page gives the next signed-in person a fresh screen after a shell refresh. */
export function PersonalImportScreen({
  first,
  next,
  refreshShell,
  children,
}: Readonly<{
  first: string;
  next: string;
  refreshShell: Mock;
  children: (person: string) => ReactNode;
}>) {
  const [person, setPerson] = useState(first);
  useEffect(() => {
    refreshShell.mockImplementation(() => setPerson(next));
  }, [next, refreshShell]);
  return (
    <NextIntlClientProvider locale="en" timeZone="Europe/Skopje" messages={messages}>
      <MemberImportSession>{children(person)}</MemberImportSession>
    </NextIntlClientProvider>
  );
}

export function guardedScreen(person: typeof staff, children: ReactNode) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={common}>
        <AccountTabGuard viewer={accountTabViewer(person)} landing="/en">
          {children}
        </AccountTabGuard>
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}
