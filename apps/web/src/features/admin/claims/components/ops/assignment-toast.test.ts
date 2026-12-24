import { LOCALES } from '@/i18n/locales';
import { describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_CONFLICT_ERROR,
  ASSIGNMENT_DRAFT_ERROR,
  ASSIGNMENT_TARGET_DENIED_ERROR,
  ASSIGNMENT_TERMINAL_ERROR,
} from '../../actions/ops-assignment-errors';
import { assignmentErrorToastKey } from './assignment-toast';

describe('assignmentErrorToastKey', () => {
  it.each([
    [ASSIGNMENT_CONFLICT_ERROR, 'errors.conflict'],
    [ASSIGNMENT_DRAFT_ERROR, 'errors.draft'],
    [ASSIGNMENT_TARGET_DENIED_ERROR, 'errors.target_denied'],
    [ASSIGNMENT_TERMINAL_ERROR, 'errors.closed'],
  ])('maps the server denial %j to a localized key', (error, key) => {
    expect(assignmentErrorToastKey(error)).toBe(key);
  });

  it('has its own sentence for a closed case in every language, for the office and for staff', async () => {
    const texts = await Promise.all(
      LOCALES.map(async locale => {
        const [{ default: office }, { default: common }] = await Promise.all([
          import(`@/messages/${locale}/admin-claims.json`),
          import(`@/messages/${locale}/common.json`),
        ]);
        return [
          office.admin.claims_page.assignment.errors.closed,
          common.common.claimStatusErrors.assignmentClosed,
        ] as string[];
      })
    );
    for (const text of texts.flat()) expect(text).toMatch(/^\p{Lu}.+\.$/u);
    for (const side of [0, 1]) {
      expect(new Set(texts.map(pair => pair[side])).size).toBe(LOCALES.length);
    }
  });

  it.each([undefined, null, '', 'Unauthorized', 'Action failed. Please try again.'])(
    'returns null for %j so callers use their generic localized failure',
    error => {
      expect(assignmentErrorToastKey(error)).toBeNull();
    }
  );
});
