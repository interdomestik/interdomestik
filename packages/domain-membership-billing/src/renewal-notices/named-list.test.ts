import { ERASURE_REDACTED_VALUE } from '@interdomestik/database';
import { expect, it } from 'vitest';
import { procedureBlock } from '../../../database/test/privacy-rights.fixture';
import { nameRenewalNoticeRecipient, provenNoticeKind } from './named-list';

const mark = '2040-01-01T00:00:00Z';
const named = { name: 'Test Person', accountName: 'Test Account', memberUserId: 'member' };
const visible = { person: named.name, memberUserId: named.memberUserId };
const hidden = { person: null, memberUserId: null };
const cleared = { ...named, name: '' };
const erased = { ...named, name: ERASURE_REDACTED_VALUE, accountName: ERASURE_REDACTED_VALUE };
const unbound = { ...named, accountName: null, memberUserId: null };

it.each([
  ['company revocation', { ...named, revokedAt: mark }, hidden],
  ['opt-out after term end', { ...named, optedOutAt: mark }, hidden],
  ['legacy opt-out confirmation', { ...named, confirmationId: 'confirmation' }, hidden],
  ['left the company', { ...named, leftCompanyAt: mark }, hidden],
  ['removed roster names', cleared, hidden],
  ['retention clearing', cleared, hidden],
  ['retention purge leaves no recipient row', undefined, hidden],
  ['erased individual account', erased, hidden],
  ['tombstoned by the erasure procedure', { ...named, accountName: erased.accountName }, hidden],
  ['missing user on a bound roster row', { ...named, accountName: null }, hidden],
  ['missing individual user row', undefined, hidden],
  ['ordinary company term end', named, visible],
  ['ordinary individual cancellation', { ...named, accountName: named.name }, visible],
  ['roster entry without an account', unbound, { ...visible, memberUserId: null }],
] as const)('%s', (_state, row, expected) => {
  expect(nameRenewalNoticeRecipient(row)).toEqual(expected);
});

it('matches the user name written by the erasure procedure', () => {
  const sql = procedureBlock('erase-account');
  const writtenName = /update public\."user" t set name = '([^']+)'/u.exec(sql)?.[1];
  expect(writtenName).toBe(ERASURE_REDACTED_VALUE);
});

it.each([
  ['failed', 'smtp_unreachable', 'failed'],
  ['failed', null, 'needs_reconciliation'],
  ['failed', 'provider_unavailable', 'needs_reconciliation'],
  ['needs_reconciliation', 'smtp_unreachable', 'needs_reconciliation'],
] as const)('%s with %s is shown as %s', (kind, lastErrorCode, expected) => {
  expect(provenNoticeKind({ kind, lastErrorCode })).toBe(expected);
});
