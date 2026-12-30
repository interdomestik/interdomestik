import {
  ACCOUNT_TAB_MARKER,
  disarmAccountTabUnloadWarning,
  writeAccountTabMarker,
} from '@/lib/account-tab-browser';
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
import { deferred } from './member-import-screen.test-support';

// Before, after, then the results for same, other and no server answer, in that order.
const transitions = [
  ['empty', 'empty', 'same', 'other', 'unconfirmed'],
  ['empty', 'old', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['empty', 'signed out', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['empty', 'expected', 'same', 'other', 'unconfirmed'],
  ['old', 'empty', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['old', 'old', 'same', 'other', 'unconfirmed'],
  ['old', 'signed out', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['old', 'expected', 'same', 'other', 'unconfirmed'],
  ['signed out', 'empty', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['signed out', 'old', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['signed out', 'signed out', 'same', 'other', 'unconfirmed'],
  ['signed out', 'expected', 'same', 'other', 'unconfirmed'],
  ['expected', 'empty', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['expected', 'old', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['expected', 'signed out', 'unconfirmed', 'unconfirmed', 'unconfirmed'],
  ['expected', 'expected', 'same', 'other', 'unconfirmed'],
] as const;

const replies = {
  same: () => response(staff),
  other: () => response(otherMember),
  none: () => htmlResponse('', 503),
};
const rows = transitions.flatMap(([before, after, same, other, none]) => [
  { before, after, server: 'same' as const, result: same },
  { before, after, server: 'other' as const, result: other },
  { before, after, server: 'none' as const, result: none },
]);

it.each(rows)('$before → $after with $server from the server yields $result', async row => {
  const expected = accountTabViewer(staff);
  const values = {
    empty: null,
    old: accountTabViewer(otherMember),
    'signed out': 'out:fixture',
    expected,
  };
  const setMarker = (key: keyof typeof values) => {
    const value = values[key];
    if (value === null) window.localStorage.removeItem(ACCOUNT_TAB_MARKER);
    else writeAccountTabMarker(value);
  };
  setMarker(row.before);
  const answer = deferred();
  fetchViewer.mockReturnValueOnce(answer.promise);
  const { signal } = new AbortController();
  const pending = askSamePerson({ expected, alive: () => true, signal });
  setMarker(row.after);
  answer.resolve(replies[row.server]());
  await expect(pending).resolves.toBe(row.result);
});

it.each([
  ['same', () => response(staff)],
  ['other', () => response(otherMember)],
  ['other', () => htmlResponse('<div data-viewer=""></div>')],
  ['other', () => htmlResponse('<math data-viewer=""></math>')],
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
