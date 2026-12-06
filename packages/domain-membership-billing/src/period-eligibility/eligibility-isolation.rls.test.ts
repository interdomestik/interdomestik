import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  scratchServerMissing,
  tenantA,
  withEligibilityDatabase,
} from './__tests__/eligibility.fixture';
import { binding, source } from './eligibility.rls.test-support';

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'synthetic PostgreSQL refuses repeatable-read isolation before it trusts a candidate snapshot',
  async context => {
    const skip = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (skip) return context.skip(skip);
    await withEligibilityDatabase(async ({ seed }) => {
      const { createPeriodEligibilityReader } =
        await import('./eligibility-reader.rls.test-support');
      const period = binding('individual');
      await seed(period);
      const reader = createPeriodEligibilityReader(source);
      const authority = paymentPortTestScheduledAuthority(tenantA);
      expect(await reader.listCandidates(authority, { through: '2027-01-02', limit: 5 })).toEqual({
        ok: false,
        code: 'isolation_required',
      });
    }, 'repeatable read');
  },
  30_000
);
