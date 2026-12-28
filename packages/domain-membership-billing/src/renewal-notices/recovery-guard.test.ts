import { PROVEN_NOT_ACCEPTED, provesNotAccepted } from '@interdomestik/database';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { definiteAuthorizedRenewalFailureCodes, definiteRenewalFailureCodes } from './recovery';

it('selects renewal proof codes compatible with the frozen 0124 guard', () => {
  const migration = readFileSync(
    new URL('../../../database/drizzle/0124_wp14_membership_renewal_notices.sql', import.meta.url),
    'utf8'
  );
  const array = (name: string) => {
    const body = new RegExp(`\\b${name} constant text\\[\\] := ARRAY\\[([^\\]]+)\\]`, 'u').exec(
      migration
    )?.[1];
    expect(body).toBeDefined();
    return [...(body ?? '').matchAll(/'([a-z_]+)'/gu)].map(([, code]) => code);
  };
  expect([...definiteRenewalFailureCodes].sort()).toEqual(array('definite').sort());
  expect([...definiteAuthorizedRenewalFailureCodes].sort()).toEqual([
    'email_suppressed',
    'email_unconfigured',
    'render_failed',
    'resend_pre_acceptance',
    'resend_rejected',
    'smtp_pre_acceptance',
    'transport_deadline_elapsed',
  ]);
  expect(array('ambiguous').every(code => !provesNotAccepted(code))).toBe(true);
  expect(definiteRenewalFailureCodes.every(code => provesNotAccepted(code))).toBe(true);
  expect(PROVEN_NOT_ACCEPTED).toContain('push_rejected');
});
