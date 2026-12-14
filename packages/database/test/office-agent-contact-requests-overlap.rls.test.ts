import test from 'node:test';
import { proveOfficeContact } from './office-agent-contact-requests-rls.proof';
import { overlap } from './pool-proof.fixture';

test('concurrent contact and outcome retries produce one request and one terminal result', t => {
  overlap('office-agent-contact-requests-rls', 2);
  return proveOfficeContact(t);
});
