import test from 'node:test';
import { proveEmailIdentity } from './member-email-identity-rls.proof';
import { overlap } from './pool-proof.fixture';

test('concurrent case variants in two tenants create exactly one account', t => {
  overlap('member-email-identity-rls', 2);
  return proveEmailIdentity(t, 'overlap');
});
