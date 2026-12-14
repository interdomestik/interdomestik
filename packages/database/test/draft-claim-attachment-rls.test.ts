import test from 'node:test';
import { proveDraftAttachments } from './draft-claim-attachment-rls.proof';

test('R-37 draft attachments: refusal, rollback and object locks under the restricted role', t =>
  proveDraftAttachments(t));
