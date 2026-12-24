import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The harness registers every seam, so it must be imported before the runtime graph below.
// prettier-ignore
import { ACKNOWLEDGED, AUTH_REQUIRED, ANONYMOUS_SETTLED, OWNER_A, OWNER_B, SIGN_IN_OK, VEHICLE_FACTS, continuityBoundary, deferred, expectNoSavedReceipt, expectSaveState, openSecureSave, organizerNode, prepareVehicleReport, publishSession, reportedFacts, requestCode, resetContinuityBoundary, saveStatus, settleHeld, settledOwner, submitCode, type SessionUser } from '@/test/free-start-verified-continuity-harness';

import * as admission from './free-start-intake-shell/draft-lifecycle-admission';
import { HomePageRuntime } from './home-page-runtime';

const h = continuityBoundary();

// prettier-ignore
const renderPublicHome = () => render(<HomePageRuntime countryTenantId={null} defaultPublicTenantId="tenant_ks" locale="en" neutralOtpHost={location.host} publicIntakeOpen salesOpen uiV2Enabled />);

const OWNER_A_OTHER_TENANT = { ...OWNER_A, tenantId: 'tenant_mk' };
const accountReceipt = (owner: SessionUser, emailVerified = true) => ({
  ok: true,
  emailVerified,
  expectedContext: { ownerUserId: owner.id, tenantId: owner.tenantId },
});

async function holdOtpDiscovery(...reads: Promise<unknown>[]) {
  const home = renderPublicHome();
  await publishSession(h, ANONYMOUS_SETTLED);
  await prepareVehicleReport();
  await openSecureSave();
  await requestCode();
  for (const read of reads) h.account.mockReturnValueOnce(read);
  const count = h.account.mock.calls.length;
  await submitCode();
  expect(h.account).toHaveBeenCalledTimes(count + 1);
  return { home, count };
}

async function holdSuccessorDiscovery() {
  const original = deferred<unknown>();
  const presentation = deferred<unknown>();
  const successor = deferred<unknown>();
  const { home, count } = await holdOtpDiscovery(
    original.promise,
    presentation.promise,
    successor.promise
  );
  await publishSession(h, settledOwner(OWNER_A));
  expect(h.account).toHaveBeenCalledTimes(count + 2);
  await settleHeld(original, accountReceipt(OWNER_A));
  expect(h.account).toHaveBeenCalledTimes(count + 3);
  expect(h.create).not.toHaveBeenCalled();
  return { count, home, presentation, successor };
}

describe('mounted verified-save continuity across session publication', () => {
  beforeEach(resetContinuityBoundary);

  it('saves once when the first matching owner arrives during OTP account discovery', async () => {
    const original = deferred<unknown>();
    const presentation = deferred<unknown>();
    const successor = deferred<unknown>();
    const created = deferred<typeof ACKNOWLEDGED>();
    const expectedContext = { ownerUserId: OWNER_A.id, tenantId: OWNER_A.tenantId };
    const account = { ok: true, emailVerified: true, expectedContext };
    h.create.mockReturnValueOnce(created.promise);
    renderPublicHome();
    await publishSession(h, ANONYMOUS_SETTLED);
    await prepareVehicleReport();
    await openSecureSave();
    await requestCode();
    h.account
      .mockReturnValueOnce(original.promise)
      .mockReturnValueOnce(presentation.promise)
      .mockReturnValueOnce(successor.promise);
    const reads = h.account.mock.calls.length;
    await submitCode();
    expect(h.account).toHaveBeenCalledTimes(reads + 1);
    const organizer = organizerNode();

    await publishSession(h, settledOwner(OWNER_A));
    expect(h.account).toHaveBeenCalledTimes(reads + 2);
    expect(organizerNode()).toBe(organizer);
    expect(reportedFacts()).not.toBeNull();
    await settleHeld(original, account);
    expect(h.create).not.toHaveBeenCalled();

    await settleHeld(successor, account);
    expect(h.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ expectedContext, category: 'vehicle', ...VEHICLE_FACTS })
    );
    expect(h.account).toHaveBeenCalledTimes(reads + 3);
    expect(saveStatus()).toHaveAttribute('data-state', 'saving');
    await settleHeld(presentation, account);
    await settleHeld(created, ACKNOWLEDGED);
    await expectSaveState('saved');
    expect(h.create).toHaveBeenCalledOnce();
  });

  it('saves once when the first matching owner arrives before the OTP response', async () => {
    const signingIn = deferred<typeof SIGN_IN_OK>();
    const presentation = deferred<unknown>();
    const receipt = deferred<unknown>();
    const created = deferred<typeof ACKNOWLEDGED>();
    h.signIn.mockReturnValueOnce(signingIn.promise);
    h.create.mockReturnValueOnce(created.promise);
    renderPublicHome();
    await publishSession(h, ANONYMOUS_SETTLED);
    await prepareVehicleReport();
    await openSecureSave();
    await requestCode();
    await submitCode();
    const organizer = organizerNode();
    const count = h.account.mock.calls.length;
    h.account.mockReturnValueOnce(presentation.promise).mockReturnValueOnce(receipt.promise);
    await publishSession(h, settledOwner(OWNER_A));
    expect(h.account).toHaveBeenCalledTimes(count + 1);
    expect(organizerNode()).toBe(organizer);
    await settleHeld(signingIn, SIGN_IN_OK);
    expect(h.create).not.toHaveBeenCalled();

    const matching = accountReceipt(OWNER_A);
    await settleHeld(receipt, matching);
    expect(h.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ expectedContext: matching.expectedContext, ...VEHICLE_FACTS })
    );
    expect(h.account).toHaveBeenCalledTimes(count + 2);
    expect(saveStatus()).toHaveAttribute('data-state', 'saving');
    await settleHeld(presentation, matching);
    await settleHeld(created, ACKNOWLEDGED);
    await expectSaveState('saved');
  });

  it.each([OWNER_B, OWNER_A_OTHER_TENANT])(
    'does not rediscover for the first presentation of $id / $tenantId',
    async owner => {
      const original = deferred<unknown>();
      const presentation = deferred<unknown>();
      const { count } = await holdOtpDiscovery(original.promise, presentation.promise);
      await publishSession(h, settledOwner(owner));
      expect(h.account).toHaveBeenCalledTimes(count + 2);
      await settleHeld(original, accountReceipt(OWNER_A));
      await settleHeld(presentation, accountReceipt(owner));
      expect(h.account).toHaveBeenCalledTimes(count + 2);
      expect(h.create).not.toHaveBeenCalled();
      await expectNoSavedReceipt();
    }
  );

  it.each([
    ['unverified', accountReceipt(OWNER_A, false)],
    ['signed out', AUTH_REQUIRED],
    ['another user', accountReceipt(OWNER_B)],
    ['another tenant', accountReceipt(OWNER_A_OTHER_TENANT)],
  ])('does not rediscover when the discarded receipt is %s', async (_reason, receipt) => {
    const original = deferred<unknown>();
    const presentation = deferred<unknown>();
    const { count } = await holdOtpDiscovery(original.promise, presentation.promise);
    await publishSession(h, settledOwner(OWNER_A));
    await settleHeld(original, receipt);
    await settleHeld(presentation, accountReceipt(OWNER_A));
    expect(h.account).toHaveBeenCalledTimes(count + 2);
    expect(h.create).not.toHaveBeenCalled();
  });

  it.each([
    ['unverified', accountReceipt(OWNER_A, false)],
    ['signed out', AUTH_REQUIRED],
    ['another user', accountReceipt(OWNER_B)],
    ['another tenant', accountReceipt(OWNER_A_OTHER_TENANT)],
  ])('does not store if successor discovery is %s', async (_reason, receipt) => {
    const { count, presentation, successor } = await holdSuccessorDiscovery();
    await settleHeld(successor, receipt);
    await settleHeld(presentation, accountReceipt(OWNER_A));
    expect(h.account).toHaveBeenCalledTimes(count + 3);
    expect(h.create).not.toHaveBeenCalled();
    await expectNoSavedReceipt();
  });

  it.each([
    ['sign-out', ANONYMOUS_SETTLED],
    ['a second owner change', settledOwner(OWNER_B)],
  ])('does not store a late successor after %s', async (_reason, session) => {
    const { presentation, successor } = await holdSuccessorDiscovery();
    await publishSession(h, session);
    await settleHeld(successor, accountReceipt(OWNER_A));
    await settleHeld(presentation, accountReceipt(OWNER_A));
    expect(h.create).not.toHaveBeenCalled();
    await expectNoSavedReceipt();
  });

  it('does not store a late successor after a newer Manage command', async () => {
    const { count, presentation, successor } = await holdSuccessorDiscovery();
    const manage = deferred<unknown>();
    h.account.mockReturnValueOnce(manage.promise);
    fireEvent.click(screen.getByTestId('free-start-manage-open'));
    expect(h.account).toHaveBeenCalledTimes(count + 4);
    await settleHeld(successor, accountReceipt(OWNER_A));
    await settleHeld(presentation, accountReceipt(OWNER_A));
    await settleHeld(manage, accountReceipt(OWNER_A));
    expect(h.create).not.toHaveBeenCalled();
    await expectNoSavedReceipt();
  });

  it('does not store a late successor after unmount', async () => {
    const { home, presentation, successor } = await holdSuccessorDiscovery();
    home.unmount();
    await settleHeld(successor, accountReceipt(OWNER_A));
    await settleHeld(presentation, accountReceipt(OWNER_A));
    expect(h.create).not.toHaveBeenCalled();
  });

  it('does not store when restoration refuses verified successor admission', async () => {
    const { presentation, successor } = await holdSuccessorDiscovery();
    const restore = vi.spyOn(admission, 'restoreDraftAdmission').mockResolvedValueOnce(false);
    try {
      await settleHeld(successor, accountReceipt(OWNER_A));
      expect(restore).toHaveBeenCalledOnce();
      await settleHeld(presentation, accountReceipt(OWNER_A));
      expect(h.create).not.toHaveBeenCalled();
      await expectNoSavedReceipt();
    } finally {
      restore.mockRestore();
    }
  });

  it('keeps a superseded successor out of admission while restoration is pending', async () => {
    const { home, presentation, successor } = await holdSuccessorDiscovery();
    const resume = deferred<void>();
    const stillCurrent = vi.fn();
    const restore = vi
      .spyOn(admission, 'restoreDraftAdmission')
      .mockImplementationOnce(async (_editor, current) => {
        await resume.promise;
        const admitted = current();
        stillCurrent(admitted);
        return admitted;
      });
    try {
      await settleHeld(successor, accountReceipt(OWNER_A));
      expect(restore).toHaveBeenCalledOnce();
      expect(h.create).not.toHaveBeenCalled();
      home.unmount();
      await settleHeld(resume, undefined);
      await settleHeld(presentation, accountReceipt(OWNER_A));
      expect(stillCurrent).toHaveBeenCalledExactlyOnceWith(false);
      expect(h.create).not.toHaveBeenCalled();
    } finally {
      restore.mockRestore();
    }
  });
});
