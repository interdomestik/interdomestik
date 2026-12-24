import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ACKNOWLEDGED,
  CONTINUATION_HREF,
  OWNER_A,
  OWNER_B,
  continuation,
  continuityBoundary,
  expectSaveState,
  heroCopy,
  prepareVehicleReport,
  publishSession,
  reportedFacts,
  resetContinuityBoundary,
  savedVehicleDraft,
  settledOwner,
} from '@/test/free-start-verified-continuity-harness';
import { HomePageRuntime } from './home-page-runtime';
const h = continuityBoundary();
const renderPublicHome = () =>
  render(
    <HomePageRuntime
      countryTenantId={null}
      defaultPublicTenantId="tenant_ks"
      locale="en"
      neutralOtpHost={location.host}
      publicIntakeOpen
      salesOpen
      uiV2Enabled
    />
  );
describe('verified account arrival', () => {
  beforeEach(resetContinuityBoundary);
  it('keeps an authenticated arrival blank until facts, then saves without OTP', async () => {
    h.set(settledOwner(OWNER_A));
    renderPublicHome();
    await waitFor(() => expect(h.list).toHaveBeenCalledOnce());
    expect(h.create).not.toHaveBeenCalled();
    h.create.mockResolvedValueOnce(ACKNOWLEDGED);
    h.update.mockImplementation(async input => ({
      ok: true,
      draft: { ...ACKNOWLEDGED.draft, ...input, version: input.expectedVersion + 1 },
    }));
    await prepareVehicleReport();
    await expectSaveState('saved');
    expect(h.create).toHaveBeenCalledOnce();
    expect(h.send).not.toHaveBeenCalled();
    expect(h.signIn).not.toHaveBeenCalled();
    expect(h.submit).not.toHaveBeenCalled();
    expect(continuation()).toHaveAttribute('href', CONTINUATION_HREF);
    expect(screen.getByTestId('public-entry-hero')).toHaveTextContent(heroCopy.memberTitle);

    expect(localStorage).toHaveLength(0);

    expect(reportedFacts()).toBeVisible();
    const refused = { ...settledOwner(OWNER_A), error: { status: 403 } };
    await publishSession(h, refused);
    expect(reportedFacts()).toBeNull();
    expect(continuation()).toBeNull();
  });

  it.each(
    [OWNER_A, OWNER_B].flatMap(next => [
      { next, outcome: 'refetch', error: null },
      { next, outcome: '503', error: { status: 503 } },
      { next, outcome: 'offline', error: new TypeError('offline') },
    ])
  )('waits through $outcome for fresh confirmation of $next.id', async ({ next, error }) => {
    const first = savedVehicleDraft();
    const second = savedVehicleDraft({
      id: '33333333-3333-4333-8333-333333333333',
      summary: 'Member B vehicle damage.',
    });
    function provide(owner: typeof OWNER_A, draft: typeof first) {
      const expectedContext = { ownerUserId: owner.id, tenantId: owner.tenantId };
      h.list.mockResolvedValue({ ok: true, items: [draft], nextCursor: null, expectedContext });
      h.resume.mockResolvedValue({ ok: true, draft, expectedContext });
    }

    const cached = settledOwner(OWNER_A);
    h.set(cached);
    provide(OWNER_A, first);
    renderPublicHome();
    expect(await screen.findByText(first.summary)).toBeVisible();
    const failed = { ...cached, error, isRefetching: false };
    if (error) {
      await publishSession(h, failed);
      expect(reportedFacts()).toBeVisible();
    }
    const refused = { ...cached, error: { status: 403 } };
    await publishSession(h, refused);
    expect(reportedFacts()).toBeNull();

    const refetch = { ...cached, error: null, isRefetching: true };
    await publishSession(h, refetch);
    expect(reportedFacts()).toBeNull();
    if (error) {
      await publishSession(h, failed);
      expect(reportedFacts()).toBeNull();
    }
    expect(h.resume).toHaveBeenCalledOnce();

    const draft = next === OWNER_A ? first : second;
    provide(next, draft);
    await publishSession(h, settledOwner(next));
    expect(await screen.findByText(draft.summary)).toBeVisible();
    if (next === OWNER_B) expect(reportedFacts()).toBeNull();
  });
});
