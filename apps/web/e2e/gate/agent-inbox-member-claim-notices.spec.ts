import { dbAdmin, notifications } from '@interdomestik/database';
import { inArray } from 'drizzle-orm';

import { expect, test } from '../fixtures/auth.fixture';
import { credsFor } from '../fixtures/auth-users';
import { getProjectUrlInfo, ipForRole } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { withFormerMemberAgent } from './agent-inbox-member-claim-notices.fixture';

// Owner R-37 (2026-12-08): attribution never grants claim access. An account that held `member`
// and now holds `agent` keeps its stored claim notices but neither reads nor acknowledges them.
test.describe('Agent inbox after a member to agent role change', () => {
  // The spec signs in its own synthetic account; it never consumes cached gate identities.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('hides member-claim notices and leaves them unread on mark-all', async ({ page }, info) => {
    test.setTimeout(180_000);
    await withFormerMemberAgent(info.project.name, async fixture => {
      const { origin } = getProjectUrlInfo(info, null);
      await page.context().clearCookies();
      const login = await page.request.post(`${origin}/api/auth/sign-in/email`, {
        data: {
          email: fixture.email,
          password: credsFor('agent', info.project.name.includes('mk') ? 'mk' : 'ks').password,
        },
        headers: {
          Origin: origin,
          'x-forwarded-for': ipForRole('agent'),
          ...info.project.use.extraHTTPHeaders,
        },
      });
      expect(login.ok()).toBeTruthy();
      expect((await login.json()).user.id).toBe(fixture.userId);

      await gotoApp(page, routes.agentMembers(info), info, { marker: 'agent-members-ready' });
      await page.getByTestId('notification-center-trigger').click();

      // The bell renders generic copy, not the stored title. The synthetic account owns exactly
      // three notices (two member-claim, one `/dashboard` control), so exactly one item is the
      // control: both claim rows, including the `new_message` one, are absent.
      const items = page.locator('[data-testid^="notification-item-"]');
      await expect(page.getByTestId('notification-item-new_message')).toHaveCount(1);
      await expect(items).toHaveCount(1);
      await expect(page.getByText(fixture.claimTitle)).toHaveCount(0);
      await expect(page.getByText(fixture.typedClaimTitle)).toHaveCount(0);
      await expect(page.getByTestId('notification-item-claim_status_changed')).toHaveCount(0);
      await expect(page.locator('a[href*="/member/claims"]')).toHaveCount(0);
      await expect(page.locator('a[href*="/dashboard/claims/"]')).toHaveCount(0);

      await page.getByTestId('notification-mark-all').click();
      const stored = () =>
        dbAdmin
          .select({ id: notifications.id, isRead: notifications.isRead })
          .from(notifications)
          .where(inArray(notifications.id, [fixture.controlId, ...fixture.claimIds]));
      await expect
        .poll(async () => (await stored()).find(row => row.id === fixture.controlId)?.isRead)
        .toBe(true);
      // Bulk acknowledgement never touched the claim rows.
      const rows = await stored();
      expect(rows.filter(row => fixture.claimIds.includes(row.id)).map(row => row.isRead)).toEqual([
        false,
        false,
      ]);
    });
  });
});
