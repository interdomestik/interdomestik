import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, expect, it, vi } from 'vitest';
import { ClaimDraftIntake } from './index';
import enFree from '@/messages/en/freeStart.json';
import enClaims from '@/messages/en/claims.json';
vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href}>{children}</a>
  ),
}));
const a = vi.hoisted(() => ({
  session: {
    data: { user: { id: 'owner-a', tenantId: 'tenant_ks' } } as {
      user: { id: string; tenantId: string };
    } | null,
    isPending: false,
  },
  account: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  list: vi.fn(),
  resume: vi.fn(),
  remove: vi.fn(),
  submit: vi.fn(),
  lookup: vi.fn(),
}));
vi.mock('@/lib/auth-client', () => ({ authClient: { useSession: () => a.session } }));
vi.mock('@/actions/free-start-drafts', () => ({
  getFreeStartDraftAccount: a.account,
  createFreeStartDraft: a.create,
  updateFreeStartDraft: a.update,
  listFreeStartDrafts: a.list,
  resumeFreeStartDraft: a.resume,
  deleteFreeStartDraft: a.remove,
}));
vi.mock('@/actions/claims/create-from-saved-draft', () => ({
  createClaimFromSavedDraft: a.submit,
  lookupSavedDraftClaim: a.lookup,
}));
const initial = {
  emailVerified: true,
  expectedContext: { ownerUserId: 'owner-a', tenantId: 'tenant_ks' },
};
const other = {
  ...initial,
  expectedContext: { ...initial.expectedContext, ownerUserId: 'owner-b' },
};
function view(account = initial) {
  return (
    <NextIntlClientProvider
      locale="en"
      timeZone="UTC"
      messages={{ ...enFree, ...enClaims, common: { errors: { retry: 'Retry' } }, diaspora: {} }}
    >
      <ClaimDraftIntake
        locale="en"
        tenantId="tenant_ks"
        initialCategory="vehicle"
        draftAccount={account}
        freeStartMessages={enFree}
        neutralOtpHost={location.host}
      />
    </NextIntlClientProvider>
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  a.session = { data: { user: { id: 'owner-a', tenantId: 'tenant_ks' } }, isPending: false };
  a.account.mockResolvedValue({ ok: true, ...initial });
  a.list.mockImplementation(async input => ({
    ok: true,
    items: [],
    nextCursor: null,
    expectedContext: input.expectedContext,
  }));
  a.lookup.mockResolvedValue({ claim: null });
  a.create.mockImplementation(async input => ({
    ok: true,
    draft: {
      counterparty: '',
      desiredOutcome: '',
      incidentDate: '',
      issueType: '',
      ...input,
      id: '22222222-2222-4222-8222-222222222222',
      version: 1,
      createdAt: '2026-10-06T15:00:00Z',
      updatedAt: '2026-10-06T15:00:00Z',
    },
  }));
});
it('hides the guest save story while keeping the account save button and draft management', async () => {
  render(view());
  await screen.findByTestId('account-draft-status');
  // The S3 gate journey saves a signed-in member's draft through this button.
  expect(screen.getByTestId('free-start-save-open')).toBeVisible();
  expect(
    screen.queryByText((JSON.parse(enFree.freeStart.secureSave) as { body: string }).body)
  ).not.toBeInTheDocument();
  expect(screen.queryByTestId('claim-draft-account-context')).not.toBeInTheDocument();
  expect(screen.getByTestId('free-start-manage-open')).toBeEnabled();
});
it.each([403, 401, 503])(
  'respects session refresh status %i even with a cached owner',
  async status => {
    const tree = render(view());
    await screen.findByTestId('account-draft-status');
    const facts = 'Member A vehicle damage.';
    const field = await screen.findByLabelText(enFree.freeStart.details.summary);
    fireEvent.change(field, { target: { value: facts } });
    await waitFor(() =>
      expect(screen.getByTestId('account-draft-status')).toHaveAttribute('data-state', 'saved')
    );
    expect(screen.getByDisplayValue(facts)).toBeVisible();

    const refreshed = { ...a.session, error: { status } };
    a.session = refreshed;
    tree.rerender(view());

    if (status === 503) {
      expect(screen.getByDisplayValue(facts)).toBeVisible();
      expect(screen.getByTestId('account-draft-status')).toHaveAttribute('data-state', 'saved');
    } else {
      expect(screen.queryByDisplayValue(facts)).not.toBeInTheDocument();
      expect(screen.queryByTestId('account-draft-status')).not.toBeInTheDocument();
    }
  }
);

it.each([false, true])(
  'keeps B facts and context on a pending refresh (current B present=%s), then clears confirmed logout',
  async present => {
    const tree = render(view());
    await screen.findByTestId('account-draft-status');
    a.session = { data: { user: { id: 'owner-b', tenantId: 'tenant_ks' } }, isPending: false };
    a.account.mockResolvedValue({ ok: true, ...other });
    tree.rerender(view());
    await waitFor(() =>
      expect(a.list).toHaveBeenCalledWith(
        expect.objectContaining({ expectedContext: other.expectedContext })
      )
    );
    const field = await screen.findByLabelText(enFree.freeStart.details.summary);
    fireEvent.change(field, { target: { value: 'Owner B supported vehicle facts.' } });
    await waitFor(() =>
      expect(screen.getByTestId('account-draft-status')).toHaveAttribute('data-state', 'saved')
    );
    expect(a.create.mock.calls.at(-1)?.[0].expectedContext).toEqual(other.expectedContext);
    a.session = {
      data: present ? { user: { id: 'owner-b', tenantId: 'tenant_ks' } } : null,
      isPending: true,
    };
    tree.rerender(view());
    await waitFor(() =>
      expect(screen.getByLabelText(enFree.freeStart.details.summary)).toHaveValue(
        'Owner B supported vehicle facts.'
      )
    );
    expect(screen.getByTestId('account-draft-status')).toHaveAttribute('data-state', 'saved');
    expect(a.create).toHaveBeenCalledOnce();
    expect(a.submit).not.toHaveBeenCalled();
    a.session = { data: null, isPending: false };
    tree.rerender(view());
    expect(screen.queryByTestId('account-draft-status')).toBeNull();
    expect(screen.queryByDisplayValue('Owner B supported vehicle facts.')).toBeNull();
  }
);

function savedRow() {
  return {
    category: 'vehicle',
    counterparty: '',
    desiredOutcome: '',
    incidentDate: '',
    issueType: '',
    summary: 'Existing owner facts.',
    resumeStep: 'details',
    id: '22222222-2222-4222-8222-222222222222',
    clientRequestId: '11111111-1111-4111-8111-111111111111',
    version: 1,
    createdAt: '2026-10-06T15:00:00Z',
    updatedAt: '2026-10-06T15:00:00Z',
  };
}

it.each(
  [initial, other].flatMap(next => [
    { next, outcome: 'refetch', error: null },
    { next, outcome: '503', error: { status: 503 } },
    { next, outcome: 'offline', error: new TypeError('offline') },
  ])
)(
  'keeps a refused draft hidden through $outcome until a fresh success for $next.expectedContext.ownerUserId',
  async ({ next, error }) => {
    const first = savedRow();
    const second = { ...first, id: '33333333-3333-4333-8333-333333333333', summary: 'B facts.' };
    function provide(account: typeof initial, draft: typeof first) {
      const { expectedContext } = account;
      a.account.mockResolvedValue({ ok: true, ...account });
      a.list.mockResolvedValue({ ok: true, items: [draft], nextCursor: null, expectedContext });
      a.resume.mockResolvedValue({ ok: true, draft, expectedContext });
      a.update.mockImplementation(input =>
        Promise.resolve({ ok: true, draft: { ...draft, ...input, version: input.expectedVersion + 1 } })
      );
    }

    provide(initial, first);
    const tree = render(view());
    expect(await screen.findByDisplayValue(first.summary)).toBeVisible();
    const cached = a.session;
    function publish(failure: unknown, isRefetching = false) {
      const snapshot = { ...cached, error: failure, isRefetching };
      a.session = snapshot;
      return act(() => {
        tree.rerender(view());
        return Promise.resolve();
      });
    }

    if (error) {
      await publish(error);
      expect(screen.getByDisplayValue(first.summary)).toBeVisible();
    }
    await publish({ status: 403 });
    expect(screen.queryByDisplayValue(first.summary)).toBeNull();
    await publish(null, true);
    expect(screen.queryByDisplayValue(first.summary)).toBeNull();
    if (error) {
      await publish(error);
      expect(screen.queryByDisplayValue(first.summary)).toBeNull();
    }
    expect(a.resume).toHaveBeenCalledOnce();

    const draft = next === initial ? first : second;
    provide(next, draft);
    const { ownerUserId: id, tenantId } = next.expectedContext;
    a.session = { data: { user: { id, tenantId } }, isPending: false };
    tree.rerender(view());
    expect(await screen.findByDisplayValue(draft.summary)).toBeVisible();
    if (next === other) expect(screen.queryByDisplayValue(first.summary)).toBeNull();
  }
);

it('shows successful same-owner manual reads without granting unverified writes', async () => {
  const unverified = { ...initial, emailVerified: false };
  const row = savedRow();
  a.account.mockResolvedValue({ ok: true, ...unverified });
  a.list.mockResolvedValue({
    ok: true,
    items: [row],
    nextCursor: null,
    expectedContext: initial.expectedContext,
  });
  a.resume.mockResolvedValue({ ok: true, draft: row, expectedContext: initial.expectedContext });
  render(view(unverified));
  fireEvent.click(screen.getByTestId('free-start-manage-open'));
  const item = await screen.findByTestId(`free-start-draft-${row.id}`);
  expect(item).toHaveTextContent('Existing owner facts.');
  expect(screen.queryByTestId('free-start-save-email')).toBeNull();
  fireEvent.click(screen.getByTestId(`free-start-resume-${row.id}`));
  await screen.findByDisplayValue('Existing owner facts.');
  expect(a.create).not.toHaveBeenCalled();
  expect(a.update).not.toHaveBeenCalled();
});
