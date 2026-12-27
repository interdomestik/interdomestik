import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  logActivity: vi.fn(),
  logLeadActivity: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('@/actions/activities', () => ({
  logActivity: hoisted.logActivity,
  logLeadActivity: hoisted.logLeadActivity,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: hoisted.refresh }) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => `t:${key}` }));
vi.mock('sonner', () => ({
  toast: { error: hoisted.toastError, success: hoisted.toastSuccess },
}));

import { LogActivityDialog } from './log-activity-dialog';

async function submitActivity(office = false): Promise<void> {
  render(<LogActivityDialog entityId="member-1" office={office} />);
  fireEvent.click(screen.getByRole('button', { name: 't:trigger' }));
  fireEvent.change(await screen.findByPlaceholderText('t:fields.subject.placeholder'), {
    target: { value: 'Follow-up call' },
  });
  fireEvent.click(screen.getByRole('button', { name: 't:save' }));
}

describe('LogActivityDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('treats a success result with an undefined error as saved and refreshes the feed', async () => {
    hoisted.logActivity.mockResolvedValue({ success: true, error: undefined });
    await submitActivity();

    await waitFor(() => expect(hoisted.toastSuccess).toHaveBeenCalledWith('t:success'));
    expect(hoisted.toastError).not.toHaveBeenCalled();
    expect(hoisted.refresh).toHaveBeenCalledTimes(1);
    expect(hoisted.logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ memberId: 'member-1', subject: 'Follow-up call', type: 'call' })
    );
    await waitFor(() =>
      expect(screen.queryByPlaceholderText('t:fields.subject.placeholder')).toBeNull()
    );
  });

  it('labels office activity visibility and submits through the existing member action', async () => {
    hoisted.logActivity.mockResolvedValue({ success: false });
    await submitActivity(true);
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('t:officeHint');
    await waitFor(() =>
      expect(hoisted.logActivity).toHaveBeenCalledWith(
        expect.objectContaining({ memberId: 'member-1', type: 'call' })
      )
    );
  });

  it('offers communication types and omits private notes in the office form', async () => {
    render(<LogActivityDialog entityId="member-1" office />);
    fireEvent.click(screen.getByRole('button', { name: 't:trigger' }));
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    try {
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
      expect(await screen.findByRole('option', { name: 't:types.call' })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: 't:types.note' })).not.toBeInTheDocument();
    } finally {
      if (original) {
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
      }
    }
  });

  it('names the corner close button with the localized label', async () => {
    render(<LogActivityDialog entityId="member-1" />);
    fireEvent.click(screen.getByRole('button', { name: 't:trigger' }));
    expect(await screen.findByRole('button', { name: 't:close' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('t:description');
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });

  it('logs the selected CRM lead from the home and refreshes after success', async () => {
    hoisted.logLeadActivity.mockResolvedValue({ success: true, error: undefined });
    render(
      <LogActivityDialog entityId="lead-a" entityType="lead" homeTriggerLabel="Shëno bisedën" />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Shëno bisedën' }));
    expect(await screen.findByRole('dialog', { name: 'Shëno bisedën' })).toBeVisible();
    fireEvent.change(await screen.findByPlaceholderText('t:fields.subject.placeholder'), {
      target: { value: 'Synthetic conversation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 't:save' }));

    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalledTimes(1));
    expect(hoisted.logLeadActivity).toHaveBeenCalledWith({
      leadId: 'lead-a',
      subject: 'Synthetic conversation',
      type: 'call',
      description: '',
    });
    expect(hoisted.logActivity).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the localized error instead of the raw server text and keeps the dialog open', async () => {
    hoisted.logActivity.mockResolvedValue({ success: false, error: 'Member access denied' });
    await submitActivity();

    await waitFor(() => expect(hoisted.toastError).toHaveBeenCalledWith('t:error'));
    expect(hoisted.toastSuccess).not.toHaveBeenCalled();
    expect(hoisted.refresh).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('t:fields.subject.placeholder')).toBeVisible();
  });

  it('keeps the open home dialog on its contact and uses the new choice on the next open', async () => {
    hoisted.logLeadActivity.mockResolvedValue({ success: true });
    const first = { entityId: 'lead-a', entityName: 'Mimoza Mula' };
    const second = { entityId: 'lead-b', entityName: 'Arta Dema' };
    const home = { entityType: 'lead', homeTriggerLabel: 'Shëno bisedën' } as const;
    const { rerender } = render(<LogActivityDialog {...home} {...first} />);
    const openDialog = () => {
      fireEvent.click(screen.getByRole('button', { name: home.homeTriggerLabel }));
      return screen.getByRole('dialog', { name: home.homeTriggerLabel });
    };

    const firstDialog = openDialog();
    expect(within(firstDialog).getByText(first.entityName)).toBeVisible();
    expect(firstDialog).toHaveAccessibleDescription(`${first.entityName} t:description`);
    fireEvent.change(within(firstDialog).getByPlaceholderText('t:fields.subject.placeholder'), {
      target: { value: 'First conversation' },
    });

    rerender(<LogActivityDialog {...home} {...second} />);
    expect(within(firstDialog).getByText(first.entityName)).toBeVisible();
    expect(within(firstDialog).queryByText(second.entityName)).not.toBeInTheDocument();
    expect(firstDialog).toHaveAccessibleDescription(`${first.entityName} t:description`);
    fireEvent.click(within(firstDialog).getByRole('button', { name: 't:save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const secondDialog = openDialog();
    expect(within(secondDialog).getByText(second.entityName)).toBeVisible();
    expect(secondDialog).toHaveAccessibleDescription(`${second.entityName} t:description`);
    fireEvent.change(within(secondDialog).getByPlaceholderText('t:fields.subject.placeholder'), {
      target: { value: 'Second conversation' },
    });
    fireEvent.click(within(secondDialog).getByRole('button', { name: 't:save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(hoisted.logLeadActivity).toHaveBeenCalledTimes(2);
    expect(hoisted.logLeadActivity).toHaveBeenNthCalledWith(1, {
      leadId: first.entityId,
      subject: 'First conversation',
      type: 'call',
      description: '',
    });
    expect(hoisted.logLeadActivity).toHaveBeenNthCalledWith(2, {
      leadId: second.entityId,
      subject: 'Second conversation',
      type: 'call',
      description: '',
    });
  });

  it('clears the previous contact’s draft when opening for a different contact', () => {
    const home = { entityType: 'lead', homeTriggerLabel: 'Shëno bisedën' } as const;
    const { rerender } = render(
      <LogActivityDialog {...home} entityId="lead-a" entityName="Mimoza Mula" />
    );
    fireEvent.click(screen.getByRole('button', { name: home.homeTriggerLabel }));
    fireEvent.change(screen.getByPlaceholderText('t:fields.subject.placeholder'), {
      target: { value: 'First contact draft' },
    });
    rerender(<LogActivityDialog {...home} entityId="lead-b" entityName="Arta Dema" />);

    fireEvent.click(screen.getByRole('button', { name: 't:close' }));
    fireEvent.click(screen.getByRole('button', { name: home.homeTriggerLabel }));

    expect(screen.getByPlaceholderText('t:fields.subject.placeholder')).toHaveValue('');
  });
});
