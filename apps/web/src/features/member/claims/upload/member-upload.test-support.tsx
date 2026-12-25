import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, vi } from 'vitest';
vi.unmock('next-intl');
import claims from '@/messages/sq/claims.json';
import evidence from '@/messages/sq/evidence.json';
import type { MemberUploadRequestState } from './member-upload-steps';

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  ended: vi.fn(),
  generate: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  storage: vi.fn(),
}));
vi.mock('@/features/member/claims/actions', () => ({
  confirmUpload: mocks.confirm,
  generateUploadUrl: mocks.generate,
}));
vi.mock('@/features/member/session-ended', () => ({ sessionHasEnded: mocks.ended }));
vi.mock('@interdomestik/database/client', () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: mocks.storage }) } }),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }),
}));

const { MemberUploadSteps } = await import('./member-upload-steps');

export const copy = claims.claims.memberCase.upload;
export const pdf = () => new File(['%PDF-1.4'], 'preventivi.pdf', { type: 'application/pdf' });
export const open: MemberUploadRequestState = {
  kind: 'open',
  request: {
    requestId: 'request-1',
    requestedInformation: 'Preventivi i servisit',
    explanationForMember: 'Na duhet për krahasim.',
    dueAt: '2096-12-29T11:00:00.000Z',
  },
};

const noRequest: MemberUploadRequestState = { kind: 'none' };

export function element(request: MemberUploadRequestState = noRequest) {
  return (
    <NextIntlClientProvider locale="sq" messages={{ ...claims, ...evidence }}>
      <MemberUploadSteps
        caseHref="/member/claims/claim-1"
        caseTitle="Dëm në parking"
        claimId="claim-1"
        request={request}
      />
    </NextIntlClientProvider>
  );
}
export const page = (request?: MemberUploadRequestState) => render(element(request));
export const fileField = () => screen.getByLabelText(copy.file, { exact: true });
export const button = (name: string) => screen.getByRole('button', { name });

export async function toCheck(file = pdf()) {
  const user = userEvent.setup();
  await user.upload(fileField(), file);
  await user.click(button(copy.check));
  return user;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.generate.mockResolvedValue({
    success: true,
    bucket: 'evidence',
    path: 'tenant/claim-1/document-1',
    token: 'token',
    intentToken: 'intent',
    id: 'document-1',
  });
  mocks.storage.mockResolvedValue({ error: null });
  mocks.confirm.mockResolvedValue({ success: true });
  mocks.ended.mockResolvedValue(false);
});

export { mocks };
