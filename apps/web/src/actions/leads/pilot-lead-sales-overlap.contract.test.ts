import { overlap } from '../../../../../packages/database/test/pool-proof.fixture';
import { registerPilotLeadCases } from './pilot-lead-sales.contract.test-support';
overlap('pilot-lead', 2);
registerPilotLeadCases('race');
