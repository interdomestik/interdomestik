import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => `t:${key}`,
}));
vi.mock('./QueueItem', () => ({
  QueueItem: ({
    label,
    testId,
    rightElement,
  }: {
    label: string;
    testId: string;
    rightElement?: React.ReactNode;
  }) => (
    <div data-testid={testId}>
      {label}
      {rightElement}
    </div>
  ),
}));

import { QueueSidebar } from './QueueSidebar';

const kpis = {
  slaBreach: 0,
  unassigned: 0,
  stuck: 0,
  totalOpen: 3,
  waitingOnMember: 0,
  assignedToMe: 0,
  needsAction: 1,
};

describe('QueueSidebar', () => {
  it('localizes the unnamed-staff label and the needs-action hint', () => {
    render(
      <QueueSidebar
        kpis={kpis}
        assignees={[{ staffId: 's1', name: null, email: null, countOpen: 2, countNeedsAction: 1 }]}
      />
    );
    const row = screen.getByTestId('queue-staff-s1');
    expect(row.textContent).toContain('t:queue.unknown_staff');
    expect(row.textContent).not.toContain('Unknown Staff');
    expect(row.querySelector('[title]')?.getAttribute('title')).toBe('t:queue.needs_action');
  });
});
