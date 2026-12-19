import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

describe('QueueSidebar mobile disclosure', () => {
  const QUEUE_IDS = [
    'queue-all',
    'queue-needs-action',
    'queue-sla-breach',
    'queue-unassigned',
    'queue-stuck',
    'queue-waiting-member',
    'queue-mine',
    'queue-assignee-unassigned',
    'queue-staff-s1',
  ];

  function renderSidebar() {
    render(
      <QueueSidebar
        kpis={kpis}
        assignees={[
          { staffId: 's1', name: 'Staff One', email: null, countOpen: 2, countNeedsAction: 0 },
        ]}
      />
    );
    return {
      toggle: screen.getByRole('button', { name: 't:filter' }),
      sidebar: screen.getByTestId('queue-sidebar'),
    };
  }

  it('starts closed below md and controls the single existing sidebar', () => {
    const { toggle, sidebar } = renderSidebar();

    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(sidebar.id).not.toBe('');
    expect(toggle.getAttribute('aria-controls')).toBe(sidebar.id);
    expect(sidebar.className).toContain('hidden');
    expect(sidebar.className).not.toMatch(/(^|\s)block(\s|$)/);
  });

  it('opens and closes the same sidebar by click and by keyboard', async () => {
    const user = userEvent.setup();
    const { toggle, sidebar } = renderSidebar();

    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(sidebar.className).toMatch(/(^|\s)block(\s|$)/);
    expect(sidebar.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(screen.getByTestId('queue-sidebar')).toBe(sidebar);

    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(sidebar.className).toMatch(/(^|\s)hidden(\s|$)/);

    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard(' ');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps every queue link exactly once inside the one sidebar in both states', async () => {
    const user = userEvent.setup();
    const { toggle, sidebar } = renderSidebar();

    for (const state of ['closed', 'open']) {
      if (state === 'open') await user.click(toggle);
      expect(screen.getAllByTestId('queue-sidebar')).toHaveLength(1);
      for (const id of QUEUE_IDS) {
        const items = screen.getAllByTestId(id);
        expect(items).toHaveLength(1);
        expect(sidebar.contains(items[0])).toBe(true);
        expect(toggle.contains(items[0])).toBe(false);
      }
    }
  });

  it('keeps the desktop contract: toggle hidden from md, sidebar always shown there', async () => {
    const user = userEvent.setup();
    const { toggle, sidebar } = renderSidebar();
    const desktop = ['md:block', 'md:w-60', 'md:border-r', 'md:py-4', 'md:pr-4'];

    expect(toggle.parentElement?.className).toContain('md:hidden');
    for (const cls of desktop) expect(sidebar.className).toContain(cls);

    await user.click(toggle);
    for (const cls of desktop) expect(sidebar.className).toContain(cls);
    expect(sidebar.className).toContain('max-h-[40vh]');
    expect(sidebar.className).toContain('overflow-y-auto');
    expect(toggle.className).toContain('min-h-11');
  });
});
