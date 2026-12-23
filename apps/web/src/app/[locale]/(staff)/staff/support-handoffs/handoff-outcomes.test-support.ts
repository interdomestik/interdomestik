import { screen, within } from '@testing-library/react';
import { queueItem } from './_core.entry.test-support';

export const STALE = { success: false, code: 'CONFLICT', error: 'Conflict' };
export const DENIED = { success: false, code: 'FORBIDDEN', error: 'Forbidden' };
export const FAILED = {
  success: false,
  code: 'INTERNAL_SERVER_ERROR',
  error: 'Internal Server Error',
};
export const mine = {
  ...queueItem,
  needsFollowUp: true,
  staffId: 'staff-1',
  status: 'accepted',
} as const;
export const second = { ...mine, id: 'handoff-2', subject: 'Second request' };

export function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

/** The outcomes above the rows, as the live region announces them. */
export const alerts = () =>
  within(screen.getByTestId('staff-support-handoffs-list'))
    .queryAllByRole('alert')
    .map(alert => alert.textContent);
export const announced = (subject: string, label: string, message: string) =>
  `${subject} · ${queueItem.member.name}. ${label}: ${message}`;
export const rows = () => screen.getAllByTestId('staff-support-handoffs-row');
export const inRow = (index: number) => within(rows()[index]);
export const version = (form: HTMLElement) => form.querySelector('input[name="expectedVersion"]');
