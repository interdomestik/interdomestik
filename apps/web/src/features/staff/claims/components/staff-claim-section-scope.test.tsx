import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StaffClaimSectionScope } from './staff-claim-section-scope';

const messagesId = 'staff-claim-messages';
const hash = '#' + messagesId;
const destinations = [messagesId];

function workspace() {
  return (
    <>
      <div hidden id="staff-case-workspace">
        <section id={messagesId} tabIndex={-1}>
          Hidden messages
        </section>
      </div>
      <StaffClaimSectionScope queueDestinations={destinations}>
        <a href={hash} data-claim-row-jump="section" data-testid="staff-claim-messages-entry">
          Open messages
        </a>
        <section id={messagesId} data-claim-first-row data-testid="visible-messages">
          <details data-case-disclosure>
            <summary>Compose</summary>
            <textarea aria-label="Reply" />
          </details>
        </section>
      </StaffClaimSectionScope>
    </>
  );
}

it('opens the visible Messages row before focusing it on arrival beside a hidden copy', async () => {
  const original = location.href;
  history.replaceState(history.state, '', hash);
  try {
    render(workspace());
    const target = screen.getByTestId('visible-messages');
    const focused = vi.fn(() =>
      expect(target.querySelector('details')).toHaveProperty('open', true)
    );
    target.addEventListener('focus', focused);
    await waitFor(() => expect(target).toHaveFocus());
    expect(focused).toHaveBeenCalledTimes(1);
  } finally {
    history.replaceState(history.state, '', original);
  }
});

it('opens and focuses the visible Messages section on every shortcut press', () => {
  const original = location.href;
  const entries = history.length;
  render(workspace());
  const link = screen.getByTestId('staff-claim-messages-entry');
  const target = screen.getByTestId('visible-messages');
  const row = target.querySelector('details')!;
  const focused = vi.fn(() => expect(row.open).toBe(true));
  target.addEventListener('focus', focused);

  try {
    for (const presses of [1, 2]) {
      row.open = false;
      link.focus();
      expect(fireEvent.click(link)).toBe(false);
      expect(target).toHaveFocus();
      expect(location.hash).toBe(hash);
      expect(history).toHaveLength(entries);
      expect(focused).toHaveBeenCalledTimes(presses);
    }
  } finally {
    history.replaceState(history.state, '', original);
  }
});
