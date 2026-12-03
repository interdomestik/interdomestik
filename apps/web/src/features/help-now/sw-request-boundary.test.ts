import { FLIGHT_HEADERS } from 'next/dist/client/components/app-router-headers';
import { describe, expect, it } from 'vitest';
import { LEGACY_CACHE, PACK, PACK_CACHE, STATIC_CACHE, workerHarness } from './sw-test-utils';

const HELP_NOW_PATH = '/en/help-now';

const exclusions: RequestInit[] = [
  ...[...FLIGHT_HEADERS, 'Next-Url', 'Next-Action', 'Authorization', 'Cookie', 'Range'].map(
    header => ({ headers: { [header]: 'synthetic' } })
  ),
  { cache: 'no-store' },
  { headers: { 'Cache-Control': 'private' } },
  { headers: { Accept: 'text/x-component' } },
];

describe('consistent network-only exclusions', () => {
  it.each(['PUT', 'PATCH', 'DELETE', 'OPTIONS', 'PROPFIND'])(
    'leaves %s navigations and fetches to the browser',
    async method => {
      const h = await workerHarness();
      const requests = [
        h.navigate(HELP_NOW_PATH, { method }),
        h.request(HELP_NOW_PATH, { method }),
      ];

      for (const request of requests) {
        const { response, done } = h.startDispatch('fetch', { request });
        expect(response).toBeUndefined();
        await done;
      }
      expect(h.fetch).not.toHaveBeenCalled();
      expect(h.caches.keys).not.toHaveBeenCalled();
      expect(h.caches.open).not.toHaveBeenCalled();
    }
  );

  it('leaves an ordinary POST to the browser without sweeping caches', async () => {
    const h = await workerHarness();
    const request = h.request(HELP_NOW_PATH, { method: 'POST' });
    const { response, done } = h.startDispatch('fetch', { request });
    expect(response).toBeUndefined();
    await done;
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.caches.keys).not.toHaveBeenCalled();
    expect(h.caches.open).not.toHaveBeenCalled();
    expect(h.caches.delete).not.toHaveBeenCalled();
  });

  it('leaves POST navigation to the browser while waiting for legacy cache cleanup', async () => {
    const h = await workerHarness();
    await Promise.all([LEGACY_CACHE, PACK_CACHE, STATIC_CACHE].map(name => h.caches.open(name)));
    h.caches.open.mockClear();

    const request = h.navigate(HELP_NOW_PATH, { method: 'POST' });
    const { response, done } = h.startDispatch('fetch', { request });
    expect(response).toBeUndefined();
    await expect(done).resolves.toEqual([true]);

    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.caches.open).not.toHaveBeenCalled();
    expect(h.caches.delete).toHaveBeenCalledExactlyOnceWith(LEGACY_CACHE);
    expect(new Set(h.stores.keys())).toEqual(new Set([PACK_CACHE, STATIC_CACHE]));
  });

  it.each([
    ...FLIGHT_HEADERS.map(header => ({ headers: { [header]: 'synthetic' } })),
    { headers: { 'Next-Url': HELP_NOW_PATH } },
    { headers: { 'Next-Action': 'synthetic' } },
    { headers: { Accept: 'text/x-component' } },
  ])('forwards legitimate Flight requests with %j to the network', async init => {
    const h = await workerHarness();
    const request = h.request(HELP_NOW_PATH, init);
    expect((await h.dispatch('fetch', { request }))?.status).toBe(200);
    expect(h.fetch).toHaveBeenCalledWith(request, { cache: 'no-store' });
    expect(h.caches.open).not.toHaveBeenCalled();
  });
  it('preserves navigation, Flight query, pack JSON and static asset requests', async () => {
    const h = await workerHarness();
    const requests = [
      h.navigate(HELP_NOW_PATH),
      h.request('/en/help-now?_rsc=synthetic'),
      h.request(PACK),
      h.request('/offline.css'),
    ];
    const responses = await Promise.all(requests.map(request => h.dispatch('fetch', { request })));
    expect(responses.map(response => response?.status)).toEqual([200, 200, 200, 200]);
    expect(h.fetch).toHaveBeenCalledTimes(requests.length);
    expect(h.fetch).toHaveBeenCalledWith(requests[0], { cache: 'no-store' });
    expect(h.caches.open).not.toHaveBeenCalled();
  });
  it.each(exclusions)('blocks pack and navigation cache reads for %j', async init => {
    const h = await workerHarness();
    await h.message('CACHE_HELP_NOW_PACK');
    h.fetch.mockRejectedValue(new Error('offline'));
    h.caches.open.mockClear();
    const responses = await Promise.all([
      h.dispatch('fetch', { request: h.request(PACK, init) }),
      h.dispatch('fetch', { request: h.navigate('/sq/help-now', init) }),
    ]);
    expect(responses.map(response => response?.status)).toEqual([503, 503]);
    expect(h.caches.open).not.toHaveBeenCalled();
    expect(h.caches.match).not.toHaveBeenCalled();
  });
  it('rejects Flight query, protected and foreign-host fallbacks', async () => {
    const h = await workerHarness();
    await h.message('CACHE_HELP_NOW_PACK');
    h.fetch.mockRejectedValue(new Error('offline'));
    h.caches.open.mockClear();
    const paths = [
      '/en/help-now?_rsc=synthetic',
      `${PACK}?_rsc=synthetic`,
      '/en/member',
      '/api/data',
      'https://mk.interdomestik.com/en/help-now',
    ];
    const responses = await Promise.all(
      paths.map(path => h.dispatch('fetch', { request: h.navigate(path) }))
    );
    expect(responses.every(response => response?.status === 503)).toBe(true);
    expect(h.caches.open).not.toHaveBeenCalled();
  });
});
