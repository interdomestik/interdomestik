import { describe, it } from 'vitest';
import { sponsorSalesCases } from './pilot-sponsor-sales.contract.test-support';
import { pilotSalesContractEnabled } from '@/actions/__tests__/pilot-sales.contract-test-support';

describe.runIf(pilotSalesContractEnabled)(
  'sponsor sales under a restricted PostgreSQL role',
  () => {
    const cases = sponsorSalesCases();
    it(
      'leaves a member with expired Paddle coverage pending without mail while sales are closed',
      cases.expiredCoverage,
      30_000
    );
  }
);
