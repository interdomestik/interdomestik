import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CashVerificationDetailsDTO } from '../server/types';
import { VerificationSummary } from './VerificationSummary';

vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
}));

const payment = (status: string, isResubmission: boolean) =>
  ({
    firstName: 'Ana',
    lastName: 'Test',
    email: 'ana@example.com',
    status,
    isResubmission,
  }) as CashVerificationDetailsDTO;

afterEach(cleanup);

describe('VerificationSummary status', () => {
  it('names a resubmitted payment the way the list does', () => {
    render(<VerificationSummary data={payment('pending', true)} />);
    expect(screen.getByText('admin.leads.status.resubmitted')).toBeInTheDocument();
    expect(screen.queryByText('admin.leads.status.pending')).not.toBeInTheDocument();
  });

  it.each([
    ['pending', false],
    ['succeeded', true],
    ['rejected', true],
    ['needs_info', true],
  ])('keeps %s (resubmission %s) under its own status', (status, isResubmission) => {
    render(<VerificationSummary data={payment(status, isResubmission)} />);
    expect(screen.getByText(`admin.leads.status.${status}`)).toBeInTheDocument();
  });
});
