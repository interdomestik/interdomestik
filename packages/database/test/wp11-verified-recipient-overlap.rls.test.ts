import test from 'node:test';
import { overlap } from './pool-proof.fixture';
import { runRecipientProof } from './wp11-verified-recipient-races-rls.test-support';
overlap('wp11-verified-recipient-races-rls', 2);
test('verified recipient locking and snapshot invalidation under the restricted runtime login', t =>
  runRecipientProof(t, 'race'));
