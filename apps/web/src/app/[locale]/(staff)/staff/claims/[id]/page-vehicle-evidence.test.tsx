import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  readAssignedVehicleDocumentVersions as versionsMock,
  readAssignedVehicleTransitionEvidence as vehicleEvidenceMock,
} from './page-vehicle-evidence-mock';
import { hoisted, renderPage } from './page-test-support';

vi.mock('./vehicle-transition-evidence', () => ({
  VehicleTransitionEvidence: ({
    documents,
    evidence,
  }: {
    documents: unknown;
    evidence: unknown;
  }) => (
    <div
      data-testid="vehicle-transition-evidence"
      data-read-failed={documents === null || evidence === null}
    />
  ),
}));

describe('vehicle evidence page admission', () => {
  it.each([
    ['staff-1', 'vehicle', true],
    ['staff-1', ' VEHICLE_DAMAGE ', true],
    ['staff-1', 'car_damage', true],
    ['staff-1', 'injury', false],
    ['staff-1', 'invalidity', false],
    ['other-staff', 'vehicle', false],
  ])('assigned principal %s on %s has controls=%s', async (staffId, category, visible) => {
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, staffId, ...{ category } },
    });
    await renderPage();
    expect(screen.queryByTestId('vehicle-transition-evidence') !== null).toBe(visible);
    expect(vehicleEvidenceMock).toHaveBeenCalledTimes(visible ? 1 : 0);
    if (visible)
      expect(vehicleEvidenceMock).toHaveBeenCalledWith({
        authority: hoisted.current.authority,
        claimId: 'claim-1',
      });
  });

  it('keeps a failed evidence read distinct from an empty evidence list', async () => {
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, ...{ category: 'vehicle' } },
    });
    vehicleEvidenceMock.mockRejectedValueOnce(new Error('private server failure'));
    await renderPage();
    expect(screen.getByTestId('vehicle-transition-evidence')).toHaveAttribute(
      'data-read-failed',
      'true'
    );
    expect(screen.queryByText('private server failure')).not.toBeInTheDocument();
  });

  it('reads the shown document versions for the candidate documents only for the assigned staff', async () => {
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, ...{ category: 'vehicle' } },
    });
    await renderPage();
    expect(versionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ authority: hoisted.current.authority, claimId: 'claim-1' })
    );
  });

  it('keeps a failed document version read distinct from an empty document list', async () => {
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, ...{ category: 'vehicle' } },
    });
    versionsMock.mockRejectedValueOnce(new Error('private server failure'));
    await renderPage();
    expect(screen.getByTestId('vehicle-transition-evidence')).toHaveAttribute(
      'data-read-failed',
      'true'
    );
  });
});
