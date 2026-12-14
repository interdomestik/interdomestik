import { overlap } from '../../../../../packages/database/test/pool-proof.fixture';
import { describe, it } from 'vitest';
import { sponsorSalesCases } from './pilot-sponsor-sales.contract.test-support';
import { pilotSalesContractEnabled } from '@/actions/__tests__/pilot-sales.contract-test-support';
overlap('pilot-sponsor', 2);
describe.runIf(pilotSalesContractEnabled)(
  'sponsor sales under a restricted PostgreSQL role',
  () => {
    const cases = sponsorSalesCases();
    it(
      'provisions an admitted entry and leaves later entries pending after the stop',
      cases.admittedEntry,
      30_000
    );
    it(
      'refuses company approval while closed, permits rejection and serializes approval with a flip',
      cases.approvalFlip,
      30_000
    );
  }
);
