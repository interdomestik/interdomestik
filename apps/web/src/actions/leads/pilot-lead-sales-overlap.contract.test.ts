import { overlap } from '../../../../../packages/database/test/pool-proof.fixture';
import { describe, it } from 'vitest';
import { pilotLeadCases } from './pilot-lead-sales.contract.test-support';
import { pilotSalesContractEnabled } from '@/actions/__tests__/pilot-sales.contract-test-support';
overlap('pilot-lead', 2);
describe.runIf(pilotSalesContractEnabled)('lead sales under a restricted PostgreSQL role', () => {
  const cases = pilotLeadCases();
  it(
    'isolates S1/S1b across tenants and finishes an in-flight sale before closing the switch',
    cases.isolateSales,
    30_000
  );
});
