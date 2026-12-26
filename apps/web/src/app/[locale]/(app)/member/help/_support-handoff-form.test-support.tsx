import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, vi } from 'vitest';
vi.unmock('next-intl');
import memberCase from '@/messages/mk/claims.json';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  ended: vi.fn(),
  ofDraft: vi.fn(),
  replace: vi.fn(),
}));
vi.mock('@/actions/support-handoffs/create', () => ({ createMemberSupportHandoff: mocks.create }));
vi.mock('@/actions/support-handoffs/receipt', () => ({
  getMemberSupportHandoffOfDraft: mocks.ofDraft,
}));
vi.mock('@/features/member/session-ended', () => ({ sessionHasEnded: mocks.ended }));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ replace: mocks.replace }) }));

const { MemberSupportHandoffForm } = await import('./_support-handoff-form');

export const copy = memberCase.claims.memberCase.help;
const claims = [{ claimNumber: 'CLM-1', id: 'claim-1', title: 'Claim one' }];
const stored = {
  handoffId: 'handoff-new',
  subject: 'Offer sensor',
  message: 'Is the sensor missing?',
  createdAt: '2026-12-24T10:20:00.000Z',
  answered: false,
  closed: false,
};
export const found = { success: true, data: { readFor: 'member-1', receipt: stored } };
export const nothing = { success: true, data: { readFor: 'member-1', receipt: null } };
export const receivedHref = '/member/help?support=created&handoffId=handoff-new';

type Page = { memberId?: string; claimId?: string | null };
export const element = ({ memberId = 'member-1', claimId = null }: Page = {}) => (
  <NextIntlClientProvider locale="mk" messages={memberCase}>
    <MemberSupportHandoffForm
      claimOptions={claims}
      memberId={memberId}
      selectedClaimId={claimId}
      sourceClaimId={claimId}
    />
  </NextIntlClientProvider>
);
export const form = (page?: Page) => render(element(page));
export const draftOf = (call: number) =>
  mocks.create.mock.calls[call]![0] as { operationId: string };
export const field = (name: string) => screen.getByTestId(`member-support-handoff-${name}`);
export async function write(message = ' Is the sensor missing? ') {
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

export { mocks };
