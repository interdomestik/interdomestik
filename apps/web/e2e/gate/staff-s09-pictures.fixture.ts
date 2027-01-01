import type { Locator, Page } from '@playwright/test';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '../fixtures/auth.fixture';
import { runSequentially } from '../utils/run-sequentially';
import { dismissCookies } from './acq3b-ui.fixture';

export type State =
  'letter' | 'outbound' | 'proof' | 'proof-form' | 'authority' | 'case' | 'manager' | 'branch';
export type Locale = 'sq' | 'mk';

const messageError = /MISSING_MESSAGE|Could not resolve .* in messages/iu;
const rawKey = /(?<![\p{L}\p{N}_./@-])(?:[a-z][\w-]*\.)+[a-z][\w-]*(?![\p{L}\p{N}_/@-])/iu;
const namespacedKey =
  /\b(?:staff-correspondence|agent-claims|claims|messaging|nav|common|dashboard|admin-branches)\.[a-z][\w.-]*/iu;
const dottedToken = /^(?:[a-z][\w-]*\.)+[a-z][\w-]*$/iu;
export const instrument = 'fixture-instrument.pdf';

export const shown = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

export function watchMessages(page: Page) {
  const messages: string[] = [];
  const check = (value: string) => {
    const text = value.trim().replace(/https?:\/\/\S+/giu, '');
    if (messageError.test(text) || namespacedKey.test(text) || dottedToken.test(text)) {
      messages.push(value);
    }
  };
  page.on('console', entry => check(entry.text()));
  page.on('pageerror', error => check(error.message));
  return messages;
}

async function boxesOf(parts: Locator[]) {
  const boxes: NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>[] = [];
  await runSequentially(parts, async part => {
    const box = await part.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) throw new Error('Picture target has no box');
    boxes.push(box);
  });
  return boxes;
}

function chromeHeight(page: Page) {
  return page.evaluate(() =>
    ['[data-role-shell-header]', '[data-role-shell-bottom-navigation]'].map(selector => {
      const element = document.querySelector(selector);
      return element?.getBoundingClientRect().height ?? 0;
    })
  );
}

async function checkBottom(page: Page) {
  const covered = await page.evaluate(async () => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const dock = document.querySelector('[data-role-shell-bottom-navigation]');
    if (!dock?.getBoundingClientRect().height) return [];
    return Array.from(document.querySelectorAll<HTMLAnchorElement>('main a[href]')).flatMap(
      link => {
        const { left, right, top, bottom, height } = link.getBoundingClientRect();
        if (!height || top < 0 || bottom > innerHeight || right <= 0 || left >= innerWidth) {
          return [];
        }
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        return dock.contains(hit) ? [link.getAttribute('href')] : [];
      }
    );
  });
  expect(covered, 'Links at the end must clear the dock').toEqual([]);
  return covered.length;
}

export async function photograph(
  parts: Locator[],
  state: State,
  locale: Locale,
  width: number,
  out: string,
  messages: string[]
) {
  const page = parts[0].page();
  await dismissCookies(page);
  await expect(page.getByTestId('cookie-consent-banner')).toBeHidden();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await runSequentially(parts, part => expect(part).toBeVisible());

  const base = width === 390 ? 844 : 1000;
  const atHead = state === 'case' || state === 'manager' || state === 'branch';
  await page.setViewportSize({ width, height: base });
  if (atHead) await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const before = await boxesOf(parts);
  const [header, dock] = await chromeHeight(page);
  const lowerEdge = Math.max(...before.map(box => box.y + box.height));
  const contentHeight = atHead ? lowerEdge : lowerEdge - before[0].y + Math.max(header, 96) + 96;
  const height = Math.max(base, Math.ceil(contentHeight + dock + 64));
  await page.setViewportSize({ width, height });

  const coveredLinks = await checkBottom(page);
  await parts[0].evaluate((element, head) => {
    if (head) window.scrollTo({ top: 0, behavior: 'instant' });
    else {
      const header = document.querySelector('[data-role-shell-header]')?.getBoundingClientRect();
      const reference = document.querySelector('[data-testid="staff-register-reference"]');
      const clearance =
        Math.max(
          header?.height ?? 0,
          Number.parseFloat(reference ? getComputedStyle(reference).top : '0')
        ) +
        (reference?.getBoundingClientRect().height ?? 0) +
        16;
      window.scrollBy({
        top: element.getBoundingClientRect().top - clearance,
        behavior: 'instant',
      });
    }
  }, atHead);

  const key = `${state}-${locale}-${width}`;
  const boxes = await boxesOf(parts);
  const { top, bottom, documentWidth } = await page.evaluate(() => {
    const header = document.querySelector('[data-role-shell-header]')?.getBoundingClientRect();
    const dock = document
      .querySelector('[data-role-shell-bottom-navigation]')
      ?.getBoundingClientRect();
    return {
      top: header?.height ? Math.max(0, header.bottom) : 0,
      bottom: dock?.height ? Math.min(innerHeight, dock.top) : innerHeight,
      documentWidth: document.documentElement.scrollWidth,
    };
  });
  expect(documentWidth, key).toBeLessThanOrEqual(width);
  if (!atHead) {
    const reference = shown(page, 'staff-register-reference');
    const [box] = await boxesOf([reference]);
    expect(box.y, key).toBeGreaterThanOrEqual(top);
    expect(box.y + box.height, key).toBeLessThanOrEqual(boxes[0].y);
  }
  for (const box of boxes) {
    expect(box.x, key).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, key).toBeLessThanOrEqual(width);
    expect(box.y, key).toBeGreaterThanOrEqual(top);
    expect(box.y + box.height, key).toBeLessThanOrEqual(bottom);
  }

  const displayedLabels = await page
    .locator('[placeholder]:visible, [aria-label]:visible')
    .evaluateAll(elements =>
      elements.map(element =>
        [element.getAttribute('placeholder'), element.getAttribute('aria-label')].join(' ')
      )
    );
  const body = [await page.locator('body').innerText(), ...displayedLabels]
    .join('\n')
    .replaceAll(instrument, '')
    .replace(/(?<![\w.+-])[\w.+-]+@[\w.-]+|https?:\/\/\S+/giu, '');
  expect(body, key).not.toMatch(messageError);
  expect(body, key).not.toMatch(rawKey);
  expect(messages, key).toEqual([]);
  await page.screenshot({ path: join(out, `${key}.png`), animations: 'disabled' });
  expect(messages, key).toEqual([]);
  await appendFile(
    join(out, 'measure.txt'),
    `${key} ${JSON.stringify({
      width,
      height,
      boxes,
      top,
      bottom,
      documentWidth,
      coveredLinks,
    })}\n`
  );
}

export async function checkRegisterReflow(page: Page, fields: readonly Locator[]) {
  const viewport = page.viewportSize();
  const root = page.locator('html');
  try {
    await runSequentially([320, 390, 768, 1024, 1440], async width => {
      await page.setViewportSize({ width, height: viewport?.height ?? 1000 });
      await runSequentially(['', '200%'], async textSize => {
        await root.evaluate((element, fontSize) => {
          element.style.fontSize = fontSize;
        }, textSize);
        expect(
          await root.evaluate(element => element.scrollWidth),
          `${width} ${textSize}`
        ).toBeLessThanOrEqual(width);
        await runSequentially(fields, async field => {
          const [control, row, group] = await boxesOf([
            field,
            field.locator('xpath=parent::label'),
            field.locator('xpath=parent::label/parent::*'),
          ]);
          expect(Math.abs(control.width - row.width)).toBeLessThanOrEqual(1);
          expect(Math.abs(row.width - group.width)).toBeLessThanOrEqual(1);
        });
      });
    });
  } finally {
    await root.evaluate(element => {
      element.style.removeProperty('font-size');
    });
    if (viewport) await page.setViewportSize(viewport);
  }
}
