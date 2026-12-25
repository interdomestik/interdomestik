import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.unmock('next-intl');
import memberCase from '@/messages/mk/claims.json';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  ended: vi.fn(),
  latest: vi.fn(),
  replace: vi.fn(),
}));
vi.mock('@/actions/support-handoffs/create', () => ({ createMemberSupportHandoff: mocks.create }));
vi.mock('@/actions/support-handoffs/receipt', () => ({
  getLatestMemberSupportHandoff: mocks.latest,
}));
vi.mock('@/features/member/session-ended', () => ({ sessionHasEnded: mocks.ended }));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ replace: mocks.replace }) }));

import { MemberSupportHandoffForm } from './_support-handoff-form';

const copy = memberCase.claims.memberCase.help;
const claims = [{ claimNumber: 'CLM-1', id: 'claim-1', title: 'Claim one' }];
const stored = {
  handoffId: 'handoff-new',
  subject: 'Offer sensor',
  message: 'Is the sensor missing?',
  createdAt: '2026-12-24T10:20:00.000Z',
  answered: false,
};
const receivedHref = '/member/help?support=created&handoffId=handoff-new';

function form(before: string | null = 'handoff-old', claimId: string | null = null, known = true) {
  render(
    <NextIntlClientProvider locale="mk" messages={memberCase}>
      <MemberSupportHandoffForm
        claimOptions={claims}
        latestHandoffId={known ? before : undefined}
        memberId="member-1"
        openedAt="2026-12-24T10:00:00.000Z"
        selectedClaimId={claimId}
        sourceClaimId={claimId}
      />
    </NextIntlClientProvider>
  );
}
const field = (name: string) => screen.getByTestId(`member-support-handoff-${name}`);
async function write(message = ' Is the sensor missing? ') {
  const user = userEvent.setup();
  await user.type(field('subject'), 'Offer  sensor');
  await user.type(field('message'), message);
  await user.click(field('submit'));
  return user;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.create.mockResolvedValue({ success: true, data: { id: 'handoff-new' } });
  mocks.ended.mockResolvedValue(false);
});

describe('MemberSupportHandoffForm', () => {
  it('renders tenant-safe submission fields without ownership inputs', () => {
    form(null, 'claim-1');
    expect(field('subject')).toHaveAttribute('name', 'subject');
    expect(field('message')).toHaveAttribute('name', 'message');
    expect(field('claim')).toHaveValue('claim-1');
    expect(document.querySelector('input[name="sourceClaimId"]')).toHaveValue('claim-1');
    expect(document.querySelector('[name="tenantId"],[name="memberId"]')).toBeNull();
  });

  it('opens the confirmation of the stored message after the answer', async () => {
    form();
    await write();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(receivedHref));
  });

  it('sends once for a double click', async () => {
    form();
    const user = userEvent.setup();
    await user.type(field('subject'), 'Offer');
    await user.type(field('message'), 'Is the sensor missing?');
    act(() => {
      field('submit').click();
      field('submit').click();
    });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it('asks for more text before anything is sent', async () => {
    form();
    await write('Hi');
    expect(screen.getByRole('alert')).toHaveTextContent(copy.tooShort);
    expect(field('message')).toHaveFocus();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each([
    ['VALIDATION_ERROR', 'refused'],
    ['UNAUTHORIZED', 'signedOut'],
  ] as const)('keeps the text after the answer %s', async (code, notice) => {
    mocks.create.mockResolvedValueOnce({ success: false, error: code, code });
    form();
    const user = await write();
    expect(await screen.findByTestId(`member-support-handoff-${notice}`)).toHaveTextContent(
      copy[notice]
    );
    expect(field('message')).toHaveValue(' Is the sensor missing? ');
    await user.click(screen.getByRole('button', { name: copy.retry }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
  });

  it('sends exactly the fields of the page, with the case it came from', async () => {
    form(null, 'claim-1');
    await write();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(mocks.create).toHaveBeenCalledWith({
      claimId: 'claim-1',
      contactPreference: 'staff_reply',
      message: ' Is the sensor missing? ',
      source: 'member_claim_detail',
      sourceClaimId: 'claim-1',
      subject: 'Offer  sensor',
      writtenAs: 'member-1',
    });
  });

  it('does not read a fault of the server as a refusal: it may have saved the message', async () => {
    mocks.create.mockResolvedValueOnce({
      success: false,
      error: 'Internal Server Error',
      code: 'INTERNAL_SERVER_ERROR',
    });
    form();
    await write();
    expect(await screen.findByTestId('member-support-handoff-unknown')).toBeVisible();
    expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
  });

  describe('after a lost answer', () => {
    beforeEach(() => mocks.create.mockRejectedValueOnce(new TypeError('Failed to fetch')));

    it('offers no second sending before the office was asked, and finds the message', async () => {
      mocks.latest.mockResolvedValue({
        success: true,
        data: { readFor: 'member-1', receipt: stored },
      });
      form();
      const user = await write();
      expect(await screen.findByTestId('member-support-handoff-unknown')).toHaveTextContent(
        copy.unknown
      );
      expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
      expect(field('message')).toHaveValue(' Is the sensor missing? ');
      await user.click(field('check'));
      await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(receivedHref));
      expect(mocks.create).toHaveBeenCalledOnce();
    });

    it.each([
      ['nothing', null],
      ['an older message with the same words', { ...stored, handoffId: 'handoff-old' }],
      ['another message', { ...stored, message: 'Something else entirely' }],
    ])('lets the member send again when the office has %s', async (_name, receipt) => {
      mocks.latest.mockResolvedValue({ success: true, data: { readFor: 'member-1', receipt } });
      form();
      const user = await write();
      await user.click(await screen.findByTestId('member-support-handoff-check'));
      expect(await screen.findByTestId('member-support-handoff-notArrived')).toHaveTextContent(
        copy.notArrived
      );
      expect(mocks.replace).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: copy.retry }));
      await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    });

    it.each([
      ['2026-12-20T09:00:00.000Z', 'notArrived'],
      ['2026-12-24T10:20:00.000Z', 'received'],
    ])('knows the message by its stored time %s when the page knew none', async (at, outcome) => {
      const receipt = { ...stored, createdAt: at };
      mocks.latest.mockResolvedValue({ success: true, data: { readFor: 'member-1', receipt } });
      form(null, null, false);
      const user = await write();
      await user.click(await screen.findByTestId('member-support-handoff-check'));
      if (outcome === 'received') {
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(receivedHref));
      } else {
        expect(await screen.findByTestId('member-support-handoff-notArrived')).toBeVisible();
        expect(mocks.replace).not.toHaveBeenCalled();
      }
    });

    it('takes nothing from the messages of another account', async () => {
      mocks.latest.mockResolvedValue({
        success: true,
        data: { readFor: 'member-2', receipt: null },
      });
      form();
      const user = await write();
      await user.click(await screen.findByTestId('member-support-handoff-check'));
      await waitFor(() => expect(mocks.latest).toHaveBeenCalledOnce());
      expect(await screen.findByTestId('member-support-handoff-check')).toBeEnabled();
      expect(screen.getByTestId('member-support-handoff-unknown')).toBeVisible();
      expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
    });

    it.each(['an answer', 'no answer'])(
      'offers the sign-in and no second sending when the check has no session (%s)',
      async kind => {
        if (kind === 'an answer') {
          mocks.latest.mockResolvedValue({ success: false, error: 'x', code: 'UNAUTHORIZED' });
        } else mocks.latest.mockRejectedValue(new TypeError('Failed to fetch'));
        form();
        const user = await write();
        await screen.findByTestId('member-support-handoff-check');
        mocks.ended.mockResolvedValue(true);
        await user.click(field('check'));
        expect(await screen.findByRole('link', { name: copy.signIn })).toBeVisible();
        expect(screen.getByRole('alert')).toHaveTextContent(copy.unknown);
        expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
      }
    );

    it('names the end of the session when that is why no answer came', async () => {
      mocks.ended.mockResolvedValue(true);
      form();
      await write();
      expect(await screen.findByTestId('member-support-handoff-signedOut')).toBeVisible();
      expect(field('message')).toHaveValue(' Is the sensor missing? ');
    });

    it('still does not know when the check has no answer either', async () => {
      mocks.latest.mockRejectedValue(new TypeError('Failed to fetch'));
      form();
      const user = await write();
      await user.click(await screen.findByTestId('member-support-handoff-check'));
      await waitFor(() => expect(mocks.latest).toHaveBeenCalledOnce());
      expect(await screen.findByTestId('member-support-handoff-unknown')).toBeVisible();
      expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
    });
  });
});
