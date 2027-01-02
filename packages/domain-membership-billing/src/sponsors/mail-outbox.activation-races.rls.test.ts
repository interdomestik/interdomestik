import { it, vi } from 'vitest';

import { withPaymentPortDatabase } from '../../../database/test/exchange-rates.fixture';
import { grantSponsorProofAccess } from './__tests__/sponsor-privacy.test-support';

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'reauthorizes activation against locked predecessors and the last committed withdrawal',
  async () => {
    vi.resetModules();
    await withPaymentPortDatabase(async fixture => {
      await grantSponsorProofAccess(fixture.admin);
      const { proveActivationRaces } =
        await import('./__tests__/mail-activation-race.test-support');
      await proveActivationRaces(fixture);
    });
  },
  180_000
);
