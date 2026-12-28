import messages from '@/messages/en/sponsors.json';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useEffect, useState } from 'react';
import { beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  review: vi.fn(),
  decide: vi.fn(),
  outcome: vi.fn(),
  refreshShell: vi.fn(),
}));
vi.mock('@/actions/member-import/review', () => ({
  listReviewableImports: mocks.list,
  reviewMemberImport: mocks.review,
  decideMemberImport: mocks.decide,
  getReviewOutcome: mocks.outcome,
}));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ refresh: mocks.refreshShell }) }));
// The real catalogue and formatter, so a missing key or a false sentence fails here.
vi.mock('next-intl', importActual => importActual());

import { hold } from '@/components/membership/member-import-sealed';
import { MemberImportSession } from '@/components/membership/member-import-session';
import { ImportTestAccount } from '@/components/membership/member-import-account.test-support';
import { MemberImportReview } from './MemberImportReview';

export const copy = messages.sponsors.memberImportReview;
export const shared = messages.sponsors.memberImportStaff;
export const reason = copy.reasons.duplicate;
export const own = { recorded: 'rejected', reason: 'duplicate' };
export const item = (listId = 'list-1', patch = {}) => ({
  listId,
  entity: 'entity-1',
  entityName: 'Entity',
  label: { kind: 'broker' },
  version: '1',
  rowCount: 2,
  submittedAt: '2026-12-20T09:00:00.000Z',
  verifiedAt: '2026-12-20T09:00:00.000Z',
  decidedAt: null,
  current: 'pending',
  own: null,
  ...patch,
});
export const past = (current = 'approved', receipt: unknown = null, listId = 'list-1') =>
  item(listId, { current, own: receipt, decidedAt: '2026-12-21T09:00:00.000Z' });
const success = (data: object) => ({ success: true, data: { viewer: 'viewer-1', ...data } });
export const lists = (pending: unknown[] = [item()], history: unknown[] = [], patch = {}) =>
  success({ assigned: true, pending, morePending: false, history, moreHistory: false, ...patch });
const evidence = (approval = 'ready') => ({
  approval,
  capacity: 25,
  rows: [
    { position: 1, kind: 'receipt', through: '2027-11-30' },
    { position: 2, kind: null, through: null },
  ],
});
export const pending = (approval?: string, patch = {}) =>
  success({
    status: 'pending',
    item: item(),
    evidence: evidence(approval),
    view: 'view-1',
    expiresAt: Date.now() + 600_000,
    ...patch,
  });
export const ready = (patch = {}) =>
  success({
    status: 'ready',
    item: item(),
    evidence: evidence(),
    key: 'key-1',
    intent: 'intent-1',
    proof: 'proof-1',
    expiresAt: Date.now() + 600_000,
    ...patch,
  });
export const recorded = (effect = 'rejected', current = effect, patch = {}) =>
  success({ status: 'recorded', listId: 'list-1', recorded: effect, current, ...patch });
export const decided = (shown = past()) => success({ status: 'decided', item: shown });
export const unknown = success({ status: 'unknown' });
export const failure = (code: string) => ({ success: false, error: 'x', code });
export function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
}

export type User = ReturnType<typeof userEvent.setup>;
export const screenOf = () => (
  <NextIntlClientProvider locale="en" timeZone="Europe/Skopje" messages={messages}>
    <ImportTestAccount>
      <MemberImportReview />
    </ImportTestAccount>
  </NextIntlClientProvider>
);
export const show = () => render(screenOf());
/**
 * The page keys the screen by the signed-in person, and its refresh gives another person a new
 * screen. Here `first` opened it, and a refresh finds `next` signed in.
 */
export function Personal({ first, next }: Readonly<{ first: string; next: string }>) {
  const [person, setPerson] = useState(first);
  useEffect(() => {
    mocks.refreshShell.mockImplementation(() => setPerson(next));
  }, [next]);
  return (
    <NextIntlClientProvider locale="en" timeZone="Europe/Skopje" messages={messages}>
      <MemberImportSession>
        <ImportTestAccount>
          <MemberImportReview key={person} />
        </ImportTestAccount>
      </MemberImportSession>
    </NextIntlClientProvider>
  );
}
export async function start(user = userEvent.setup()) {
  show();
  await screen.findByTestId('member-import-review');
  return user;
}
export async function open(answer: unknown = pending()) {
  mocks.review.mockResolvedValueOnce(answer);
  const user = await start();
  await user.click(screen.getByTestId('import-review-open'));
  await screen.findByTestId('import-review-detail');
  return user;
}
/** The dialog of a return with its reason chosen. */
export async function chooseReturn(user: User) {
  await user.click(screen.getByTestId('import-review-return'));
  await user.click(await screen.findByRole('radio', { name: reason }));
}
export async function confirm(user: User) {
  await user.click(screen.getByTestId('import-review-confirm'));
}
/** A decision whose answer was lost, up to the first recovery card. */
export async function lose() {
  const user = await open();
  await chooseReturn(user);
  mocks.decide.mockRejectedValueOnce(new Error('connection lost'));
  mocks.outcome.mockResolvedValue(unknown);
  await confirm(user);
  await screen.findByTestId('import-review-unknown');
  return user;
}
/** After `lose`: one outcome check without a result, then the renewal it offers. */
export async function renew(user: User, answer: unknown = ready({ proof: 'proof-2' })) {
  await user.click(screen.getByTestId('import-review-check-outcome'));
  await screen.findByTestId('import-review-stillUnknown');
  mocks.review.mockResolvedValueOnce(answer);
  await user.click(screen.getByTestId('import-review-renew'));
}

/** Answers a pending request and lets React finish the update. */
export const settle = (request: ReturnType<typeof deferred>, value: unknown) =>
  act(async () => {
    request.resolve(value);
    await Promise.resolve();
  });
/** The tab regains focus; resolves when the list read it starts has been answered. */
export async function resume(answer?: unknown) {
  if (answer) mocks.list.mockResolvedValueOnce(answer);
  const before = mocks.list.mock.calls.length;
  await act(async () => {
    globalThis.dispatchEvent(new Event('focus'));
    await Promise.resolve();
  });
  await waitFor(() => {
    if (mocks.list.mock.calls.length === before) throw new Error('no list read was started');
  });
  await act(async () => {
    await mocks.list.mock.results.at(-1)?.value;
  });
}

export function installScreenMocks() {
  beforeEach(() => {
    // Every test is a new tab.
    hold('review', null, null);
    for (const mock of Object.values(mocks)) mock.mockReset();
    // jsdom has no layout, so it cannot scroll.
    Element.prototype.scrollIntoView = vi.fn();
    mocks.list.mockResolvedValue(lists());
    mocks.review.mockResolvedValue(ready());
    mocks.decide.mockResolvedValue(recorded());
  });
}

export { mocks };
