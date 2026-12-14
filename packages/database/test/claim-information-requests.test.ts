import test from 'node:test';
import { proveInformationRequests } from './claim-information-requests.proof';

test('S4 real request command, concurrency, projection and tenant RLS', t =>
  proveInformationRequests(t));
