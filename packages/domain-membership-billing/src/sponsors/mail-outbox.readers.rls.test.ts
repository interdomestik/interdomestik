import { it, vi } from 'vitest';

import { withPaymentPortDatabase } from '../../../database/test/exchange-rates.fixture';
import { grantSponsorProofAccess } from './__tests__/sponsor-privacy.test-support';

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'projects proved refusals and sponsor holds with restricted tenant scopes and precise cursors',
  async () => {
    vi.resetModules();
    await withPaymentPortDatabase(async fixture => {
      await grantSponsorProofAccess(fixture.admin);
      const { proveSponsorReaders } = await import('./__tests__/mail-readers.test-support');
      await proveSponsorReaders(fixture);
    });
  },
  180_000
);
