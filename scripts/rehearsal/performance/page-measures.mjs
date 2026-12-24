// Performance rehearsal: reads the browser's own timings of one page.

/** Mobile profile and network of every session; recorded with the result. */
export const PROFILE = Object.freeze({
  viewport: { width: 390, height: 844 },
  cpuSlowdown: 4,
  network: {
    name: '4G',
    offline: false,
    latency: 170,
    downloadThroughput: (9_000 * 1_024) / 8,
    uploadThroughput: (9_000 * 1_024) / 8,
  },
});
/** The browser reports no event shorter than this; such an interaction counts as this long. */
const SHORTEST_EVENT = 16;
const PAINT_SETTLE_MS = 500;
const ACTION_LIMIT_MS = 30_000;

export function observeTimings() {
  globalThis.rehearsalTimings = { paint: 0, events: [] };
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) globalThis.rehearsalTimings.paint = entry.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (entry.interactionId) {
        globalThis.rehearsalTimings.events.push({ at: entry.startTime, duration: entry.duration });
      }
    }
  }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
}

export async function applyProfile(page) {
  const session = await page.context().newCDPSession(page);
  const { name: _name, ...conditions } = PROFILE.network;
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', conditions);
  await session.send('Emulation.setCPUThrottlingRate', { rate: PROFILE.cpuSlowdown });
}

/** Loads a page and reports the first byte and the largest paint before any input. */
export async function measureNavigation(page, url, ready, report) {
  await page.goto(url, { waitUntil: 'load', timeout: ACTION_LIMIT_MS });
  await ready.waitFor({ state: 'visible', timeout: ACTION_LIMIT_MS });
  await page.waitForTimeout(PAINT_SETTLE_MS);
  const timing = await page.evaluate(() => {
    const [navigation] = performance.getEntriesByType('navigation');
    return { firstByte: navigation.responseStart, paint: globalThis.rehearsalTimings.paint };
  });
  report('firstByte', timing.firstByte);
  if (timing.paint > 0) report('largestPaint', timing.paint);
}

/** Runs one input and reports the longest event that the browser attributes to it. */
export async function measureInteraction(page, act, report) {
  const from = await page.evaluate(() => performance.now());
  await act();
  // Event timings arrive after the next paint.
  await page.evaluate(
    () => new Promise(done => requestAnimationFrame(() => setTimeout(done, 100)))
  );
  const durations = await page.evaluate(
    since =>
      globalThis.rehearsalTimings.events
        .filter(event => event.at >= since)
        .map(event => event.duration),
    from
  );
  report('interaction', Math.max(SHORTEST_EVENT, ...durations));
}

/** Runs the action and reports the time until its correct, settled result is visible. */
export async function measureKeyAction(act, settled, report) {
  const from = performance.now();
  await act();
  await settled();
  report('keyAction', performance.now() - from);
}

/** Counts requests that never end and server time-outs. */
export function watchRequests(page) {
  const open = new Map();
  const seen = { serverTimeouts: 0 };
  page.on('request', request => open.set(request, Date.now()));
  page.on('requestfinished', request => open.delete(request));
  page.on('requestfailed', request => open.delete(request));
  page.on('response', response => {
    if ([502, 504].includes(response.status())) seen.serverTimeouts += 1;
  });
  return {
    serverTimeouts: () => seen.serverTimeouts,
    hung: limit => [...open.values()].filter(at => Date.now() - at > limit).length,
  };
}
