import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RightsContent } from './rights-content';

// Mock next-intl
vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string) => {
    if (namespace === 'dashboard.member_cta_pages.shared') {
      return key === 'secondary' ? 'Contact support' : `shared.${key}`;
    }
    const translations: Record<string, string> = {
      title: 'Your Consumer Rights',
      intro: 'Know your rights under the Law on Consumer Protection',
      'rights.safety.title': 'Right to Safety',
      'rights.safety.description':
        'Protection against products and services that are hazardous to life and health.',
      'rights.information.title': 'Right to Information',
      'rights.information.description': 'Access to clear, accurate, and truthful information.',
      'rights.redress.title': 'Right to Redress',
      'rights.redress.description': 'Compensation for faulty goods.',
      'rights.representation.title': 'Right to Representation',
      'rights.representation.description': 'The right to form and join consumer associations.',
      'rights.choice.title': 'Right to Choice',
      'rights.choice.description': 'The ability to choose from a range of products.',
      'rights.education.title': 'Right to Education',
      'rights.education.description': 'Access to programs and information.',
      cta: 'Start a Claim',
      'assistance.helpBody': 'Ju ndihmojmë të paraqitni një kërkesë.',
    };
    return translations[key] || key;
  },
}));

// Mock routing
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

describe('RightsContent', () => {
  it('renders the rights content correctly', () => {
    render(<RightsContent />);

    expect(screen.getByText('Your Consumer Rights')).toBeInTheDocument();
    expect(
      screen.getByText('Know your rights under the Law on Consumer Protection')
    ).toBeInTheDocument();
    expect(screen.getByText('Right to Safety')).toBeInTheDocument();
    expect(screen.getByText('Ju ndihmojmë të paraqitni një kërkesë.')).toBeInTheDocument();
    expect(screen.getByText('Right to Information')).toBeInTheDocument();
    expect(screen.getAllByText('Start a Claim')).toHaveLength(2); // Title and Button
  });

  it('links back to member support next to the claim start, without leaving the member area', () => {
    render(<RightsContent />);

    const claimLink = screen.getByRole('link', { name: 'Start a Claim' });
    const supportLink = screen.getByRole('link', { name: 'Contact support' });

    expect(claimLink).toHaveAttribute('href', '/member/claims/new');
    expect(supportLink).toHaveAttribute('href', '/member/help');
    expect(screen.getAllByRole('link')).toHaveLength(2);
    for (const link of screen.getAllByRole('link')) {
      expect(link.getAttribute('href')).toMatch(/^\/member\//);
    }
  });
});
