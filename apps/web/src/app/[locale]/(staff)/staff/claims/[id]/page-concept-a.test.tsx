import './page-vehicle-mocks.setup';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  LOCALES,
  claimText,
  hoisted,
  regionNode,
  renderWorkspacePage,
} from './page-workspace-test-support';

vi.unmock('next-intl');

describe('Concept A staff case guidance', () => {
  it.each(LOCALES)(
    'supplies both audiences without a static staff-only notice (%s)',
    async locale => {
      await renderWorkspacePage(locale);

      const conversation = within(regionNode('staff-claim-messages'));
      const panel = conversation.getByTestId('staff-claim-messaging-panel');
      const internal = claimText(locale, 'details.workspace.internal_note_guidance');
      expect(conversation.queryByText(internal)).not.toBeInTheDocument();
      expect(panel).toHaveAttribute('data-allow-internal', 'true');
      expect(panel).toHaveAttribute('data-internal', internal);
      expect(panel).toHaveAttribute(
        'data-public',
        claimText(locale, 'staff_actions.status_update.visible_to_member')
      );
      expect(
        within(regionNode('staff-claim-handling')).queryByTestId(
          'staff-claim-internal-note-guidance'
        )
      ).not.toBeInTheDocument();
    }
  );

  it.each([false, true])(
    'explains the two actions only with assignment options (%s)',
    async available => {
      hoisted.getStaffAssignmentOptionsMock.mockResolvedValueOnce(
        available ? [{ id: 'staff-2', label: 'Office colleague' }] : []
      );
      await renderWorkspacePage('en');

      expect(screen.queryByTestId('staff-claim-reassignment-guidance') !== null).toBe(available);
      if (available) {
        expect(screen.getByTestId('staff-claim-reassignment-guidance')).toHaveTextContent(
          claimText('en', 'details.workspace.reassignment_guidance')
        );
      }
    }
  );
});
