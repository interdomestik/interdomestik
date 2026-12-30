import { render, screen, within } from '@testing-library/react';
import { CaseDocumentLink } from './member-case-hero';
import { describe, expect, it, vi } from 'vitest';
import {
  MEMBER_CLAIM_DETAIL_SECTION_IDS,
  MemberClaimDetailHeader,
} from './MemberClaimDetailHeader';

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
      'case.addDocument': 'Add document',
    };

    return translations[key] ?? key;
  },
}));

describe('MemberClaimDetailHeader', () => {
  it('keeps case identity, actions, and section destinations together', async () => {
    const claimId = 'case-with-a-very-long-reference-123456789';

    render(
      <MemberClaimDetailHeader
        phase={<p>Your turn</p>}
        nextStep={
          <>
            <p>Next step</p>
            <CaseDocumentLink claimId={claimId} requestId="request-1" />
          </>
        }
        title="Delayed flight"
      />
    );

    const casesLink = screen.getByRole('link', { name: 'Back to your cases' });
    expect(casesLink).toHaveAttribute('href', '/member/claims');
    expect(casesLink.getAttribute('href')).not.toMatch(/[?#]|\/\/|^https?:/);
    expect(within(casesLink).getByTestId('member-claim-back-icon')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    const returnLinks = casesLink.parentElement;
    expect(returnLinks?.closest('header')).toContainElement(
      screen.getByRole('heading', { level: 1, name: 'Delayed flight' })
    );
    expect(returnLinks?.firstElementChild).toBe(casesLink);
    // The member reads the case number of the office, never the internal id.
    expect(screen.queryByTestId('member-claim-reference')).not.toBeInTheDocument();
    expect(screen.queryByText(claimId)).not.toBeInTheDocument();
    expect(screen.queryByText('Status')).not.toBeInTheDocument();
    expect(screen.getByTestId('member-claim-head')).toContainElement(screen.getByText('Your turn'));
    // MemberClaimDetailOpsPage supplies the hero in this slot. The hero owns the upload.
    const upload = screen.getByRole('link', { name: 'Add document' });
    expect(upload).toHaveClass('min-h-11');
    // The step stands before the action that answers it.
    expect(
      screen.getByText('Next step').compareDocumentPosition(upload) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const head = screen.getByTestId('member-claim-head');
    expect(head).toContainElement(casesLink);
    expect(head).toContainElement(screen.getByRole('navigation', { name: 'Case sections' }));
    const navigation = screen.getByRole('navigation', { name: 'Case sections' });
    const sectionLinks = within(navigation).getAllByRole('link');
    const expectedSectionLinks = [
      ['History', '#member-claim-detail-history'],
      ['Progress', '#member-claim-detail-progress'],
      ['Messages', '#member-claim-detail-messaging'],
      ['Evidence', '#member-claim-detail-evidence'],
    ] as const;
    expect(sectionLinks).toHaveLength(expectedSectionLinks.length);
    expectedSectionLinks.forEach(([accessibleName, href], index) => {
      expect(sectionLinks[index]).toHaveAccessibleName(accessibleName);
      expect(sectionLinks[index]).toHaveAttribute('href', href);
    });
    expect(Object.isFrozen(MEMBER_CLAIM_DETAIL_SECTION_IDS)).toBe(true);

    // The way to the upload keeps the case and the request that the document answers.
    expect(upload).toHaveAttribute('href', `/member/claims/${claimId}/upload?request=request-1`);
    expect(screen.getByTestId('member-claim-upload-icon')).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows no reference for a case without a number', () => {
    render(<MemberClaimDetailHeader phase={null} nextStep={null} title="Delayed flight" />);
    expect(screen.queryByText('Reference')).not.toBeInTheDocument();
    expect(screen.queryByText('internal-id')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add document' })).not.toBeInTheDocument();
  });
});
