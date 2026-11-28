import { createHash, randomUUID } from 'node:crypto';
import { routes } from '../routes';
import { expect, test } from './door.fixture';
import { clickPrivateDoorLink, withPrivateCredentialStep } from './private-credential.fixture';

test('the isolated tracking link serves only status to a signed-out visitor', async ({
  openDoor,
}) => {
  const { and, claims, claimTrackingTokens, db, E2E_USERS, E2E_USER_IDS, eq } =
    await import('@interdomestik/database');
  const { requestFromDoor } = await import('../fixtures/one-door.fixture');
  const visitor = await openDoor();
  const member = E2E_USERS.KS_MEMBER_TRACKING;
  const claim = await db.query.claims.findFirst({
    where: and(
      eq(claims.id, 'golden_ks_track_claim_001'),
      eq(claims.tenantId, member.tenantId),
      eq(claims.userId, E2E_USER_IDS.KS_MEMBER_TRACKING)
    ),
  });
  if (!claim) throw new Error('Missing the seeded KS member tracking claim');

  const token = randomUUID();
  const id = randomUUID();
  await db.insert(claimTrackingTokens).values({
    id,
    claimId: claim.id,
    tenantId: member.tenantId,
    tokenHash: createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
  });

  try {
    await visitor.visit(routes.login('sq'), 'auth-ready');
    const card = visitor.page.getByTestId('public-tracking-card');
    await withPrivateCredentialStep(visitor.page, async () => {
      const path = `/track/${token}?lang=sq`;
      const expectedUrl = new URL(path, visitor.origin).href;
      const [reply] = await Promise.all([
        visitor.page.waitForResponse(response => response.url() === expectedUrl),
        clickPrivateDoorLink(visitor.page, visitor.origin, path),
      ]);
      expect(reply.status()).toBe(200);
      await expect
        .poll(() => visitor.page.url() === expectedUrl, {
          message: 'the browser remains on the expected private tracking link',
        })
        .toBe(true);
      const session = await requestFromDoor(visitor.page, `${visitor.origin}/api/auth/get-session`);
      expect(session.status).toBe(200);
      expect(JSON.parse(session.body.toString('utf8'))).toBeNull();
      await expect(card.getByTestId('claim-status-badge')).toHaveText('Vlerësim');
      const body = visitor.page.locator('body');
      await expect(body).not.toContainText(member.email);
      await expect(body).not.toContainText(member.name);
    });

    // The invalid-token branch has no readiness test id on main.
    await visitor.visit(`/track/${randomUUID()}?lang=sq`, 'domcontentloaded');
    await expect(
      visitor.page.getByRole('heading', { name: 'Link Invalid or Expired' })
    ).toBeVisible();
    await expect(card).toHaveCount(0);
  } finally {
    await db
      .delete(claimTrackingTokens)
      .where(
        and(
          eq(claimTrackingTokens.id, id),
          eq(claimTrackingTokens.tenantId, member.tenantId),
          eq(claimTrackingTokens.claimId, claim.id)
        )
      );
  }
});
