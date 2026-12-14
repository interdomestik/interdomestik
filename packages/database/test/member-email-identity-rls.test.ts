import test from 'node:test';
import { proveEmailIdentity } from './member-email-identity-rls.proof';

test('the case-insensitive email index holds across tenants under the restricted role', t =>
  proveEmailIdentity(t, 'serial'));
