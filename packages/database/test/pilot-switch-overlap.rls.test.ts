import { overlap } from './pool-proof.fixture';
import { registerPilotSwitchProof } from './pilot-switch-rls.test-support';
overlap('pilot-switch-rls', 2);
registerPilotSwitchProof('race');
