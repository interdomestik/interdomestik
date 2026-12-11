import { describe, expect, it } from 'vitest';

import {
  closeMembershipOfficeCashInput,
  closeOfficeCashInput,
  issueBankInvoiceInput,
  issueCashReceiptInput,
  reconcilePaymentInput,
  recordCashHandInInput,
  recordOfficeCashDepositInput,
  verifyOfficeCashDepositInput,
  verifyPaymentInput,
} from './payment-facts-input';

const sale = { saleId: 'synthetic-sale', operationKey: 'issue-1' };
const payment = { paymentId: '34025176-2a24-43c1-b7b2-09b914d8211f', operationKey: 'record-1' };
const fiscal = { fiscalSeries: 'SK/01', fiscalNumber: '00042' };
const statement = { statementAccountRef: 'synthetic-account', statementItemRef: 'item-1' };

describe('WP-08 dormant payment inputs', () => {
  it('accepts references for the two approved channels', () => {
    expect(issueCashReceiptInput.parse({ ...sale, ...fiscal }).fiscalNumber).toBe('00042');
    expect(issueBankInvoiceInput.parse(sale)).toEqual(sale);
    expect(recordCashHandInInput.parse(payment)).toEqual(payment);
    expect(verifyPaymentInput.parse({ ...payment, channel: 'cash' }).channel).toBe('cash');
    expect(
      verifyPaymentInput.parse({ ...payment, ...statement, channel: 'bank_transfer' })
    ).toMatchObject(statement);
    expect(reconcilePaymentInput.parse({ ...payment, evidenceRef: 'deposit-1' }).evidenceRef).toBe(
      'deposit-1'
    );
    expect(
      closeOfficeCashInput.parse({ businessDate: '2028-02-29', operationKey: 'close-1' })
        .businessDate
    ).toBe('2028-02-29');
  });

  it('refuses supplied authority, financial facts and document identity', () => {
    expect(
      issueCashReceiptInput.safeParse({ ...sale, ...fiscal, collectorId: 'other' }).success
    ).toBe(false);
    expect(
      issueBankInvoiceInput.safeParse({ ...sale, amount: 100n, transferReference: 'fake' }).success
    ).toBe(false);
    expect(recordCashHandInInput.safeParse({ ...payment, tenantId: 'other' }).success).toBe(false);
    expect(
      verifyPaymentInput.safeParse({
        ...payment,
        ...statement,
        channel: 'bank_transfer',
        verifiedAt: 'now',
      }).success
    ).toBe(false);
    expect(
      reconcilePaymentInput.safeParse({
        ...payment,
        evidenceRef: 'deposit-1',
        legalEntityId: 'other',
      }).success
    ).toBe(false);
    expect(
      closeOfficeCashInput.safeParse({
        businessDate: '2028-02-29',
        operationKey: 'close-1',
        officeId: 'other',
      }).success
    ).toBe(false);
  });

  it('rejects malformed references, impossible dates and card input', () => {
    expect(issueCashReceiptInput.safeParse({ ...sale, ...fiscal, fiscalNumber: ' ' }).success).toBe(
      false
    );
    expect(verifyPaymentInput.safeParse({ ...payment, channel: 'card' }).success).toBe(false);
    expect(
      verifyPaymentInput.safeParse({ ...payment, ...statement, channel: 'cash' }).success
    ).toBe(false);
    expect(verifyPaymentInput.safeParse({ ...payment, channel: 'bank_transfer' }).success).toBe(
      false
    );
    expect(
      closeOfficeCashInput.safeParse({ businessDate: '2027-02-29', operationKey: 'close-1' })
        .success
    ).toBe(false);
  });
});

describe('WP-08 membership office close inputs', () => {
  const scope = { officeId: 'sample-office', legalEntityId: 'sample-entity' };
  const businessDate = '2028-02-29';
  const slip = {
    kind: 'deposit',
    ...scope,
    businessDate,
    bank: 'sample-bank',
    slipNumber: 'SLIP/42',
    depositedOn: businessDate,
    amountMkdMinor: 12_300n,
  };
  const depositId = payment.paymentId;

  it('accepts an exact deposit slip, an original reference for its reversal, and an office day', () => {
    expect(recordOfficeCashDepositInput.parse(slip)).toEqual(slip);
    const reversal = { kind: 'reversal', depositId, reversalNumber: 'REV/42' };
    expect(recordOfficeCashDepositInput.parse(reversal)).toEqual(reversal);
    expect(verifyOfficeCashDepositInput.parse({ depositId })).toEqual({ depositId });
    const close = { ...scope, businessDate, operationKey: 'sample-close' };
    expect(closeMembershipOfficeCashInput.parse(close)).toEqual(close);
  });

  it('refuses caller-supplied verification and close totals and invalid minor units', () => {
    expect(recordOfficeCashDepositInput.safeParse({ ...slip, verifierId: 'other' }).success).toBe(
      false
    );
    expect(recordOfficeCashDepositInput.safeParse({ ...slip, amountMkdMinor: 0n }).success).toBe(
      false
    );
    expect(recordOfficeCashDepositInput.safeParse({ ...slip, amountMkdMinor: -1n }).success).toBe(
      false
    );
    expect(verifyOfficeCashDepositInput.safeParse({ depositId, amountMkdMinor: 1n }).success).toBe(
      false
    );
    expect(
      closeMembershipOfficeCashInput.safeParse({
        ...scope,
        businessDate,
        operationKey: 'sample-close',
        depositedAmountMkdMinor: 12_300n,
      }).success
    ).toBe(false);
  });
});
