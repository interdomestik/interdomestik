import { disarmAccountTabUnloadWarning } from '@/lib/account-tab-browser';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import {
  fetchViewer,
  htmlResponse,
  marker,
  otherMember,
  response,
  staff,
} from '@/components/shell/account-tab-guard.test-support';
import { expect, it } from 'vitest';
import { askSamePerson } from './member-import-ask';

it.each([
  ['same', () => response(staff)],
  ['other', () => response(otherMember)],
  ['other', () => htmlResponse('<div data-viewer=""></div>')],
  ['other', () => Response.redirect('http://localhost/login')],
  ['unconfirmed', () => htmlResponse('', 503)],
  ['unconfirmed', () => htmlResponse('', 429)],
  ['unconfirmed', () => htmlResponse('<div data-viewer="a"></div>')],
  ['unconfirmed', () => htmlResponse('<p>Missing viewer</p>')],
  ['unconfirmed', () => htmlResponse('<i data-viewer=""></i><b data-viewer=""></b>')],
  ['unconfirmed', () => new Response('<i data-viewer=""></i>')],
] as const)('classifies %s for fixture %#', async (result, reply) => {
  marker(staff);
  fetchViewer.mockResolvedValueOnce(reply());
  const { signal } = new AbortController();
  await expect(
    askSamePerson({ expected: accountTabViewer(staff), alive: () => true, signal })
  ).resolves.toBe(result);
  expect(fetchViewer).toHaveBeenCalledWith('/account-tab', {
    cache: 'no-store',
    redirect: 'manual',
    signal: expect.any(AbortSignal),
  });
});

it.each([
  ['marker leaving abort', 'stale'],
  ['marker abort leaving', 'stale'],
  ['leaving marker abort', 'stale'],
  ['leaving abort marker', 'stale'],
  ['abort marker leaving', 'stale'],
  ['abort leaving marker', 'stale'],
  ['marker leaving', 'unconfirmed'],
  ['leaving marker', 'unconfirmed'],
  ['marker', 'unconfirmed'],
  ['leaving', 'unconfirmed'],
  ['closed', 'stale'],
  ['rejected', 'unconfirmed'],
] as const)('settles %s in the opening that asked', async (order, result) => {
  marker(staff);
  const controller = new AbortController();
  let alive = true;
  let answer!: (reply: Response) => void;
  let reject!: (error: Error) => void;
  fetchViewer.mockReturnValueOnce(
    new Promise<Response>((resolve, fail) => {
      answer = resolve;
      reject = fail;
    })
  );
  const pending = askSamePerson({
    expected: accountTabViewer(staff),
    alive: () => alive,
    signal: controller.signal,
  });
  const changes: Record<string, () => void> = {
    marker: () => marker(otherMember),
    leaving: disarmAccountTabUnloadWarning,
    abort: () => controller.abort(),
    closed: () => {
      alive = false;
    },
    rejected: () => reject(new Error('offline')),
  };
  for (const change of order.split(' ')) changes[change]();
  answer(response(staff));
  await expect(pending).resolves.toBe(result);
});
