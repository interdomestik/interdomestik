import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentContactPanel } from './agent-contact-panel';
import { OfficeContactPanel } from './office-contact-panel';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  loadOffice: vi.fn(),
  loadAgent: vi.fn(),
  record: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

vi.mock('@/actions/office-agent-contact', () => ({
  requestAgentContact: mocks.create,
  loadOfficeAgentContactRequests: mocks.loadOffice,
  loadAgentContactRequests: mocks.loadAgent,
  recordAgentContactOutcome: mocks.record,
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'sq',
}));

const emptyPage = { requests: [], nextCursor: null };
const request = {
  id: 'opaque-request-id',
  name: 'Synthetic Member',
  email: 'member@example.test',
};

describe('Office-to-agent contact panels', () => {
  beforeEach(() => vi.resetAllMocks());

  it('reuses the same create key after an unconfirmed attempt', async () => {
    mocks.create.mockRejectedValueOnce(new Error('network error'));
    mocks.create.mockResolvedValueOnce({ success: true, data: { requestId: request.id } });
    mocks.loadOffice.mockResolvedValue({ success: true, data: emptyPage });

    render(<OfficeContactPanel caseId="case-1" initial={{ page: emptyPage }} />);
    const send = screen.getByRole('button', { name: 'create' });
    fireEvent.click(send);
    expect(await screen.findByRole('alert')).toHaveTextContent('failed');
    fireEvent.click(send);

    await waitFor(() => expect(mocks.loadOffice).toHaveBeenCalledOnce());
    // The refused attempt refreshes nothing, the saved one refreshes the route once.
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[0]?.[0]).toEqual(mocks.create.mock.calls[1]?.[0]);
    expect(mocks.create.mock.calls[1]?.[0]).toEqual({
      caseId: 'case-1',
      createKey: expect.any(String),
    });
  });

  it('shows an outcome note only in the office panel', () => {
    render(
      <OfficeContactPanel
        caseId="case-1"
        initial={{
          page: {
            requests: [
              {
                id: request.id,
                status: 'contacted',
                note: 'Phone call completed',
                createdAt: '2026-12-08T09:00:00Z',
                completedAt: '2026-12-08T10:00:00Z',
              },
            ],
            nextCursor: null,
          },
        }}
      />
    );
    expect(screen.getByText('Phone call completed')).toBeInTheDocument();
  });

  it('shows the agent only the member contact and sends the outcome with the opaque ID', async () => {
    mocks.record.mockResolvedValue({ success: true, data: { requestId: request.id } });
    mocks.loadAgent.mockResolvedValue({ success: true, data: emptyPage });

    const { container } = render(
      <AgentContactPanel initial={{ page: { requests: [request], nextCursor: null } }} />
    );

    expect(screen.getByText(request.name)).toBeInTheDocument();
    expect(screen.getByText(request.email)).toBeInTheDocument();
    expect(screen.getByText('reason')).toBeInTheDocument();
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('[name="caseId"], [name="memberId"]')).toBeNull();

    fireEvent.change(screen.getByLabelText('outcome'), { target: { value: 'contacted' } });
    fireEvent.change(screen.getByLabelText('note'), { target: { value: 'Client reached' } });
    fireEvent.click(screen.getByRole('button', { name: 'submit' }));

    await waitFor(() => expect(screen.queryByText(request.email)).not.toBeInTheDocument());
    expect(mocks.record).toHaveBeenCalledExactlyOnceWith({
      requestId: request.id,
      outcome: 'contacted',
      note: 'Client reached',
    });
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
  });

  it('drops the office notes when the server returns an empty or unavailable snapshot', () => {
    const initial = {
      requests: [
        {
          id: request.id,
          status: 'contacted' as const,
          note: 'Previous office note',
          createdAt: '2026-12-08T09:00:00Z',
          completedAt: '2026-12-08T10:00:00Z',
        },
      ],
      nextCursor: null,
    };
    const { rerender } = render(<OfficeContactPanel caseId="case-1" initial={{ page: initial }} />);
    expect(screen.getByText('Previous office note')).toBeInTheDocument();

    rerender(<OfficeContactPanel caseId="case-1" initial={{ page: emptyPage }} />);
    expect(screen.getByRole('status')).toHaveTextContent('empty');
    expect(screen.queryByText('Previous office note')).not.toBeInTheDocument();

    rerender(<OfficeContactPanel caseId="case-1" initial={{ page: initial }} />);
    expect(screen.getByText('Previous office note')).toBeInTheDocument();
    rerender(<OfficeContactPanel caseId="case-1" initial={{ page: null }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('loadFailed');
    expect(screen.queryByText('Previous office note')).not.toBeInTheDocument();
  });

  it('ignores a late agent page after a server refresh revokes access', async () => {
    const next = { requests: [{ ...request, name: 'Stale member' }], nextCursor: null };
    let finish!: (result: { success: true; data: typeof next }) => void;
    mocks.loadAgent.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const initial = { requests: [request], nextCursor: request.id };
    const { rerender } = render(<AgentContactPanel initial={{ page: initial }} />);
    fireEvent.click(screen.getByRole('button', { name: 'more' }));
    expect(mocks.loadAgent).toHaveBeenCalledExactlyOnceWith({ cursor: request.id });

    rerender(<AgentContactPanel initial={{ page: null }} />);
    expect(screen.queryByText(request.name)).not.toBeInTheDocument();
    await act(() => Promise.resolve(finish({ success: true, data: next })));

    expect(screen.getByRole('alert')).toHaveTextContent('loadFailed');
    expect(screen.queryByText('Stale member')).not.toBeInTheDocument();
    expect(screen.queryByText(request.email)).not.toBeInTheDocument();
  });

  it('discards locally recovered contact details when another server snapshot is unavailable', async () => {
    const available = { requests: [request], nextCursor: null };
    mocks.loadAgent.mockResolvedValue({ success: true, data: available });

    const { rerender } = render(<AgentContactPanel initial={{ page: null }} />);
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    expect(await screen.findByText(request.email)).toBeInTheDocument();

    rerender(<AgentContactPanel initial={{ page: null }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('loadFailed');
    expect(screen.queryByText(request.email)).not.toBeInTheDocument();
  });

  it('ignores pending recovery after a second unavailable server snapshot', async () => {
    const available = { requests: [request], nextCursor: null };
    let finish!: (result: { success: true; data: typeof available }) => void;
    mocks.loadAgent.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      })
    );

    const { rerender } = render(<AgentContactPanel initial={{ page: null }} />);
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    rerender(<AgentContactPanel initial={{ page: null }} />);
    await act(() => Promise.resolve(finish({ success: true, data: available })));

    expect(screen.getByRole('alert')).toHaveTextContent('loadFailed');
    expect(screen.queryByText(request.email)).not.toBeInTheDocument();
  });

  it('drops the previous agent rows when a refresh is refused', async () => {
    mocks.loadAgent.mockResolvedValue({ success: false, code: 'NOT_FOUND' });

    render(<AgentContactPanel initial={{ page: { requests: [request], nextCursor: null } }} />);
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('loadFailed');
    expect(screen.queryByText(request.name)).not.toBeInTheDocument();
  });
});
