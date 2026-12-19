import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  SUPPORT_HANDOFF_ATTENTION_RESOLVED_EVENT,
  SupportHandoffAttentionRow,
} from './support-handoff-attention-row';

function renderQueue(isAttentionQueue: boolean) {
  render(
    <div>
      <input aria-label="search" data-testid="search" />
      <div tabIndex={-1} data-testid="staff-support-handoffs-list">
        <SupportHandoffAttentionRow handoffId="handoff-1" isAttentionQueue={isAttentionQueue}>
          <button type="button" data-testid="row-1-action">
            Respond
          </button>
        </SupportHandoffAttentionRow>
        <SupportHandoffAttentionRow handoffId="handoff-2" isAttentionQueue={isAttentionQueue}>
          <button type="button">Other</button>
        </SupportHandoffAttentionRow>
      </div>
    </div>
  );
}

function resolve(handoffId: string) {
  act(() => {
    globalThis.dispatchEvent(
      new CustomEvent(SUPPORT_HANDOFF_ATTENTION_RESOLVED_EVENT, { detail: { handoffId } })
    );
  });
}

describe('SupportHandoffAttentionRow return to the list', () => {
  it('returns focus to the same list when the selected row is resolved', () => {
    renderQueue(true);
    screen.getByTestId('row-1-action').focus();

    resolve('handoff-1');

    expect(screen.getAllByTestId('staff-support-handoffs-row')).toHaveLength(1);
    expect(screen.getByTestId('staff-support-handoffs-list')).toHaveFocus();
  });

  it('never takes focus held elsewhere on the page', () => {
    renderQueue(true);
    screen.getByTestId('search').focus();

    resolve('handoff-1');

    expect(screen.getAllByTestId('staff-support-handoffs-row')).toHaveLength(1);
    expect(screen.getByTestId('search')).toHaveFocus();
  });

  it('keeps rows and focus for another handoff or outside the attention queue', () => {
    renderQueue(false);
    screen.getByTestId('row-1-action').focus();

    resolve('handoff-1');
    resolve('handoff-unknown');

    expect(screen.getAllByTestId('staff-support-handoffs-row')).toHaveLength(2);
    expect(screen.getByTestId('row-1-action')).toHaveFocus();
  });
});
