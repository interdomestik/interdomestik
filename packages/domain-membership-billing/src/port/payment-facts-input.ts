import { z } from 'zod';

import { preservableText } from './sale-input';

const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$/u);
const paymentId = z.uuid();
const operationKey = preservableText.max(255);
const businessDate = z.iso.date().refine(day => !day.startsWith('0000-'));
const officeScope = {
  officeId: preservableText.max(255),
  legalEntityId: preservableText.max(255),
};
const saleDocument = {
  saleId: preservableText,
  operationKey,
};

export const issueCashReceiptInput = z.strictObject({
  ...saleDocument,
  fiscalSeries: reference,
  fiscalNumber: reference,
});

export const issueBankInvoiceInput = z.strictObject(saleDocument);

export const recordCashHandInInput = z.strictObject({
  paymentId,
  operationKey,
});

export const verifyPaymentInput = z.discriminatedUnion('channel', [
  z.strictObject({ channel: z.literal('cash'), paymentId, operationKey }),
  z.strictObject({
    channel: z.literal('bank_transfer'),
    paymentId,
    operationKey,
    statementAccountRef: reference,
    statementItemRef: reference,
  }),
]);

export const reconcilePaymentInput = z.strictObject({
  paymentId,
  operationKey,
  evidenceRef: reference,
});

export const closeOfficeCashInput = z.strictObject({
  businessDate,
  operationKey,
});

export const closeMembershipOfficeCashInput = closeOfficeCashInput.extend(officeScope);

const depositFacts = {
  ...officeScope,
  businessDate,
  depositedOn: businessDate,
  amountMkdMinor: z.bigint().gt(0n).lte(9_223_372_036_854_775_807n),
};

export const recordOfficeCashDepositInput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('deposit'),
    ...depositFacts,
    bank: reference,
    slipNumber: reference,
  }),
  z.strictObject({
    kind: z.literal('reversal'),
    depositId: z.uuid(),
    reversalNumber: reference,
  }),
  z.strictObject({
    kind: z.literal('replacement'),
    ...depositFacts,
    depositId: z.uuid(),
  }),
]);

export const verifyOfficeCashDepositInput = z.strictObject({ depositId: z.uuid() });
