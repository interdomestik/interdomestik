import { describe, it } from 'vitest';
import { pilotLeadCases } from './pilot-lead-sales.contract.test-support';
import { pilotSalesContractEnabled } from '@/actions/__tests__/pilot-sales.contract-test-support';

describe.runIf(pilotSalesContractEnabled)('lead sales under a restricted PostgreSQL role', () => {
  const cases = pilotLeadCases();
  it(
    'can append and read maker evidence with the runtime role, without update or delete',
    cases.makerPrivileges
  );
  it('records the maker for the payment action', cases.recordMaker);
  it('refuses a status-only request with no payment or maker record', cases.refuseStatusOnly);
  it('rolls the lead and cash attempt back when the audit insert fails', cases.auditRollback);
});
