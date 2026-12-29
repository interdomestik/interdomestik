import { openMemberCaseSection } from './member-case-section.fixture';
import en from '../../src/messages/en/claims.json';
import mk from '../../src/messages/mk/claims.json';
import sq from '../../src/messages/sq/claims.json';
import sr from '../../src/messages/sr/claims.json';
import t from '../../src/messages/mk/claims-tracking.json';
import { expect as E, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import {
  isMkVaultConsentProject as P,
  withMemberVaultConsentFixture as F,
} from './member-vault-consent-display.fixture';

const S = ['history', 'progress', 'messaging', 'evidence'] as const;
// prettier-ignore
const V = [[320, 740, ''], [390, 844, ''], [768, 1024, ''], [1440, 900, ''], [320, 740, '200%']] as const;
const C = { en, mk, sq, sr } as const;
const VC = t['claims-tracking'].vault_consent;
const M = 'member-claim-detail-messaging';
const A = 'member-vault-consent';

test.describe('Vault consent', () => {
  // prettier-ignore
  test('privacy', async ({ authenticatedPage: p }, n) => {
    test.setTimeout(90_000);
    await F(n, async u => {
      const isMk = P(n.project.name);
      await gotoApp(p, routes.memberClaimDetail(u.claimId, n), n, { marker: 'member-claim-detail-page' });
      await openMemberCaseSection(p, '#member-claim-detail-evidence');
      const v = p.getByTestId('member-claim-detail-page').filter({ visible: true }).getByTestId(A);
      if (!isMk) { await E(v).toHaveCount(0); return; }
      await E(v).toBeVisible();
      await E(v.getByRole('heading', { name: VC.title })).toBeVisible();
      const i = v.locator('li').filter({ hasText: u.privacyVersion! });
      await E(i).toHaveCount(1); await E(i).toContainText(u.recordedDate!);
      await E(i.locator('dd', { hasText: VC.statusAccepted })).toHaveCount(1);
      await E(v).not.toContainText(u.foreignPrivacyVersion!);
      for (const raw of [u.documentId, u.documentName, u.documentPath]) {
        await E(v).not.toContainText(raw!); await E(v.locator(`a[href*="${raw!}"]`)).toHaveCount(0);
      }
      const f = v.locator('a,button,input,select,textarea');
      await E(f).toHaveCount(0); await p.keyboard.press('Tab'); await E(f).toHaveCount(0);
      await p.setViewportSize({ width: 320, height: 740 }); await E(v).toBeVisible();
      // Measure a frame drawn at the new width; right after the resize the layout can be the old one.
      await E.poll(() => p.evaluate(() => new Promise<number>(r =>
        requestAnimationFrame(() => requestAnimationFrame(() => r(window.innerWidth)))))).toBe(320);
      E(await v.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    });
  });

  test('continuity', async ({ authenticatedPage: p }, n) => {
    test.setTimeout(120_000);
    await F(n, async u => {
      const ls = P(n.project.name) ? (['mk', 'sr'] as const) : (['sq', 'en'] as const);
      await p.route('**/api/claims/evidence-upload', route => route.abort());
      for (const l of ls) {
        const claims = C[l].claims;
        const labels = claims.detail.continuity;
        const sectionNames = [labels.history, labels.progress, labels.messages, labels.evidence];
        const sectionIds = S.map(section => `member-claim-detail-${section}`);
        const caseHref = routes.memberClaimDetail(u.claimId, l);
        const workspaceHref = routes.member(l);
        await p.setViewportSize({ width: 320, height: 740 });
        await p.emulateMedia({ reducedMotion: 'no-preference' });
        await gotoApp(p, caseHref, n, { marker: 'member-claim-detail-page' });

        const detail = p.getByTestId('member-claim-detail-page').filter({ visible: true });
        await E(detail.getByTestId('member-case-hero')).toHaveAttribute('data-state', 'office');
        const head = detail.getByTestId('member-claim-head');
        const header = head.locator('header');
        const nav = head.getByRole('navigation', { name: labels.sectionNavigation, exact: true });
        const jumps = nav.getByRole('link');
        const caseDetailsSelector = '[data-testid="member-claim-case-details"]';
        const caseDetails = detail
          .locator('details')
          .filter({ has: p.locator(caseDetailsSelector) });
        await openMemberCaseSection(p, caseDetailsSelector);
        const back = caseDetails.getByRole('link', { name: labels.backToWorkspace, exact: true });
        await E(back).toBeVisible();
        await E(back).toHaveAttribute('href', workspaceHref);

        const evidenceSelector = '#member-claim-detail-evidence';
        const evidence = detail.locator(evidenceSelector);
        const evidenceRow = detail.locator('details').filter({ has: p.locator(evidenceSelector) });
        const evidenceSummary = evidenceRow.locator(':scope > summary');
        const uploadName = { name: claims.memberCase.case.addDocument, exact: true };
        const upload = evidence.getByRole('link', uploadName);
        // Count across the page by label or destination, including a duplicate with different copy.
        const visibleUploads = p
          .getByRole('link', uploadName)
          .or(
            p.locator(
              'a[href*="/member/claims/"]:is([href$="/upload"], [href*="/upload?"], [href*="/upload#"])'
            )
          )
          .filter({ visible: true });
        const verifyUpload = async () => {
          await E(evidenceRow).not.toHaveAttribute('open');
          await E(visibleUploads).toHaveCount(0);
          await openMemberCaseSection(p, evidenceSelector);
          await E(visibleUploads).toHaveCount(1);
          await E(upload).toBeVisible();
          await E(upload).toHaveAttribute('href', `${caseHref}/upload`);
          await evidenceSummary.focus();
          await p.keyboard.press('Tab');
          await E(upload).toBeFocused();
        };
        await verifyUpload();
        await evidenceSummary.focus();
        await p.keyboard.press('Enter');
        await E(evidenceRow).not.toHaveAttribute('open');

        const targets = detail.locator(sectionIds.map(id => `#${id}`).join(','));
        const targetOrder = await targets.evaluateAll(items => items.map(item => item.id));
        E(targetOrder).toEqual(sectionIds);
        await E(jumps).toHaveCount(sectionIds.length);
        for (const [i, id] of sectionIds.entries()) {
          const link = jumps.nth(i);
          await E(link).toHaveAccessibleName(sectionNames[i]);
          await E(link).toHaveAttribute('href', `#${id}`);
          await link.focus();
          await E(link).toBeFocused();
          E(
            await link.evaluate(e => {
              const style = getComputedStyle(e);
              return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
            })
          ).toBe(true);
          await p.keyboard.press('Enter');
          await E.poll(() => new URL(p.url()).hash).toBe(`#${id}`);
          await E(detail.locator(`#${id}`)).toBeInViewport();
        }

        const reflow = header.or(back).or(nav).or(targets);
        const html = p.locator('html');
        const fontSize = await html.evaluate(e => e.style.fontSize);
        try {
          for (const [width, height, size] of V) {
            await p.setViewportSize({ width, height });
            await html.evaluate((e, size) => (e.style.fontSize = size), size);
            // The section navigation expands when one of its links has focus.
            await jumps.first().focus();
            E(
              await reflow.evaluateAll(items => {
                const root = document.documentElement;
                const width = root.clientWidth;
                return (
                  root.scrollWidth <= width + 1 &&
                  items.length === 7 &&
                  items.every(e => {
                    const box = e.getBoundingClientRect();
                    const hasBox = e.getClientRects().length > 0;
                    return hasBox && box.left >= -1 && box.right <= width + 1;
                  })
                );
              })
            ).toBe(true);
          }
        } finally {
          await html.evaluate((e, size) => (e.style.fontSize = size), fontSize);
        }

        const originalClass = await html.getAttribute('class');
        try {
          await html.evaluate(e => e.classList.add('dark'));
          await E(html).toHaveClass(/\bdark\b/);
          await p.emulateMedia({ reducedMotion: 'reduce' });
          await p.setViewportSize({ width: 1440, height: 900 });
          await jumps.first().focus();
          for (const locator of [header, back, nav]) await E(locator).toBeVisible();
          await evidenceSummary.focus();
          await p.keyboard.press('Enter');
          await E(evidenceRow).not.toHaveAttribute('open');
          await verifyUpload();

          const helpSelector = '[data-testid="member-claim-help-summary"]';
          await openMemberCaseSection(p, helpSelector);
          const help = detail.locator('details').filter({ has: p.locator(helpSelector) });
          const message = help.getByRole('button', {
            name: claims.claimsPro.actions.sendMessage,
            exact: true,
          });
          const messageSection = detail.locator(`#${M}`);
          await messageSection.evaluate(section => {
            const original = section.scrollIntoView;
            section.scrollIntoView = function (options) {
              if (typeof options === 'object' && options.behavior) {
                section.setAttribute('data-scroll-behavior', options.behavior);
              }
              original.call(section, options);
            };
          });
          try {
            await message.click();
            await E(messageSection).toBeFocused();
            await E(messageSection).toHaveAttribute('data-scroll-behavior', 'auto');
          } finally {
            await messageSection.evaluate(section => {
              Reflect.deleteProperty(section, 'scrollIntoView');
              section.removeAttribute('data-scroll-behavior');
            });
          }
        } finally {
          await html.evaluate(
            (e, v) => (v === null ? e.removeAttribute('class') : e.setAttribute('class', v)),
            originalClass
          );
          await p.emulateMedia({ reducedMotion: 'no-preference' });
        }
      }
    });
  });

  test('documents upload continuity', async ({ authenticatedPage: p }, n) => {
    test.setTimeout(90_000);
    await F(n, async u => {
      const ls = P(n.project.name) ? (['mk', 'sr'] as const) : (['sq', 'en'] as const);
      await p.route('**/api/claims/evidence-upload', route => route.abort());
      for (const l of ls) {
        await p.setViewportSize({ width: 320, height: 740 });
        await p.emulateMedia({ reducedMotion: 'reduce' });
        await gotoApp(p, `${routes.member(l)}/documents`, n, {
          marker: 'member-documents-page-ready',
        });
        const r = p.locator('[data-testid="member-documents-page-ready"]:visible').last(),
          card = r.getByTestId(`member-documents-claim-${u.claimId}`),
          caseLink = card.getByRole('link', { name: C[l].claims.memberCase.documents.openCase }),
          html = p.locator('html'),
          previous = await html.getAttribute('class');
        await E(card).toBeVisible();
        try {
          await html.evaluate(e => e.classList.add('dark'));
          await E(caseLink).toHaveAttribute('href', routes.memberClaimDetail(u.claimId, l));
          await caseLink.press('Enter');
          const evidence = '#member-claim-detail-evidence';
          const detail = p.getByTestId('member-claim-detail-page').filter({ visible: true });
          const row = detail.locator('details').filter({ has: p.locator(evidence) });
          const summary = row.locator(':scope > summary');
          await E(row).not.toHaveAttribute('open');
          await summary.press('Enter');
          await E(summary).toBeFocused();
          await E(row).toHaveAttribute('open', '');
          const upload = p.locator(`${evidence}:visible a[href$="/upload"]`);
          await p.keyboard.press('Tab');
          await E(upload).toBeFocused();
          await p.keyboard.press('Enter');
          const d = p.getByTestId('member-upload-choose').filter({ visible: true });
          await E(d.getByRole('heading', { level: 1 })).toHaveText(
            C[l].claims.memberCase.upload.title
          );
          await E(d.getByLabel(C[l].claims.memberCase.upload.file, { exact: true })).toBeAttached();
          // AI reading is outside the pilot: the new form asks no consent for it.
          await E(d.getByRole('checkbox')).toHaveCount(0);
          await E(d.getByTestId('member-upload-to-check')).toBeVisible();
          E(
            await d.evaluate(e => {
              const b = e.getBoundingClientRect(),
                w = document.documentElement.clientWidth;
              return e.scrollWidth <= e.clientWidth + 1 && b.left >= -1 && b.right <= w + 1;
            })
          ).toBe(true);
        } finally {
          await html.evaluate(
            (e, v) => (v === null ? e.removeAttribute('class') : e.setAttribute('class', v)),
            previous
          );
        }
      }
    });
  });
});
