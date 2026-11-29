import { expectStatusPill, statusTones } from '@/test/status-pill-cases';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OpsStatusBadge, toOpsBadgeVariant } from './OpsStatusBadge';

const statusCases = [
  ['approved', 'success'],
  ['succeeded', 'success'],
  ['paid', 'success'],
  ['active', 'success'],
  ['rejected', 'danger'],
  ['failed', 'danger'],
  ['cancelled', 'danger'],
  ['banned', 'danger'],
  ['pending', 'warning'],
  ['submitted', 'warning'],
  ['reviewing', 'warning'],
  ['needs_info', 'info'],
  ['info', 'info'],
  ['unknown', 'neutral'],
  [null, 'neutral'],
] as const;

describe('OpsStatusBadge', () => {
  it.each(statusCases)('renders %s with the %s colors and icon', (status, tone) => {
    render(<OpsStatusBadge label="Operation status" variant={toOpsBadgeVariant(status)} />);
    const pill = screen.getByTestId('ops-status-badge');
    expect(pill).toHaveTextContent('Operation status');
    expectStatusPill(pill, tone);
  });

  it.each([...statusTones, undefined])('renders the %s variant', variant => {
    render(<OpsStatusBadge label="Operation status" variant={variant} />);
    expectStatusPill(screen.getByTestId('ops-status-badge'), variant ?? 'neutral');
  });
});
