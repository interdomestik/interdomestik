import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { SupportHandoffAttentionRow } from './support-handoff-attention-row';
import { SupportHandoffFollowUpBadge } from './support-handoff-followup-badge';
import { useSupportHandoffRowDetail } from './support-handoff-row-detail';

const badge = (
  <SupportHandoffFollowUpBadge
    collapseLabel="Hide details"
    expandLabel="View details"
    label="Needs follow-up"
  />
);

// Stands in for the row's detail panel: the same shared toggle ref and open state.
function Toggle() {
  const row = useSupportHandoffRowDetail()!;
  return (
    <button
      type="button"
      ref={row.toggleRef}
      aria-expanded={row.isOpen}
      onClick={() => row.setOpen(!row.isOpen)}
      data-testid="staff-support-handoff-detail-toggle"
    >
      {row.isOpen ? 'Hide details' : 'View details'}
    </button>
  );
}

function Queue({ mode }: Readonly<{ mode: 'visible' | 'hidden' }>) {
  return (
    <Activity mode={mode}>
      {['handoff-1', 'handoff-2'].map(id => (
        <SupportHandoffAttentionRow key={id} handoffId={id} isAttentionQueue>
          {badge}
          <Toggle />
        </SupportHandoffAttentionRow>
      ))}
    </Activity>
  );
}

function rows() {
  return screen.getAllByTestId('staff-support-handoffs-row').map(row => within(row));
}

describe('SupportHandoffFollowUpBadge', () => {
  it('stays a static marker outside a queue row', () => {
    render(badge);

    expect(screen.getByTestId('staff-support-handoff-needs-follow-up-badge')).toHaveTextContent(
      'Needs follow-up'
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('moves focus to the detail control of its own row only', async () => {
    render(<Queue mode="visible" />);
    const user = userEvent.setup();
    const [first, second] = rows();

    act(() => second.getByRole('button', { name: 'Needs follow-up: View details' }).focus());
    await user.keyboard('{Enter}');

    expect(second.getByTestId('staff-support-handoff-detail-toggle')).toHaveFocus();
    expect(second.getByTestId('staff-support-handoff-detail-toggle')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(first.getByTestId('staff-support-handoff-detail-toggle')).not.toHaveFocus();
  });

  it('names the action the detail control will take once the details are open', () => {
    render(<Queue mode="visible" />);
    const [first, second] = rows();
    fireEvent.click(second.getByTestId('staff-support-handoff-detail-toggle'));

    const open = second.getByTestId('staff-support-handoff-needs-follow-up-badge');
    expect(open).toHaveAccessibleName('Needs follow-up: Hide details');
    fireEvent.click(open);
    expect(second.getByRole('button', { name: 'Hide details' })).toHaveFocus();
    expect(first.getByTestId('staff-support-handoff-needs-follow-up-badge')).toHaveAccessibleName(
      'Needs follow-up: View details'
    );
  });

  it('keeps working buttons when the cached queue is revealed again', () => {
    function App() {
      const [mode, setMode] = useState<'visible' | 'hidden'>('visible');
      return (
        <>
          <button type="button" onClick={() => setMode(mode === 'visible' ? 'hidden' : 'visible')}>
            Switch route
          </button>
          <Queue mode={mode} />
        </>
      );
    }
    render(<App />);
    const switchRoute = screen.getByRole('button', { name: 'Switch route' });
    fireEvent.click(switchRoute);
    expect(screen.getAllByTestId('staff-support-handoffs-row')[0]).not.toBeVisible();
    fireEvent.click(switchRoute);

    const badges = screen.getAllByTestId('staff-support-handoff-needs-follow-up-badge');
    expect(badges.map(node => node.tagName)).toEqual(['BUTTON', 'BUTTON']);
    const [, second] = rows();
    fireEvent.click(second.getByRole('button', { name: 'Needs follow-up: View details' }));
    expect(second.getByTestId('staff-support-handoff-detail-toggle')).toHaveFocus();
  });
});
