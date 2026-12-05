import './draft-attachment-intent.mocks';
import assert from 'node:assert/strict';
import { beforeEach, expect, it } from 'vitest';

import {
  actAsOwnerWithRole,
  expectNothingWritten,
  initialFile,
  resetDraftAttachmentFixture,
  update,
} from './draft-attachment-intent.fixture';
import { db, OTHER_MEMBER } from './draft-attachment-intent.state';

beforeEach(resetDraftAttachmentFixture);

it('refuses a same-tenant staff update to another member’s draft before storage access', async () => {
  actAsOwnerWithRole('staff');
  assert.ok(db.claim, 'Expected the seeded draft claim');
  db.claim.userId = OTHER_MEMBER;

  await expect(update([initialFile()])).resolves.toEqual({
    success: false,
    error: 'Access denied',
  });
  expectNothingWritten();
  expect(db.storage.list).not.toHaveBeenCalled();
  expect(db.storage.prefix).not.toHaveBeenCalled();
  expect(db.storage.tail).not.toHaveBeenCalled();
  expect(db.storage.remove).not.toHaveBeenCalled();
});
