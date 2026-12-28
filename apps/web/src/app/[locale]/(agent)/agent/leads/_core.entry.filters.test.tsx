import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import {
  agentUser,
  authorizeWith,
  hoisted,
  render,
  resetLeadMocks,
  routes,
} from './_core.entry.test-support';
import { ContactProgress } from '@/features/agent/leads/components/contact-progress';
import { render as renderView, screen, within } from '@testing-library/react';
import { isValidElement, type ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const authorizeAs = (user: Parameters<typeof authorizeWith>[0]) =>
  authorizeWith(
    user,
    mintTestTenantAuthority(agentUser.tenantId, {
      userId: agentUser.id,
      role: agentUser.role,
      branchId: agentUser.branchId,
    })
  );

describe.each(routes)('%s', (_route, page) => {
  beforeEach(resetLeadMocks);

  it('uses only the authorized session and authority for the payment filter', async () => {
    const authority = authorizeAs(agentUser);
    const leads = [{ id: 'pending-lead' }];
    hoisted.getAgentPendingLeads.mockResolvedValueOnce(leads);
    const result = await render(page, 'payment_pending');

    expect(hoisted.getAgentLeadsCoreMock).not.toHaveBeenCalled();
    expect(hoisted.getAgentPendingLeads).toHaveBeenCalledExactlyOnceWith({
      session: { user: agentUser },
      authority,
    });
    expect(result.props).toMatchObject({ leads, paymentPending: true });
  });

  it('marks a filtered read failure separately from an empty queue', async () => {
    authorizeAs(agentUser);
    hoisted.getAgentPendingLeads.mockRejectedValueOnce(new Error('read failed'));
    const result = await render(page, 'payment_pending');

    expect(result.props).toMatchObject({ leads: [], paymentPending: true, readFailed: true });
  });

  it('opens the cohort member list and omits a status-only conversion', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2027-05-14T10:00:00Z'));
      authorizeAs(agentUser);
      const createdAt = new Date('2027-05-13T10:00:00Z');
      const converted = {
        id: 'converted',
        createdAt,
        status: 'converted',
        convertedUserId: 'member-1',
      };
      hoisted.getAgentLeadsCoreMock.mockResolvedValueOnce([
        converted,
        { ...converted, id: 'status-only', convertedUserId: null },
      ]);
      const result = await render(page, undefined, 'currentMembers');
      expect(result.props).toMatchObject({
        leads: [converted],
        cohort: { title: 'becameMembers' },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('matches each contact progress count to the rows on its linked leads page', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2027-05-14T10:00:00Z'));
      authorizeAs(agentUser);
      const makeLead = (
        id: string,
        date: string,
        status: string,
        convertedUserId: string | null
      ) => ({
        id,
        createdAt: new Date(date),
        status,
        convertedUserId,
      });
      hoisted.getAgentLeadsCoreMock.mockResolvedValue([
        makeLead('waiting', '2027-05-05', 'payment_pending', null),
        makeLead('member', '2027-05-06', 'converted', 'member-1'),
        makeLead('status-only', '2027-05-06', 'converted', null),
        makeLead('closed', '2027-05-07', 'lost', null),
        makeLead('prior-member', '2027-04-08', 'converted', 'member-2'),
        makeLead('prior-contact', '2027-04-10', 'new', null),
        makeLead('outside', '2027-03-08', 'new', null),
      ]);

      const entry = await render(page);
      const progress = entry.props.children;
      if (!isValidElement<ComponentProps<typeof ContactProgress>>(progress)) {
        throw new Error('Expected contact progress on the leads page');
      }
      renderView(await ContactProgress(progress.props));
      const disclosure = screen.getByTestId('agent-contact-progress');
      disclosure.setAttribute('open', '');

      const expectedByFilter = {
        current: ['waiting', 'member', 'status-only', 'closed'],
        currentMembers: ['member'],
        previous: ['prior-member', 'prior-contact'],
        previousMembers: ['prior-member'],
        waiting: ['waiting'],
        closed: ['closed'],
      };
      await Object.entries(expectedByFilter).reduce(
        (previous, [filter, expected]) =>
          previous.then(async () => {
            const count = within(disclosure).getByTestId(`contact-count-${filter}`);
            const href = count.closest('a')?.getAttribute('href');
            expect(href).toBe(`/agent/leads?cohort=${filter}`);
            const linked = await render(
              page,
              undefined,
              new URLSearchParams(href?.split('?')[1]).get('cohort') ?? undefined
            );
            const rows: { id: string }[] = linked.props.leads;
            expect(rows.map(row => row.id)).toEqual(expected);
            expect(count.textContent).toBe(String(rows.length));
          }),
        Promise.resolve()
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
