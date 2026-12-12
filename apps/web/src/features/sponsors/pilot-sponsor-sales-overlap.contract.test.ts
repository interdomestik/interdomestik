import { overlap } from '../../../../../packages/database/test/pool-proof.fixture';
import { registerSponsorSalesCases } from './pilot-sponsor-sales.contract.test-support';
overlap('pilot-sponsor', 2);
registerSponsorSalesCases('race');
