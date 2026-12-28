import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CaseFactsPanel, CaseNextStepPanel } from './case-record-panels';

describe('case record panels', () => {
  it('names the next step and lets its supplied action run', () => {
    const reply = vi.fn();
    render(
      <CaseNextStepPanel
        title="Next step"
        step="Reply to the member"
        action={
          <button type="button" onClick={reply}>
            Reply
          </button>
        }
      />
    );
    const panel = within(screen.getByRole('region', { name: 'Next step' }));
    expect(panel.getByText('Reply to the member')).toBeVisible();
    fireEvent.click(panel.getByRole('button', { name: 'Reply' }));
    expect(reply).toHaveBeenCalledOnce();
  });

  it('names the facts panel and pairs each term with its supplied value', () => {
    render(
      <CaseFactsPanel
        title="Facts"
        facts={[
          { key: 'branch', label: 'Branch', value: 'Branch A' },
          {
            key: 'updated',
            label: 'Updated',
            value: <time dateTime="2026-12-26">26.12.2026</time>,
          },
        ]}
      />
    );
    const panel = within(screen.getByRole('complementary', { name: 'Facts' }));
    const terms = panel.getAllByRole('term');
    expect(terms.map(term => term.textContent)).toEqual(['Branch', 'Updated']);
    expect(terms.map(term => term.nextElementSibling?.textContent)).toEqual([
      'Branch A',
      '26.12.2026',
    ]);
    expect(panel.getByText('26.12.2026')).toHaveAttribute('datetime', '2026-12-26');
  });
});
