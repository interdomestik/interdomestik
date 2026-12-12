import os from 'node:os';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.DESIGN_PLAYWRIGHT || 'playwright');
const [output = './provat/performance.json'] = process.argv.slice(2);
const repeats = Number(process.env.DESIGN_REPEATS || '3');
const site = process.env.DESIGN_URL || 'http://127.0.0.1:4236/';
const viewport = { width: 360, height: 644 };
const limits = { down: 1600000, up: 750000, latency: 150, cpuSlowdown: 4 };
const browser = await chromium.launch();
const results = [];

function observeTimings() {
  const metrics = window.designTimings = { lcp: null, cls: 0 };
  let start = 0;
  let last = 0;
  let cumulative = 0;
  new PerformanceObserver(list => {
    for (const candidate of list.getEntries()) metrics.lcp = candidate.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(list => {
    for (const shift of list.getEntries()) {
      if (shift.hadRecentInput) continue;
      if (shift.startTime - last >= 1000 || shift.startTime - start >= 5000) {
        start = shift.startTime;
        cumulative = 0;
      }
      last = shift.startTime;
      cumulative += shift.value;
      metrics.cls = Math.max(metrics.cls, cumulative);
    }
  }).observe({ type: 'layout-shift', buffered: true });
}

try {
  for (const theme of ['light', 'dark']) {
    for (const palette of ['baza', 'kobalt', 'kumbull']) {
      const sampleGroup = { theme, palette, samples: [] };
      for (let repeat = 0; repeat < repeats; repeat++) {
        const context = await browser.newContext({ viewport, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
        const page = await context.newPage();
        const wrapper = new URL(site);
        wrapper.search = new URLSearchParams({ screen: 'home', hapu: palette, theme, locale: 'sq' });
        try {
          await page.goto(wrapper.href);
          const preview = page.locator('#exercise-view iframe');
          await preview.waitFor({ timeout: 8000 });
          const url = await preview.getAttribute('src');
          await page.addInitScript(observeTimings);
          const protocol = await context.newCDPSession(page);
          await protocol.send('Network.enable');
          await protocol.send('Network.setCacheDisabled', { cacheDisabled: true });
          await protocol.send('Network.emulateNetworkConditions', {
            offline: false, latency: limits.latency, downloadThroughput: limits.down / 8,
            uploadThroughput: limits.up / 8, connectionType: 'cellular4g',
          });
          await protocol.send('Emulation.setCPUThrottlingRate', { rate: limits.cpuSlowdown });
          await page.goto(url, { waitUntil: 'load' });
          await page.locator('#pilot-task-title').waitFor();
          await page.waitForTimeout(2200);
          const metrics = await page.evaluate(() => {
            const pageLoad = performance.getEntriesByType('navigation')[0];
            return { ...window.designTimings, ttfb: pageLoad.responseStart, transfer: pageLoad.transferSize };
          });
          sampleGroup.samples.push(metrics);
        } catch (error) {
          sampleGroup.samples.push({ error: error.message });
        } finally {
          await context.close();
        }
      }
      function p75(metric) {
        const numbers = sampleGroup.samples.map(s => s[metric]).filter(Number.isFinite).sort((a, b) => a - b);
        return numbers.length ? numbers[Math.ceil(.75 * numbers.length) - 1] : null;
      }
      results.push({ ...sampleGroup, p75: { lcp: p75('lcp'), cls: p75('cls'), ttfb: p75('ttfb') } });
    }
  }
  await writeFile(output, JSON.stringify({
    cpu: os.cpus()[0].model, browser: browser.version(), screen: 'member-home · Radha juaj',
    loopback: true, deviceScaleFactor: 3, viewport, limits, results,
  }, null, 2) + '\n');
} finally {
  await browser.close();
}
