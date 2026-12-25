import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  redrive: vi.fn(),
  // Set by the harness: what a server refresh does to the failed-only list.
  onRefresh: { current: () => undefined as void },
}));

vi.mock('@/actions/notification-deliveries', () => ({
  redriveNotificationDelivery: hoisted.redrive,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => hoisted.onRefresh.current() }),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import { RedriveDeliveryButton } from './RedriveDeliveryButton';
import { RedriveResults } from './RedriveResults';

/** The failed-only list: a refresh drops every row whose retry was accepted (`gone`). */
function Screen({ ids, gone }: Readonly<{ ids: string[]; gone: Set<string> }>) {
  const [rows, setRows] = useState(ids);
  hoisted.onRefresh.current = () => setRows(current => current.filter(id => !gone.has(id)));
  return (
    <RedriveResults>
      {rows.length === 0 ? (
        <p data-testid="empty">empty</p>
      ) : (
        <ul>
          {rows.map(id => (
            <li key={id}>
              <RedriveDeliveryButton id={id} />
            </li>
          ))}
        </ul>
      )}
    </RedriveResults>
  );
}

const live = () => screen.getByTestId('failed-deliveries-result');
const alertRegion = () => screen.getByTestId('failed-deliveries-result-error');
async function confirmRedrive() {
  fireEvent.click(screen.getByTestId('failed-delivery-redrive-d-1'));
  expect(await screen.findByRole('dialog')).toHaveAccessibleDescription('redrive_consequence');
  await userEvent.click(screen.getByTestId('failed-delivery-confirm-redrive'));
}

describe('RedriveDeliveryButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls the action with only the delivery id', async () => {
    hoisted.redrive.mockResolvedValue({ success: true, data: { id: 'd-1' } });
    render(<Screen ids={['d-1', 'd-2']} gone={new Set()} />);

    await confirmRedrive();

    await waitFor(() => expect(live().textContent).toBe('redrive_sent'));
    expect(hoisted.redrive).toHaveBeenCalledTimes(1);
    expect(hoisted.redrive).toHaveBeenCalledWith({ id: 'd-1' });
  });

  it('keeps the success message after a real refresh removes the row', async () => {
    hoisted.redrive.mockResolvedValue({ success: true, data: { id: 'd-1' } });
    render(<Screen ids={['d-1', 'd-2']} gone={new Set(['d-1'])} />);

    await confirmRedrive();

    await waitFor(() => expect(screen.queryByTestId('failed-delivery-redrive-d-1')).toBeNull());
    expect(screen.getByTestId('failed-delivery-redrive-d-2')).toBeTruthy();
    expect(live().textContent).toBe('redrive_sent');
    expect(live().getAttribute('aria-live')).toBe('polite');
  });

  it('keeps the success message when the refresh empties the list', async () => {
    hoisted.redrive.mockResolvedValue({ success: true, data: { id: 'd-1' } });
    render(<Screen ids={['d-1']} gone={new Set(['d-1'])} />);

    await confirmRedrive();

    await waitFor(() => expect(screen.getByTestId('empty')).toBeTruthy());
    expect(live().textContent).toBe('redrive_sent');
  });

  it('keeps the conflict message after the refresh removes the row', async () => {
    hoisted.redrive.mockResolvedValue({ success: false, error: 'x', code: 'CONFLICT' });
    render(<Screen ids={['d-1']} gone={new Set(['d-1'])} />);

    await confirmRedrive();

    await waitFor(() => expect(screen.getByTestId('empty')).toBeTruthy());
    expect(live().textContent).toBe('redrive_conflict');
  });

  it('says after a lost answer that the outcome is unknown and shows the current list', async () => {
    hoisted.redrive.mockRejectedValue(new Error('network'));
    render(<Screen ids={['d-1']} gone={new Set(['d-1'])} />);

    await confirmRedrive();

    await waitFor(() => expect(alertRegion().textContent).toBe('redrive_unconfirmed'));
    await waitFor(() => expect(screen.getByTestId('empty')).toBeTruthy());
  });

  it('alerts after a refusal and keeps the row (no refresh)', async () => {
    hoisted.redrive.mockResolvedValue({ success: false, error: 'x', code: 'FORBIDDEN' });
    render(<Screen ids={['d-1']} gone={new Set(['d-1'])} />);

    await confirmRedrive();

    await waitFor(() => expect(alertRegion().textContent).toBe('redrive_error'));
    expect(screen.getByTestId('failed-delivery-redrive-d-1')).toBeTruthy();
  });
});
