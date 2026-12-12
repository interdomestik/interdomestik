import { overlap } from '../../../../database/test/pool-proof.fixture';
import { registerKeyedSendProof } from './send-idempotency.integration.test-support';
overlap('send-idempotency', 2);
registerKeyedSendProof('race');
