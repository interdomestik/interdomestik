import test from 'node:test';
import { proveInformationRequests } from './claim-information-requests.proof';
import { overlap } from './pool-proof.fixture';

test('concurrent creation and fulfilment retries produce one request and one outcome', t => {
  overlap('claim-information-requests', 2);
  return proveInformationRequests(t);
});
