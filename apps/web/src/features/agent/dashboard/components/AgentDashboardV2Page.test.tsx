import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { hoisted, sessionAuthority } from './__tests__/agent-dashboard.test-support';
import { AgentDashboardV2Page } from './AgentDashboardV2Page';

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: async () => ({
    session: await hoisted.getSessionMock(),
    authority: sessionAuthority,
  }),
}));

describe('AgentDashboardV2Page tenant boundary', () => {
  it('uses a shrinkable single-column mobile grid and preserves the desktop spans', async () => {
    const { container } = render(await AgentDashboardV2Page({ locale: 'mk', tier: 'pro' }));
    const columns = container.querySelector('.lg\\:grid-cols-12');
    expect(columns).toHaveClass('min-w-0', 'grid-cols-1');
    expect(columns?.children[0]).toHaveClass('min-w-0', 'lg:col-span-8');
    expect(columns?.children[1]).toHaveClass('min-w-0', 'lg:col-span-4');
    expect(columns?.children[2]).toHaveClass('min-w-0', 'lg:col-span-12');
  });

  it('keeps campaign, guides, leaderboard, branch and verified card in a closed disclosure', async () => {
    const { container } = render(await AgentDashboardV2Page({ locale: 'mk', tier: 'pro' }));
    const more = screen.getByTestId('agent-home-more');
    expect(more).not.toHaveAttribute('open');
    expect(more.querySelector('a[href="/agent/toolkit/campaign"]')).toBeInTheDocument();
    expect(more.querySelector('a[href="/agent/toolkit/guides"]')).toBeInTheDocument();
    for (const id of ['agent-leaderboard', 'agent-branch', 'agent-verification']) {
      expect(container.querySelector(`#${id}`)?.parentElement?.closest('details')).toBe(more);
    }
  });

  it('rejects missing tenant identity before loading dashboard stats', async () => {
    const session = {
      user: {
        id: 'agent-1',
        tenantId: null,
        branchId: null,
        name: 'Agent One',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };
    hoisted.getSessionMock.mockResolvedValue(session);
    hoisted.ensureTenantIdMock.mockImplementationOnce(() => {
      throw new Error('Session missing tenantId. Data integrity issue.');
    });

    await expect(AgentDashboardV2Page({ locale: 'en', tier: 'pro' })).rejects.toThrow(
      'Session missing tenantId. Data integrity issue.'
    );

    expect(hoisted.ensureTenantIdMock).toHaveBeenCalledWith(session);
    expect(hoisted.statsCoreMock).not.toHaveBeenCalled();
    expect(hoisted.branchFindFirstMock).not.toHaveBeenCalled();
  });

  it('uses the authority-bound member count instead of subscription referrals', async () => {
    const { readAgentDashboardV2Stats } = await import('./agent-dashboard-v2-reads');
    const authority = mintTestTenantAuthority('tenant-1', { userId: 'agent-1', role: 'agent' });
    const result = await readAgentDashboardV2Stats({ agentId: 'agent-1', authority });
    expect(result.clientCount).toBe(3);
    expect(hoisted.membersMock).toHaveBeenCalledWith({ agentId: 'agent-1', authority });
  });

  it('keeps the dashboard count for a user admitted through an explicit agent grant', async () => {
    const { readAgentDashboardV2Stats } = await import('./agent-dashboard-v2-reads');
    const authority = mintTestTenantAuthority('tenant-1', { userId: 'agent-1', role: 'staff' });
    const result = await readAgentDashboardV2Stats({ agentId: 'agent-1', authority });
    expect(result.clientCount).toBe(5);
    expect(hoisted.membersMock).not.toHaveBeenCalled();
  });

  it('passes tenant identity into the v2 stats core on the authorized path', async () => {
    await AgentDashboardV2Page({ locale: 'en', tier: 'pro' });

    expect(hoisted.withTenantContextMock).toHaveBeenCalledWith(
      sessionAuthority,
      expect.any(Function)
    );
    expect(hoisted.getAgentLeaderboardCoreMock).not.toHaveBeenCalled();
    expect(hoisted.statsCoreMock).toHaveBeenCalledWith(
      { agentId: 'agent-1', tenantId: 'tenant-1' },
      expect.objectContaining({ db: expect.any(Object) })
    );
    const branchLookup = hoisted.branchFindFirstMock.mock.calls[0]?.[0];
    const andMock = vi.fn((...args: unknown[]) => ({ and: args }));
    const eqMock = vi.fn((field: unknown, value: unknown) => ({ eq: [field, value] }));

    expect(branchLookup.columns).toEqual({ name: true });
    expect(
      branchLookup.where(
        { id: 'branches.id', tenantId: 'branches.tenantId' },
        { and: andMock, eq: eqMock }
      )
    ).toEqual({
      and: [{ eq: ['branches.id', 'branch-1'] }, { eq: ['branches.tenantId', 'tenant-1'] }],
    });
  });

  it('shows the CRM choice and opens its note dialog, with detail in More', async () => {
    hoisted.readAgentHomeCrmContact.mockResolvedValue({
      leadId: 'overdue',
      fullName: 'Mimoza Mula',
      agentId: 'agent-1',
      tenantId: 'tenant-1',
      branchId: 'branch-1',
    });
    render(await AgentDashboardV2Page({ locale: 'sq', tier: 'pro' }));
    const card = screen.getByTestId('agent-home-selected-contact');
    expect(within(card).getByText('Mimoza Mula')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'home.logConversation' })).toHaveAttribute(
      'data-lead',
      'overdue'
    );
    expect(within(card).getByRole('button', { name: 'home.logConversation' })).toHaveAttribute(
      'data-contact-name',
      'Mimoza Mula'
    );
    expect(
      screen.getByTestId('agent-home-more').querySelector('a[href="/agent/leads/overdue"]')
    ).toBeInTheDocument();
    expect(hoisted.readAgentHomeCrmContact).toHaveBeenCalledExactlyOnceWith(sessionAuthority);
  });

  it.each([
    ['agentId', 'other-agent'],
    ['tenantId', 'other-tenant'],
    ['branchId', 'other-branch'],
  ])('rejects a contact with a foreign %s', async (property, value) => {
    hoisted.readAgentHomeCrmContact.mockResolvedValue({
      leadId: 'foreign',
      fullName: 'Foreign Name',
      agentId: 'agent-1',
      tenantId: 'tenant-1',
      branchId: 'branch-1',
      [property]: value,
    });
    render(await AgentDashboardV2Page({ locale: 'sq', tier: 'pro' }));
    expect(screen.queryByText('Foreign Name')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-home-selected-contact')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('readFailed');
  });

  it('opens the newest open enrollment contact in the existing leads drawer', async () => {
    hoisted.getAgentLeadsCore.mockResolvedValue([
      { id: 'closed', status: 'lost', firstName: 'Closed', lastName: 'Contact' },
      { id: 'new a', status: 'new', firstName: 'New', lastName: 'Contact' },
      { id: 'older', status: 'contacted', firstName: 'Older', lastName: 'Contact' },
    ]);
    render(await AgentDashboardV2Page({ locale: 'sq', tier: 'pro' }));
    const card = screen.getByTestId('agent-home-selected-contact');
    expect(within(card).getByText('New Contact')).toBeVisible();
    expect(within(card).getByRole('link', { name: 'followUps.openLead' })).toHaveAttribute(
      'href',
      '/agent/leads?selected=new+a'
    );
    expect(within(card).queryByRole('button', { name: 'home.logConversation' })).toBeNull();
  });

  it('leads with one registration card when contact reads are empty and offers no sale', async () => {
    const { container } = render(await AgentDashboardV2Page({ locale: 'sq', tier: 'pro' }));
    expect(screen.queryByRole('heading', { name: 'home.firstContact' })).not.toBeInTheDocument();
    const registration = screen.getByTestId('agent-home-add');
    expect(registration.parentElement?.firstElementChild).toBe(registration);
    expect(
      within(registration).getByRole('heading', { name: 'home.registration.title' })
    ).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Register member' })).toHaveLength(1);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(container.querySelector('a[href="/agent/pos"]')).not.toBeInTheDocument();
  });

  it.each([0, 1, 5])('counts %s members and previews at most three', async count => {
    hoisted.getAgentUsersCore.mockResolvedValue(
      Array.from({ length: count }, (_, i) => ({
        id: `member-${i}`,
        name: `Member ${i}`,
        role: 'member',
      }))
    );
    render(await AgentDashboardV2Page({ locale: 'sq', tier: 'standard' }));
    const members = screen.getByTestId('agent-home-members');
    expect(members).not.toHaveAttribute('open');
    expect(screen.getByTestId('agent-home-member-count')).toHaveTextContent(String(count));
    expect(screen.getByTestId('agent-home-members-list').children).toHaveLength(
      Math.min(count, 3) + 1
    );
    expect(members.querySelector('a[href="/agent/clients"]')).toBeInTheDocument();
    expect(hoisted.getAgentUsersCore).toHaveBeenCalledWith({
      session: expect.anything(),
      authority: sessionAuthority,
    });
  });

  it('offers members and no contact or sale control at standard tier', async () => {
    const { container } = render(await AgentDashboardV2Page({ locale: 'sq', tier: 'standard' }));
    expect(screen.getByTestId('agent-home-members')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register member' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(container.querySelector('a[href="/agent/pos"]')).not.toBeInTheDocument();
    expect(hoisted.readAgentHomeCrmContact).not.toHaveBeenCalled();
    expect(hoisted.getAgentLeadsCore).not.toHaveBeenCalled();
  });

  it('leaves a grant session outside the own-contacts and own-members reads', async () => {
    hoisted.getSessionMock.mockResolvedValue({
      user: { id: 'staff-1', role: 'staff', branchId: 'branch-1' },
    });
    render(await AgentDashboardV2Page({ locale: 'sq', tier: 'pro' }));
    expect(screen.queryByTestId('agent-home-add')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-home-members')).not.toBeInTheDocument();
    expect(hoisted.getAgentUsersCore).not.toHaveBeenCalled();
    expect(hoisted.readAgentHomeCrmContact).not.toHaveBeenCalled();
  });

  it('keeps a failed roster or contacts read distinct from empty', async () => {
    hoisted.getAgentUsersCore.mockRejectedValueOnce(new Error('Roster unavailable'));
    hoisted.readAgentHomeCrmContact.mockRejectedValueOnce(new Error('CRM unavailable'));
    render(await AgentDashboardV2Page({ locale: 'sq', tier: 'pro' }));
    expect(screen.queryByRole('heading', { name: 'home.firstContact' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-home-member-count')).not.toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });

  it('links to the payment queue and leaves commission amounts out of the home', async () => {
    hoisted.getAgentPendingLeadCount.mockResolvedValueOnce(17);
    const { container } = render(await AgentDashboardV2Page({ locale: 'en', tier: 'pro' }));
    const queue = within(screen.getByTestId('agent-home-payment-queue'));
    const link = queue.getByRole('link', { name: /home.waitingForPayment/ });
    expect(link).toHaveTextContent('17');
    expect(link).toHaveAttribute('href', '/agent/leads?status=payment_pending');
    const commissions = within(screen.getByTestId('agent-home-commissions'));
    expect(commissions.getByRole('link', { name: 'home.showAmounts' })).toHaveAttribute(
      'href',
      '/agent/commissions?view=amounts'
    );
    expect(container).not.toHaveTextContent(/EUR|MKD|€/);
  });

  it('keeps a failed payment count distinct from zero', async () => {
    hoisted.getAgentPendingLeadCount.mockRejectedValueOnce(new Error('count unavailable'));
    render(await AgentDashboardV2Page({ locale: 'en' }));
    const queue = within(screen.getByTestId('agent-home-payment-queue'));
    expect(queue.getByRole('alert')).toHaveTextContent('home.paymentQueueReadFailed');
    expect(queue.queryByText('0')).not.toBeInTheDocument();
  });

  it('skips the payment queue for a blank branch', async () => {
    hoisted.getSessionMock.mockResolvedValue({
      user: { id: 'agent-1', role: 'agent', branchId: '  ' },
    });
    render(await AgentDashboardV2Page({ locale: 'en' }));
    expect(hoisted.getAgentPendingLeadCount).not.toHaveBeenCalled();
    expect(screen.queryByTestId('agent-home-payment-queue')).not.toBeInTheDocument();
    expect(hoisted.getAgentRenewals).not.toHaveBeenCalled();
    expect(screen.queryByTestId('agent-home-renewals')).not.toBeInTheDocument();
  });

  it.each([0, 2])('shows a home renewal count matching all %i linked rows', async count => {
    const { AgentRenewalsPage } =
      await import('@/features/agent/clients/components/agent-renewals-page');
    const renewals = Array.from({ length: count }, (_, index) => ({
      id: `m${index}`,
      name: `Client ${index}`,
      email: `client-${index}@example.test`,
      start: new Date('2026-12-01T00:00:00Z'),
      end: new Date('2026-12-30T00:00:00Z'),
    }));
    hoisted.getAgentRenewals.mockResolvedValue(renewals);
    render(await AgentDashboardV2Page({ locale: 'en' }));
    const link = screen.getByRole('link', { name: /home.renewals/ });
    expect(link).toHaveAttribute('href', '/agent/clients?filter=renewals');
    const homeCount = within(link).getByTestId('agent-renewal-count');

    render(await AgentRenewalsPage({ locale: 'en', filters: null }));
    const view = within(screen.getByTestId('agent-renewals-view'));
    const rows = view.queryAllByRole('listitem');
    expect(homeCount.textContent).toBe(String(rows.length));
    expect(rows.map(row => within(row).getByRole('link').getAttribute('href'))).toEqual(
      renewals.map(client => `/agent/clients/${client.id}`)
    );
    expect(view.getByRole('link', { name: 'back' })).toHaveAttribute('href', '/agent');
    expect(hoisted.getAgentRenewals).toHaveBeenCalledWith({
      authority: sessionAuthority,
      session: expect.objectContaining({ user: expect.objectContaining({ id: 'agent-1' }) }),
    });
  });

  it('shows a failed renewal read without a count', async () => {
    hoisted.getAgentRenewals.mockRejectedValueOnce(new Error('renewal read failed'));
    render(await AgentDashboardV2Page({ locale: 'en' }));
    const renewal = within(screen.getByTestId('agent-home-renewals'));
    expect(renewal.getByRole('alert')).toHaveTextContent('readFailed');
    expect(renewal.queryByTestId('agent-renewal-count')).not.toBeInTheDocument();
  });
});
