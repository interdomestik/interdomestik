import { copy, show } from './claim-case-register.test-support';
import catalog from '@/messages/en/staff-correspondence.json';
import { authorizedSession } from '@/test/safe-action-harness';
import { screen, within } from '@testing-library/react';
import { cloneElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ClaimCorrespondenceList } from './ClaimCorrespondenceList';
import { caseRegister } from './StaffClaimCaseRegister';
import { claimId, outbound } from './claim-case-register.test-fixture';

type RegisterNamespace =
  'staff-correspondence.feedback' | 'staff-correspondence.list' | 'staff-correspondence.summary';

const read = vi.hoisted(() => ({ staff: vi.fn(), summary: vi.fn() }));

vi.mock('@/actions/staff-claims/case-register-read', () => ({
  readStaffCaseRegister: read.staff,
  readBranchCorrespondenceSummary: read.summary,
}));
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');
  return {
    getTranslations: ({ locale, namespace }: { locale: string; namespace: RegisterNamespace }) =>
      Promise.resolve(createTranslator({ locale, namespace, messages: catalog })),
  };
});

const failed = { ok: false, code: 'INTERNAL_SERVER_ERROR' } as const;
const listed = {
  ok: true,
  entries: [outbound],
  replyParents: [],
  page: 1,
  perPage: 25,
  total: 1,
} as const;
const presentation = {
  basisLabel: 'Case basis',
  procedureLabel: 'Procedure',
  statusLabel: 'Status',
  status: 'Verification',
  links: [],
};

type SuspendedRegister = ReactElement<{
  children: ReactElement<{ children: ReactElement<Record<string, unknown>> }>;
}>;

// caseRegister returns <div><Suspense>{<async register />}</Suspense></div>; resolve the async
// child once so the settled register renders in place of its loading fallback.
async function settle(view: Awaited<ReturnType<typeof caseRegister>>) {
  const pending = (view as SuspendedRegister).props.children.props.children;
  const resolve = pending.type as (props: Record<string, unknown>) => Promise<ReactNode>;
  return cloneElement(view, undefined, await resolve(pending.props));
}

describe('correspondence register anchor', () => {
  it('lands a follow-up signal on the labelled register of the same case', () => {
    show(
      <ClaimCorrespondenceList
        claimId={claimId}
        canWrite={false}
        documents={[]}
        entries={[
          outbound,
          { ...outbound, id: 'contact-b', answered: true, overdue: false, followUpAt: null },
        ]}
      />
    );
    const register = screen.getByRole('region', { name: copy.list.title });
    expect(register).toHaveAttribute('id', 'staff-correspondence-register');
    expect(document.querySelectorAll('#staff-correspondence-register')).toHaveLength(1);
    // A reply to another outbound entry leaves this entry's overdue marker in place.
    const overdue = within(register).getByTestId('staff-correspondence-overdue');
    expect(overdue.closest('li')).toHaveAttribute('id', `correspondence-${outbound.id}`);
    expect(within(register).getAllByTestId('staff-correspondence-overdue')).toHaveLength(1);
    expect(within(register).getAllByTestId('staff-correspondence-answered')).toHaveLength(1);
  });

  it('keeps the target on an empty register so the link never lands on nothing', () => {
    show(
      <ClaimCorrespondenceList claimId={claimId} canWrite={false} entries={[]} documents={[]} />
    );
    const register = screen.getByRole('region', { name: copy.list.title });
    expect(register).toHaveAttribute('id', 'staff-correspondence-register');
    expect(within(register).getByText(copy.list.empty)).toBeVisible();
    expect(screen.queryByTestId('staff-correspondence-overdue')).not.toBeInTheDocument();
  });
});

describe('shared case register landing', () => {
  const staff = () =>
    authorizedSession({ id: 'staff-a', tenantId: 'tenant-a', role: 'staff', branchId: 'branch-a' });

  it('wraps case fields and correspondence in the queue target and jumps on to the list', async () => {
    const { session, authority } = staff();
    read.staff.mockResolvedValue([failed, failed, listed, { ok: true, documents: [] }]);
    // Another staff member's case: read-only, so no write forms are mounted.
    const view = await caseRegister(
      session,
      authority,
      { id: claimId, staffId: 'staff-b' },
      null,
      'en',
      { presentation }
    );
    show(await settle(view));

    const wrapper = screen.getByTestId('staff-case-register');
    expect(wrapper).toHaveAttribute('id', 'staff-case-register');
    expect(document.querySelectorAll('#staff-case-register')).toHaveLength(1);
    // Both possible sources of a register follow-up sit under the one landing target.
    expect(wrapper).toContainElement(document.getElementById('staff-claim-case-basis'));
    const list = screen.getByRole('region', { name: copy.list.title });
    expect(wrapper).toContainElement(list);

    const jump = within(wrapper).getByRole('link', { name: copy.list.title });
    expect(jump).toHaveAttribute('href', '#staff-correspondence-register');
    expect(document.getElementById('staff-correspondence-register')).toBe(list);
    expect(within(list).getByTestId('staff-correspondence-overdue')).toBeInTheDocument();
    expect(read.staff).toHaveBeenCalledExactlyOnceWith(session, authority, claimId, 1);
  });

  it('offers no jump to a list that failed to load but keeps the landing target', async () => {
    const { session, authority } = staff();
    read.staff.mockResolvedValue([failed, failed, failed, { ok: true, documents: [] }]);
    const view = await caseRegister(
      session,
      authority,
      { id: claimId, staffId: 'staff-b' },
      null,
      'en',
      { presentation }
    );
    show(await settle(view));

    const wrapper = screen.getByTestId('staff-case-register');
    expect(wrapper).toHaveAttribute('id', 'staff-case-register');
    expect(screen.queryByTestId('staff-correspondence-register-link')).not.toBeInTheDocument();
    expect(document.getElementById('staff-correspondence-register')).not.toBeInTheDocument();
    expect(within(wrapper).getAllByRole('alert').length).toBeGreaterThan(0);
  });

  it('keeps the branch-manager summary without the list or the jump', async () => {
    const { session, authority } = authorizedSession({
      id: 'manager-a',
      tenantId: 'tenant-a',
      role: 'branch_manager',
      branchId: 'branch-a',
    });
    read.summary.mockResolvedValue({ ok: true, summary: { total: 1, dates: [] } });
    const view = await caseRegister(
      session,
      authority,
      { id: claimId, staffId: 'staff-a' },
      null,
      'en',
      { presentation }
    );
    show(await settle(view));

    expect(screen.getByTestId('staff-case-register')).toHaveAttribute('id', 'staff-case-register');
    expect(read.staff).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(document.getElementById('staff-correspondence-register')).not.toBeInTheDocument();
  });
});
