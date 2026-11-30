import { describe, expect, it } from 'vitest';

import { generateViewport } from './_segment-exports';

describe('segment exports viewport', () => {
  it('returns an edge-to-edge, light, zoomable viewport whose chrome matches the page', async () => {
    await expect(generateViewport()).resolves.toEqual({
      width: 'device-width',
      initialScale: 1,
      maximumScale: 5,
      viewportFit: 'cover',
      colorScheme: 'light',
      themeColor: '#fafafa',
    });
  });
});
