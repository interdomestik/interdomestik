import test from 'node:test';

import { runRecipientProof } from './wp11-verified-recipient-races-rls.test-support';

test('verified recipient locking and snapshot invalidation under the restricted runtime login', t =>
  runRecipientProof(t, 'serial'));
