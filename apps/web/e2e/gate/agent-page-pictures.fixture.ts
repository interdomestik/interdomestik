import type { Locator, Page } from '@playwright/test';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect } from '../fixtures/auth.fixture';

export const SIZES = [
  { width: 320, height: 700 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];
export const RAW_KEY = /(?:^|\s)[a-z][\w-]*(?:\.[a-z][\w-]*)+(?=\s|$)/im;
export const MISSING = /MISSING_MESSAGE/i;

export async function capture(
  page: Page,
  root: Locator,
  state: string,
  locale: 'sq' | 'mk',
  directory: string,
  prepare?: () => Promise<void>
) {
  const activeRoot = root.filter({ visible: true });
  for (const scale of [100, 200]) {
    for (const viewport of SIZES) {
      await page.setViewportSize(viewport);
      await page.evaluate(async percent => {
        document.documentElement.style.fontSize = `${percent}%`;
        await document.fonts.ready;
        scrollTo(0, 0);
      }, scale);
      const tag = `${state}${scale === 200 ? '-text200' : ''}-${locale}-${viewport.width}`;
      await expect(activeRoot, `${tag} has one visible capture root`).toHaveCount(1);
      await prepare?.();
      await activeRoot.evaluate(element => element.scrollTo(0, 0));
      const bodyText = await page.locator('body').innerText();
      expect(bodyText, tag).not.toMatch(MISSING);
      expect(bodyText, tag).not.toMatch(RAW_KEY);

      const measures = await activeRoot.evaluate(element => {
        const isRendered = (node: Element) => node.checkVisibility({ visibilityProperty: true });
        const visible = (node: Element) =>
          isRendered(node) &&
          !node.closest('.sr-only, script, style, [aria-hidden="true"]') &&
          (node.closest('details:not([open])') === null || node.closest('summary') !== null);
        const controls = [
          ...element.querySelectorAll(
            'a[href], button, input:not([type=hidden], [type=radio]), label:has(input[type=radio]), select, summary'
          ),
        ];
        const smallTargets = controls.filter(visible).flatMap(control => {
          const { width, height } = control.getBoundingClientRect();
          return width >= 44 && height >= 44
            ? []
            : [`${control.getAttribute('data-testid') ?? control.tagName} ${width}x${height}`];
        });
        const words =
          (element instanceof HTMLElement ? element.innerText : '').match(
            /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu
          )?.length ?? 0;
        const documentOverflow = document.documentElement.scrollWidth - innerWidth;
        const overflowCandidates =
          documentOverflow > 0
            ? [...document.body.querySelectorAll<HTMLElement>('*')].flatMap(node => {
                if (!isRendered(node)) return [];
                const bounds = node.getBoundingClientRect();
                const overflow = getComputedStyle(node).overflowX;
                const right = Math.max(
                  bounds.right,
                  overflow === 'visible' ? bounds.left + node.scrollWidth : 0
                );
                if (right <= innerWidth + 0.5) return [];
                const region = node.closest(
                  '[data-role-shell-header], [data-role-shell-bottom-navigation], [role="dialog"], main'
                );
                return [
                  {
                    region:
                      region
                        ?.getAttributeNames()
                        .find(name => name.startsWith('data-role-shell-')) ??
                      region?.getAttribute('role') ??
                      region?.localName ??
                      'body',
                    node:
                      node.getAttribute('data-testid') ??
                      node.getAttribute('data-slot') ??
                      node.tagName,
                    right: Math.round(right * 10) / 10,
                    overflow,
                  },
                ];
              })
            : [];
        return {
          words,
          documentOverflow,
          contentOverflow: element.scrollWidth - element.clientWidth,
          overflowCandidates,
          h1: [...document.querySelectorAll('h1')].filter(isRendered).length,
          smallTargets,
        };
      });

      await page.screenshot({
        path: join(directory, `${tag}.png`),
        fullPage: true,
        animations: 'disabled',
      });

      const covered = await activeRoot.evaluate(async element => {
        element.scrollTo({ top: element.scrollHeight, behavior: 'instant' });
        scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        await new Promise(requestAnimationFrame);
        const docks = [...document.querySelectorAll('[data-role-shell-bottom-navigation]')].filter(
          node => node.checkVisibility({ visibilityProperty: true })
        );
        if (docks.length > 1) throw new Error('Multiple visible role navigation bars');
        const [dock] = docks;
        if (!dock) return [];
        const dockRect = dock.getBoundingClientRect();
        return [...element.querySelectorAll('a[href]')].flatMap(link => {
          if (
            !link.checkVisibility({ visibilityProperty: true }) ||
            link.closest('details:not([open])')
          )
            return [];
          const bounds = link.getBoundingClientRect();
          const left = Math.max(bounds.left, dockRect.left, 0);
          const right = Math.min(bounds.right, dockRect.right, innerWidth);
          const top = Math.max(bounds.top, dockRect.top, 0);
          const bottom = Math.min(bounds.bottom, dockRect.bottom, innerHeight);
          if (right <= left || bottom <= top) return [];
          const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
          return hit?.closest('[data-role-shell-bottom-navigation]')
            ? [link.getAttribute('href')]
            : [];
        });
      });

      await page.screenshot({
        path: join(
          directory,
          `${state}-end${scale === 200 ? '-text200' : ''}-${locale}-${viewport.width}.png`
        ),
        animations: 'disabled',
      });
      appendFileSync(
        join(directory, 'measure.txt'),
        `${tag} ${JSON.stringify({ ...measures, covered })}\n`
      );
      expect
        .soft(
          measures.documentOverflow,
          `${tag} document overflow candidates: ${JSON.stringify(measures.overflowCandidates)}`
        )
        .toBe(0);
      expect.soft(measures.contentOverflow, tag).toBe(0);
      expect.soft(measures.h1, tag).toBe(1);
      expect.soft(measures.smallTargets, tag).toEqual([]);
      expect.soft(covered, tag).toEqual([]);
    }
  }
  await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
}
