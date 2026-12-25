import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MEMBER_CLAIM_DETAIL_SECTION_IDS,
  MemberClaimDetailHeader,
} from './MemberClaimDetailHeader';

const hoisted = vi.hoisted(() => ({
  claimEvidenceUploadDialogMock: vi.fn(
    ({ claimId, trigger }: { claimId: string; trigger: React.ReactNode }) => (
      <div data-testid="claim-evidence-upload-dialog" data-claim-id={claimId}>
        {trigger}
      </div>
    )
  ),
}));

vi.mock('./ClaimEvidenceUploadDialog', () => ({
  ClaimEvidenceUploadDialog: (props: unknown) =>
    hoisted.claimEvidenceUploadDialogMock(props as never),
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href?.toString()} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const translations: Record<string, string> = {
      backToCases: 'Back to your cases',
      backToWorkspace: 'Back to member workspace',
      caseLabel: 'Case',
      sectionNavigation: 'Case sections',
      progress: 'Progress',
      evidence: 'Evidence',
      history: 'History',
      messages: 'Messages',
      referenceLabel: 'Reference',
      statusLabel: 'Status',
    };

    return translations[key] ?? key;
  },
}));

describe('MemberClaimDetailHeader', () => {
  beforeEach(() => {
    hoisted.claimEvidenceUploadDialogMock.mockClear();
  });

  it('keeps case identity, actions, and section destinations together', async () => {
    const user = userEvent.setup();
    const onMessage = vi.fn();
    const claimId = 'case-with-a-very-long-reference-123456789';
    const reference = 'KS-2026-000123';
    const uploadAction = {
      id: 'upload',
      label: 'Upload evidence',
      variant: 'default' as const,
    };
    const messageAction = {
      id: 'message',
      label: 'Send message',
      variant: 'outline' as const,
      onClick: onMessage,
    };

    render(
      <MemberClaimDetailHeader
        claimId={claimId}
        reference={reference}
        turn={{ label: 'Your turn', tone: 'turn' }}
        nextStep={<p>Next step</p>}
        requestId="request-1"
        localizedStatusLabel="Evaluation"
        secondaryActions={[messageAction]}
        title="Delayed flight"
        uploadAction={uploadAction}
      />
    );

    const casesLink = screen.getByRole('link', { name: 'Back to your cases' });
    expect(casesLink).toHaveAttribute('href', '/member/claims');
    expect(casesLink.getAttribute('href')).not.toMatch(/[?#]|\/\/|^https?:/);
    expect(within(casesLink).getByTestId('member-claim-back-icon')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    const backLink = screen.getByRole('link', { name: 'Back to member workspace' });
    expect(backLink).toHaveAttribute('href', '/member');
    expect(within(backLink).queryByTestId('member-claim-back-icon')).toBeNull();
    const returnLinks = casesLink.parentElement;
    expect(returnLinks).toBe(backLink.parentElement);
    expect(returnLinks?.closest('header')).toContainElement(
      screen.getByRole('heading', { level: 1, name: 'Delayed flight' })
    );
    expect(returnLinks?.firstElementChild).toBe(casesLink);
    // The member reads the case number of the office, never the internal id.
    expect(screen.getByTestId('member-claim-reference')).toHaveTextContent(reference);
    expect(screen.queryByText(claimId)).not.toBeInTheDocument();
    expect(screen.getByText('Status').nextElementSibling).toBe(
      screen.getByTestId('ops-status-badge')
    );
    expect(screen.getByTestId('member-claim-turn')).toHaveTextContent('Your turn');
    expect(screen.getByTestId('member-claim-turn')).toHaveAttribute('data-tone', 'turn');
    const upload = screen.getByRole('button', { name: 'Upload evidence' });
    const message = screen.getByRole('button', { name: 'Send message' });
    expect(upload).toHaveClass('min-h-11');
    expect(message).toHaveClass('min-h-11');
    // The step stands before the action that answers it.
    expect(
      screen.getByText('Next step').compareDocumentPosition(upload) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const head = screen.getByTestId('member-claim-head');
    expect(head).toContainElement(backLink);
    expect(head).toContainElement(screen.getByRole('navigation', { name: 'Case sections' }));
    expect(screen.getByTestId('ops-status-badge').textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Evaluation'
    );

    const navigation = screen.getByRole('navigation', { name: 'Case sections' });
    const sectionLinks = within(navigation).getAllByRole('link');
    const expectedSectionLinks = [
      ['Progress', '#member-claim-detail-progress'],
      ['Messages', '#member-claim-detail-messaging'],
      ['Evidence', '#member-claim-detail-evidence'],
      ['History', '#member-claim-detail-history'],
    ] as const;
    expect(sectionLinks).toHaveLength(expectedSectionLinks.length);
    expectedSectionLinks.forEach(([accessibleName, href], index) => {
      expect(sectionLinks[index]).toHaveAccessibleName(accessibleName);
      expect(sectionLinks[index]).toHaveAttribute('href', href);
    });
    expect(Object.isFrozen(MEMBER_CLAIM_DETAIL_SECTION_IDS)).toBe(true);

    expect(screen.getByTestId('claim-evidence-upload-dialog')).toHaveAttribute(
      'data-claim-id',
      claimId
    );
    expect(hoisted.claimEvidenceUploadDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({ claimId, informationRequestId: 'request-1' })
    );
    expect(screen.getByTestId('member-claim-upload-icon')).toHaveAttribute('aria-hidden', 'true');

    const messageButton = screen.getByRole('button', { name: 'Send message' });
    expect(messageButton).toBeEnabled();
    await user.click(messageButton);
    expect(onMessage).toHaveBeenCalledTimes(1);
  });

  it('shows no reference for a case without a number', () => {
    render(
      <MemberClaimDetailHeader
        claimId="internal-id"
        reference={null}
        turn={{ label: 'Closed', tone: 'done' }}
        nextStep={null}
        localizedStatusLabel="Resolved"
        secondaryActions={[]}
        title="Delayed flight"
      />
    );
    expect(screen.queryByText('Reference')).not.toBeInTheDocument();
    expect(screen.queryByText('internal-id')).not.toBeInTheDocument();
    expect(screen.queryByTestId('claim-evidence-upload-dialog')).not.toBeInTheDocument();
  });
});
