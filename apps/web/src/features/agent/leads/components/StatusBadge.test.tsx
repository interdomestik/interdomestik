import { expectStatusPill } from '@/test/status-pill-cases';
import { render, screen } from '@testing-library/react';
import { describe, it } from 'vitest';
import { StatusBadge } from './StatusBadge';

const statusCases = [
  ['new', 'info', 'leads_pro.statuses.new'],
  ['contacted', 'info', 'leads_pro.statuses.contacted'],
  ['payment_pending', 'warning', 'leads_pro.statuses.payment_pending'],
  ['paid', 'success', 'commissions.status.paid'],
  ['converted', 'success', 'leads_pro.statuses.converted'],
  ['lost', 'neutral', 'leads_pro.statuses.lost'],
  ['disqualified', 'neutral', 'leads_pro.statuses.lost'],
  ['expired', 'neutral', 'leads_pro.statuses.expired'],
  ['unknown', 'neutral', 'unknown'],
] as const;

describe('Lead StatusBadge', () => {
  it.each(statusCases)('renders %s with the %s colors and icon', (status, tone, label) => {
    render(<StatusBadge status={status} />);
    expectStatusPill(screen.getByText(label).parentElement, tone);
  });
});
