import { describe, expect, it } from 'vitest';

import {
  buildNeutralPricingEntryUrl,
  parseNeutralPricingPlan,
} from './neutral-pricing-entry.server';

describe('neutral pricing entry', () => {
  it('C27 pins the locale path to the configured or release door and rejects unsafe config', () => {
    expect(buildNeutralPricingEntryUrl('sq', {})).toBe(
      'http://interdomestik.localhost:3000/sq/pricing'
    );
    expect(buildNeutralPricingEntryUrl('en', { VERCEL: '1', VERCEL_ENV: 'production' })).toBe(
      'https://interdomestik.com/en/pricing'
    );
    expect(buildNeutralPricingEntryUrl('en', { VERCEL: '1', VERCEL_ENV: 'preview' })).toBe(
      'https://staging.interdomestik.com/en/pricing'
    );
    for (const appOrigin of ['http://127.0.0.1:3000', 'http://ks.localhost:3000']) {
      expect(buildNeutralPricingEntryUrl('sr', { NEXT_PUBLIC_APP_URL: appOrigin })).toBe(
        'http://interdomestik.localhost:3000/sr/pricing'
      );
    }
    expect(
      buildNeutralPricingEntryUrl('mk', {
        NEUTRAL_DOOR_HOST: 'interdomestik.127.0.0.1.nip.io:3000',
        HOST: 'evil.example',
        X_FORWARDED_HOST: 'evil.example',
      })
    ).toBe('http://interdomestik.127.0.0.1.nip.io:3000/mk/pricing');

    for (const NEUTRAL_DOOR_HOST of [
      '//evil.example',
      'javascript:alert(1)',
      'http://interdomestik.localhost:3000',
      'user:secret@interdomestik.localhost',
      'interdomestik.localhost/path',
      'ida.localhost:3000',
      'evil.example',
    ]) {
      expect(() => buildNeutralPricingEntryUrl('sq', { NEUTRAL_DOOR_HOST })).toThrow(
        'invalid_door_host'
      );
    }
    expect(() => buildNeutralPricingEntryUrl('sq', { IDA_HOST: 'ida.localhost:3000' })).toThrow(
      'invalid_door_host'
    );
    expect(() => buildNeutralPricingEntryUrl('https://evil.example', {})).toThrow(
      'invalid_pricing_locale'
    );
  });

  it('C28 accepts only one exact self-serve plan key and neutralizes every other input', () => {
    expect(parseNeutralPricingPlan({ plan: 'standard' })).toBe('standard');
    expect(parseNeutralPricingPlan({ plan: 'family' })).toBe('family');

    for (const input of [
      undefined,
      {},
      { plan: 'business' },
      { plan: ['standard', 'family'] },
      { plan: 'STANDARD' },
      { plan: ' standard' },
      { plan: 'family ' },
      { plan: `standard${'x'.repeat(80)}` },
      { plan: 'standard&tenantId=tenant_mk' },
      { plan: 'standard', tenantId: 'tenant_mk' },
      { plan: 'family', entry: 'register' },
      { entry: 'register' },
    ]) {
      expect(parseNeutralPricingPlan(input)).toBeNull();
    }
  });
});
