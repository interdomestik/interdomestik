import { describe, expect, it } from 'vitest';

import { recordOfficeCashDepositInput } from './payment-facts-input';

const MAX_MKD_MINOR = 9_223_372_036_854_775_807n;
const REVERSAL_NUMBER = 'REV/42';

const REPLACEMENT = {
  kind: 'replacement',
  depositId: '3f6c1a52-8d4e-4b7a-9c21-5e0f7a9b2d13',
  officeId: '8b2e4d61-0c7f-4a93-8e15-2d6b9f3a7c40',
  legalEntityId: 'c41a9e07-5b3d-4f28-a6e9-7d0c2b8f1e55',
  businessDate: '2026-12-17',
  depositedOn: '2026-12-17',
  amountMkdMinor: 150_000n,
};

const REVERSAL = {
  kind: 'reversal',
  depositId: REPLACEMENT.depositId,
  reversalNumber: REVERSAL_NUMBER,
};

function expectRejectedFor(input: unknown, field: string) {
  const result = recordOfficeCashDepositInput.safeParse(input);
  expect(result.success).toBe(false);
  if (!result.success) {
    const fields = result.error.issues.flatMap(issue =>
      issue.code === 'unrecognized_keys' ? issue.keys : issue.path
    );
    expect(fields).toContain(field);
  }
}

describe('office deposit corrections (synthetic facts)', () => {
  it('positive control: valid replacement and reversal are accepted', () => {
    expect(recordOfficeCashDepositInput.safeParse(REPLACEMENT).success).toBe(true);
    expect(recordOfficeCashDepositInput.safeParse(REVERSAL).success).toBe(true);
  });

  it('accepts amount at lower bound 1', () => {
    expect(
      recordOfficeCashDepositInput.safeParse({ ...REPLACEMENT, amountMkdMinor: 1n }).success
    ).toBe(true);
  });

  it('accepts amount at upper bound 9223372036854775807', () => {
    expect(
      recordOfficeCashDepositInput.safeParse({ ...REPLACEMENT, amountMkdMinor: MAX_MKD_MINOR })
        .success
    ).toBe(true);
  });

  it('rejects amount 0', () => {
    expectRejectedFor({ ...REPLACEMENT, amountMkdMinor: 0n }, 'amountMkdMinor');
  });

  it('rejects amount above the bigint upper bound', () => {
    expectRejectedFor({ ...REPLACEMENT, amountMkdMinor: MAX_MKD_MINOR + 1n }, 'amountMkdMinor');
  });

  it('rejects replacement without link to the original deposit', () => {
    expectRejectedFor(
      {
        kind: REPLACEMENT.kind,
        officeId: REPLACEMENT.officeId,
        legalEntityId: REPLACEMENT.legalEntityId,
        businessDate: REPLACEMENT.businessDate,
        depositedOn: REPLACEMENT.depositedOn,
        amountMkdMinor: REPLACEMENT.amountMkdMinor,
      },
      'depositId'
    );
  });

  it('rejects replacement carrying reversal fields', () => {
    expectRejectedFor({ ...REPLACEMENT, reversalNumber: REVERSAL_NUMBER }, 'reversalNumber');
  });

  it('rejects reversal carrying replacement fields', () => {
    expectRejectedFor(
      { ...REVERSAL, amountMkdMinor: REPLACEMENT.amountMkdMinor },
      'amountMkdMinor'
    );
  });
});
