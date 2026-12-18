import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MemberHeader } from './member-header';

vi.mock('@/i18n/routing', () => ({ Link: (props: ComponentProps<'a'>) => <a {...props} /> }));

const props = {
  locale: 'en',
  member: {
    id: 'member-1',
    name: 'Synthetic Member',
    email: 'synthetic.member@example.invalid',
    role: 'member',
    createdAt: '2026-01-01',
  },
  membership: { status: 'active', badgeClass: '' },
  t: (key: string) => key,
  tCommon: (key: string) => key,
} as unknown as ComponentProps<typeof MemberHeader>;

describe('MemberHeader back link', () => {
  it('falls back to the clients list when no destination is given', () => {
    render(<MemberHeader {...props} />);
    const back = screen.getByRole('link', { name: 'actions.back' });
    expect(back).toHaveAttribute('href', '/agent/clients');
    expect(back).toHaveAttribute('data-testid', 'agent-member-detail-back');
  });

  it('returns to My Members when the members route passes it', () => {
    render(<MemberHeader {...props} backHref="/agent/members" />);
    expect(screen.getByRole('link', { name: 'actions.back' })).toHaveAttribute(
      'href',
      '/agent/members'
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
