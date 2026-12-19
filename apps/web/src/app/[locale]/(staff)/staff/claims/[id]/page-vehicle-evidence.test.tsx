import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  readAssignedVehicleCandidateDocuments as candidatesMock,
  readAssignedVehicleTransitionEvidence as vehicleEvidenceMock,
} from './page-vehicle-evidence-mock';
import { hoisted, renderPage } from './page-test-support';

vi.mock('./vehicle-transition-evidence', () => ({
  VehicleTransitionEvidence: ({
    documents,
    evidence,
    retryHref,
  }: {
    documents: { id: string }[] | null;
    evidence: unknown;
    retryHref?: string;
  }) => (
    <div
      data-testid="vehicle-transition-evidence"
      data-read-failed={documents === null || evidence === null}
      data-documents={documents === null ? '' : documents.map(document => document.id).join(',')}
      data-retry-href={retryHref}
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
    await renderPage('en', { correspondencePage: '2', evidencePage: '3' });
    const panel = screen.getByTestId('vehicle-transition-evidence');
    expect(panel).toHaveAttribute('data-read-failed', 'true');
    // 1a w54: the retry reloads this same case with both register pages kept.
    expect(panel).toHaveAttribute(
      'data-retry-href',
      '/en/staff/claims/claim-1?correspondencePage=2&evidencePage=3'
    );
    expect(screen.queryByText('private server failure')).not.toBeInTheDocument();
  });

  it('builds the panel documents from the one candidate read, never from the picker list', async () => {
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, ...{ category: 'vehicle' } },
    });
    hoisted.getRegisterPickerDocumentsMock.mockResolvedValueOnce([
      { id: 'picker-1', name: 'Old' },
    ] as never);
    candidatesMock.mockResolvedValueOnce([
      { id: 'candidate-1', name: 'Shown', version: `document-sha256:${'a'.repeat(64)}` },
    ]);
    await renderPage();
    expect(candidatesMock).toHaveBeenCalledExactlyOnceWith({
      authority: hoisted.current.authority,
      claimId: 'claim-1',
    });
    expect(screen.getByTestId('vehicle-transition-evidence')).toHaveAttribute(
      'data-documents',
      'candidate-1'
    );
  });

  it('keeps a failed candidate read distinct from an empty document list', async () => {
    const detail = await hoisted.getStaffClaimDetailMock.getMockImplementation()!();
    hoisted.getStaffClaimDetailMock.mockResolvedValueOnce({
      ...detail,
      claim: { ...detail.claim, ...{ category: 'vehicle' } },
    });
    candidatesMock.mockRejectedValueOnce(new Error('private server failure'));
    await renderPage();
    expect(screen.getByTestId('vehicle-transition-evidence')).toHaveAttribute(
      'data-read-failed',
      'true'
    );
  });
});
