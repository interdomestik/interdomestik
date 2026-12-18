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
        localizedStatusLabel="Evaluation"
        secondaryActions={[messageAction]}
        status="evaluation"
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
    expect(screen.getByText('Case')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Delayed flight' })).toBeInTheDocument();
    expect(screen.getByText(claimId)).toBeInTheDocument();
    const reference = screen.getByText('Reference');
    expect(reference.tagName).toBe('DT');
    expect(reference.nextElementSibling).toHaveTextContent(claimId);
    const statusTerm = screen.getByText('Status');
    expect(statusTerm).toHaveClass('sr-only');
    expect(statusTerm.nextElementSibling).toBe(screen.getByTestId('ops-status-badge'));
    expect(screen.getByRole('heading', { level: 1, name: 'Delayed flight' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload evidence' })).toHaveClass('min-h-11');
    expect(screen.getByRole('button', { name: 'Upload evidence' })).not.toHaveClass(
      'text-foreground'
    );
    expect(screen.getByRole('button', { name: 'Send message' })).toHaveClass('text-foreground');
    expect(screen.getByRole('button', { name: 'Send message' })).not.toHaveClass('text-slate-900');
    expect(backLink.closest('div')).toHaveClass('bg-card');
    expect(backLink.closest('div')).toContainElement(
      screen.getByRole('navigation', { name: 'Case sections' })
    );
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
    expect(within(navigation).getByRole('link', { name: 'Messages' })).toHaveClass(
      'bg-primary',
      'min-h-14'
    );
    expect(Object.isFrozen(MEMBER_CLAIM_DETAIL_SECTION_IDS)).toBe(true);

    expect(screen.getByTestId('claim-evidence-upload-dialog')).toHaveAttribute(
      'data-claim-id',
      claimId
    );
    expect(hoisted.claimEvidenceUploadDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({ claimId })
    );
    expect(screen.getByTestId('member-claim-upload-icon')).toHaveAttribute('aria-hidden', 'true');

    const messageButton = screen.getByRole('button', { name: 'Send message' });
    expect(messageButton).toBeEnabled();
    await user.click(messageButton);
    expect(onMessage).toHaveBeenCalledTimes(1);
  });
});
