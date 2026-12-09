import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hoisted, renderPage } from './page-test-support';

const OPEN_STATUSES = [
  'submitted',
  'submitted_to_airline',
  'verification',
  'evaluation',
  'negotiation',
  'court',
];
const FORM_CASES: Array<[staffId: string, status: string, visible: boolean]> = [
  ...OPEN_STATUSES.map((status): [string, string, boolean] => ['staff-1', status, true]),
  ...['draft', 'resolved', 'rejected'].map((status): [string, string, boolean] => [
    'staff-1',
    status,
    false,
  ]),
  ['other-staff', 'verification', false],
  ['other-staff', 'negotiation', false],
];

describe('StaffClaimDetailsPage information request form', () => {
  it.each(FORM_CASES)(
    'shows the information form only to the assignee of an open case (%s, %s)',
    async (staffId, status, visible) => {
      const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
      hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
        ...detail,
        claim: { ...detail.claim, staffId: String(staffId), status: String(status) },
      });
      await renderPage();
      expect(screen.queryByTestId('staff-information-request-form') !== null).toBe(visible);
    }
  );
});
