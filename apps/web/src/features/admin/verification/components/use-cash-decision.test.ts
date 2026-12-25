import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { verifyCashSchema } from '../server/schemas';
import { resetCashDecisionsForTest, useCashDecision } from './use-cash-decision';

const mocks = vi.hoisted(() => ({
  submit: vi.fn(),
  refresh: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  success: vi.fn(),
}));
vi.mock('../actions/verification', () => ({ verifyCashAttemptAction: mocks.submit }));
vi.mock('sonner', () => ({ toast: mocks }));
vi.mock('next-intl', () => ({ useLocale: () => 'sq' }));
const version = '2026-01-02 00:00:00.123456';
const edited = '2026-01-02 00:00:00.123457';
const t = (key: string, values?: Record<string, string>) =>
  values ? `${key} ${values.date}` : key;
const hook = () => renderHook(() => useCashDecision(t, mocks.refresh)).result.current;
beforeEach(() => {
  vi.resetAllMocks();
  resetCashDecisionsForTest();
});

it('submits a valid needs-info key on HTTP tenant origins without randomUUID', async ({
  onTestFinished,
}) => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  mocks.submit.mockResolvedValue({ success: true, data: { status: 'needs_info' } });
  expect(await hook()('id', version, 'needs_info', 'Clarify receipt')).toBe(true);
  expect(mocks.submit).toHaveBeenCalledOnce();
  const intent = verifyCashSchema.parse(mocks.submit.mock.calls[0][0]);
  expect(intent.key).toBeDefined();
});

it('retries the exact uncertain intent for the version that was reviewed', async () => {
  const submit = hook();
  mocks.submit
    .mockRejectedValueOnce(new Error('lost'))
    .mockResolvedValueOnce({ success: true, data: { replay: true, status: 'pending' } });
  expect(await submit('id', version, 'needs_info', ' exact ')).toBe(false);
  expect(mocks.error).toHaveBeenCalledExactlyOnceWith('toasts.unconfirmed');
  expect(await submit('id', version, 'needs_info', ' exact ')).toBe(true);
  const [a, b] = mocks.submit.mock.calls;
  expect(a[0]).toEqual({
    attemptId: 'id',
    observedVersion: version,
    decision: 'needs_info',
    key: expect.stringMatching(/^[a-f0-9-]{36}$/),
    note: ' exact ',
  });
  expect(b).toEqual(a);
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
});
it('sends the same note about a newer version as a new request, never as the old one', async () => {
  const submit = hook();
  mocks.submit
    .mockRejectedValueOnce(new Error('lost'))
    .mockResolvedValueOnce({ success: true, data: { status: 'needs_info' } });
  await submit('id', version, 'needs_info', 'same note');
  expect(await submit('id', edited, 'needs_info', 'same note')).toBe(true);
  const [[first], [second]] = mocks.submit.mock.calls;
  expect(second).toMatchObject({ observedVersion: edited, note: 'same note' });
  expect(second.key).toMatch(/^[a-f0-9-]{36}$/);
  expect(second.key).not.toBe(first.key);
});
it('knows an unanswered request from every surface, so another note sends nothing', async () => {
  const [queue, drawer] = [hook(), hook()];
  mocks.submit.mockRejectedValueOnce(new Error('lost'));
  await queue('id', version, 'needs_info', 'from the queue');
  expect(await drawer('id', version, 'needs_info', 'from the drawer')).toBe(false);
  expect(mocks.submit).toHaveBeenCalledOnce();
  expect(mocks.refresh).toHaveBeenCalledOnce();
  expect(mocks.error).toHaveBeenLastCalledWith('toasts.error');

  // Back to the first note on the unchanged version: the same request, so it cannot count twice.
  mocks.submit.mockResolvedValue({ success: true, data: { replay: true, status: 'needs_info' } });
  expect(await drawer('id', version, 'needs_info', 'from the queue')).toBe(true);
  expect(mocks.submit.mock.calls[1]).toEqual(mocks.submit.mock.calls[0]);
});
it('refuses a second request for one payment while the first is on its way', async () => {
  const [queue, drawer] = [hook(), hook()];
  let finish!: (answer: unknown) => void;
  mocks.submit.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
  const first = queue('id', version, 'approve');
  expect(await drawer('id', version, 'reject', 'x')).toBe(false);
  finish({ success: true, data: {} });
  expect(await first).toBe(true);
  expect(mocks.submit).toHaveBeenCalledOnce();
});
it('requires a refresh for an edited uncertain request and after a definite conflict', async () => {
  const submit = hook();
  mocks.submit
    .mockResolvedValueOnce({ success: false, code: 'INTERNAL_SERVER_ERROR' })
    .mockResolvedValueOnce({ success: false, code: 'CONFLICT' });
  await submit('id', version, 'needs_info', 'a');
  await submit('id', version, 'needs_info', 'b');
  expect(mocks.submit).toHaveBeenCalledTimes(1);
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
  await submit('id', edited, 'needs_info', 'b');
  expect(mocks.submit.mock.calls[1][0].key).not.toBe(mocks.submit.mock.calls[0][0].key);
  expect(mocks.refresh).toHaveBeenCalledTimes(2);
});
it.each([
  [{ fulfillment: 'pending', reason: 'member_email_conflict' }, 'approve_fulfillment_pending'],
  [{ invite: 'pending' }, 'approve_invite_pending'],
  [{ invite: 'skipped' }, 'approve_success'],
  [{ invite: 'sent' }, 'approve_success'],
] as const)('reads approval outcome %j from data', async (data, expected) => {
  mocks.submit.mockResolvedValue({ success: true, data });
  expect(await hook()('id', version, 'approve')).toBe(true);
  expect(mocks.submit.mock.calls[0][0]).not.toHaveProperty('key');
  expect(expected === 'approve_success' ? mocks.success : mocks.warning).toHaveBeenCalledWith(
    'toasts.' + expected
  );
});
it.each([
  ['sent', 'approve_success', 'success'],
  ['pending', 'approve_invite_pending', 'warning'],
] as const)(
  'names the last covered day of the new membership when the invite is %s',
  async (invite, key, kind) => {
    mocks.submit.mockResolvedValue({
      success: true,
      data: { status: 'succeeded', invite, lastCoveredDay: '2028-08-31' },
    });
    expect(await hook()('id', version, 'approve')).toBe(true);
    expect(mocks[kind]).toHaveBeenCalledExactlyOnceWith(`toasts.${key}`, {
      description: 'toasts.membership_last_day 31.08.2028',
    });
  }
);
it('confirms a repeated approval without a day when the membership has no end', async () => {
  mocks.submit.mockResolvedValue({ success: true, data: { status: 'succeeded' } });
  expect(await hook()('id', version, 'approve')).toBe(true);
  expect(mocks.success).toHaveBeenCalledExactlyOnceWith('toasts.approve_success');
  expect(mocks.warning).not.toHaveBeenCalled();
});
it('confirms the approval and says that the last covered day could not be read', async () => {
  mocks.submit.mockResolvedValue({
    success: true,
    data: { status: 'succeeded', lastCoveredDayRead: 'failed' },
  });
  expect(await hook()('id', version, 'approve')).toBe(true);
  expect(mocks.warning).toHaveBeenCalledExactlyOnceWith('toasts.approve_success', {
    description: 'toasts.membership_last_day_unread',
  });
  expect(mocks.success).not.toHaveBeenCalled();
  expect(mocks.refresh).toHaveBeenCalledOnce();
});
it('shows the translated closed failure without reporting success', async () => {
  mocks.submit.mockResolvedValue({ success: false, code: 'CLOSED', error: 'localized' });
  expect(await hook()('id', version, 'approve')).toBe(false);
  expect(mocks.error).toHaveBeenCalledWith('localized');
  expect(mocks.success).not.toHaveBeenCalled();
});
