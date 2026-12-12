import test from 'node:test';
import { proveDraftAttachments } from './draft-claim-attachment-rls.proof';
import { overlap } from './pool-proof.fixture';

test('two drafts race for one evidence object under the restricted role', t => {
  overlap('draft-claim-attachment-rls', 2);
  return proveDraftAttachments(t);
});
