import { state } from './role-shell.mocks.setup';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemberRoleShell } from './member-role-shell';

function bottomNavAt(pathname: string) {
  state.pathname = pathname;
  render(
    <MemberRoleShell
      user={{ id: 'member-1', role: 'member', name: 'Member', email: 'm@example.com' }}
    >
      <div />
    </MemberRoleShell>
  );
  const nav = screen.getByTestId('role-shell-bottom-nav');
  const current = within(nav)
    .getAllByRole('link')
    .filter(link => link.getAttribute('aria-current') === 'page')
    .map(link => link.getAttribute('href'));
  const more = within(nav).getByRole('button', { name: 'more' });
  return { current, moreActive: more.getAttribute('data-active') === 'true' };
}

// 1a n26: on inner member pages the phone bottom nav marks the section the page belongs to.
describe('member bottom nav active tab on inner pages', () => {
  beforeEach(() => {
    state.query = '';
  });

  it.each([
    ['/member', '/member'],
    ['/member/claims/claim-1', '/member/claims'],
    ['/member/help', '/member/help'],
    ['/member/documents', '/member/documents'],
  ])('marks %s under its tab %s and leaves More inactive', (pathname, tab) => {
    expect(bottomNavAt(pathname)).toEqual({ current: [tab], moreActive: false });
  });

  it.each([
    '/member/claims/new',
    '/member/settings',
    '/member/membership',
    '/member/membership/card',
  ])('marks More active and no bottom tab on %s', pathname => {
    expect(bottomNavAt(pathname)).toEqual({ current: [], moreActive: true });
  });
});
