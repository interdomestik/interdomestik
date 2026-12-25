import {
  optOutToken,
  optOutTokenHash,
} from '@interdomestik/domain-membership-billing/sponsors/roster-crypto';
import { CLOSED_SERVICES_PROJECT, expect, test } from '../../e2e-mac/closed-services.fixture';
import { path as routePath } from '../fixtures/routes';
import { gotoApp } from '../utils/navigation';
import { hydrated } from '../utils/office-proof';
import { withFreshPage } from './test/login-handoff-page';
import { rosterSecret, withSponsorFixture } from './acq3b-context.fixture';
import { readEntry, seedEntry, seedSponsor, seedTerm } from './acq3b-seed.fixture';
import { copy, dismissCookies, locales, tabTo, visible } from './acq3b-ui.fixture';

// The URL contains a bearer opt-out token; never retain it in traces or screenshots.
test.use({ screenshot: 'off', trace: 'off', video: 'off' });

test.describe('ACQ-3b public opt-out', () => {
  for (const locale of locales) {
    test(`${locale}: GET is inert; confirmation announces and focuses completion`, async ({
      browser,
    }, info) => {
      // Only the KS runs provision this fixture.
      test.skip(
        !['gate-ks-sq', CLOSED_SERVICES_PROJECT].includes(info.project.name),
        'One tenant host; four catalog-backed languages.'
      );
      test.setTimeout(90_000);
      await withSponsorFixture(async f => {
        const sponsorId = await seedSponsor(f);
        const { termId } = await seedTerm(f, sponsorId);
        const entryId = await seedEntry(f, termId, f.member);
        const token = optOutToken(rosterSecret, entryId);
        await withFreshPage(browser, info, false, async page => {
          const url = routePath(info, `/${locale}/sponsor/opt-out/${token}`);
          const before = await readEntry(f, entryId);
          await gotoApp(page, url, info, { marker: 'public-sponsor-opt-out-page-ready' });
          await expect(
            visible(
              page.getByRole('heading', {
                name: copy(locale, 'sponsorOptOut', 'title'),
                exact: true,
              })
            )
          ).toBeVisible();
          expect(await readEntry(f, entryId)).toEqual(before);
          expect(before.revokedAt).toBeNull();
          expect(before.optedOutAt).toBeNull();
          const confirm = visible(
            page.getByRole('button', {
              name: copy(locale, 'sponsorOptOut', 'confirm'),
              exact: true,
            })
          );
          // Before hydration the button takes focus but no key, and the cookie box is not there yet.
          await hydrated(confirm);
          await dismissCookies(page);
          await tabTo(page, confirm);
          await page.keyboard.press('Enter');
          const status = visible(page.getByTestId('public-sponsor-opt-out-page-ready')).getByRole(
            'status'
          );
          await expect(status).toHaveText(copy(locale, 'sponsorOptOut', 'done'));
          await expect(status).toHaveAttribute('aria-live', 'polite');
          await expect(status).toBeFocused();
          await expect
            .poll(async () => (await readEntry(f, entryId)).revokedReason)
            .toBe('opted_out');
          const optedOut = await readEntry(f, entryId);
          expect(optedOut.revokedAt).toBeTruthy();
          // optedOutAt records consumption of the token whose hash remains on the entry.
          expect(optedOut.optedOutAt).toBeTruthy();
          expect(optedOut.optoutTokenHash).toBe(optOutTokenHash(token));
          await gotoApp(page, url, info, { marker: 'public-sponsor-opt-out-page-ready' });
          // GET never resolves the token (§3.8); a used or malformed link is refused on submission.
          for (const link of [url, routePath(info, `/${locale}/sponsor/opt-out/malformed`)]) {
            await gotoApp(page, link, info, { marker: 'public-sponsor-opt-out-page-ready' });
            await hydrated(confirm);
            await tabTo(page, confirm);
            await page.keyboard.press('Enter');
            await expect(status).toHaveText(copy(locale, 'sponsorOptOut', 'invalid'));
          }
        });
      });
    });
  }
});
