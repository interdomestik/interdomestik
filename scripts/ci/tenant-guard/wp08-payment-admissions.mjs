// Exact grants require explicit INSERT column lists at these seven scoped callers.
export const WP08_PAYMENT_CONTRACTS = [
  {
    file: 'packages/domain-membership-billing/src/port/office-bank-invoice.ts',
    unit: 'issueOfficeBankInvoice',
    kinds: { execute: 1 },
    sha256: '55e672891f2d94fc90f22c42c1ff0b7e085f7d1e853e34ceafa767ae141eff63',
    reason:
      'Parameter-bound invoice INSERT in the finance authority transaction. It writes only granted columns for the scoped sale and receiving account.',
  },
  {
    file: 'packages/domain-membership-billing/src/port/office-bank-payment.ts',
    unit: 'verifyOfficeBankTransfer',
    kinds: { execute: 1 },
    sha256: 'c95f2f44708c1bd1d69661f7696256785729943260b7476cb1fa4cb476c07fa9',
    reason:
      'Parameter-bound settlement INSERT with the exact granted columns. The scoped credit SELECT and post-lock reversal check precede the distinct checker write.',
  },
  {
    file: 'packages/domain-membership-billing/src/port/office-bank-statement.ts',
    unit: 'saveStatement',
    kinds: { execute: 1 },
    sha256: 'ac9147152c268c9aa2d343cab704c3ddbfc4a33e3f9dddb0301cc4c827e7003a',
    reason:
      'Column-granted, parameter-bound credit or reversal INSERT in the current finance-authority transaction, with tenant/account and immutable transaction identity.',
  },
  {
    file: 'packages/domain-membership-billing/src/port/office-cash-close.ts',
    unit: 'requestCashOperation',
    kinds: { execute: 1 },
    sha256: '7231502fd99a6dda94db93ca1914392ee05d5d0032b1202d194eca8759b0c81c',
    reason:
      'Parameter-bound, scoped cash-close ingress INSERT for the actor and access tenant. Only granted columns are written and the dispatcher returns a transient result.',
  },
  {
    file: 'packages/domain-membership-billing/src/port/office-cash-collection.ts',
    unit: 'collect',
    kinds: { execute: 1 },
    sha256: '6938b6a52b09f247f6c3a3172b7bfe1c7cdb616316d9f6e835722a569f346c0f',
    reason:
      'Parameter-bound payment INSERT using the frozen sale amount and the staff branch authority, restricted to granted receipt columns.',
  },
  {
    file: 'packages/domain-membership-billing/src/port/office-cash-custody.ts',
    unit: 'handInOfficeCash',
    kinds: { execute: 1 },
    sha256: '4c0b721ef2b30cbfc89dfb5e82657999ff0ab6e32340589fda2d05e8ece244ef',
    reason:
      'Column-scoped hand-in INSERT in a tenant transaction for the authorized collector, payment and receiving office lead.',
  },
  {
    file: 'packages/domain-membership-billing/src/port/office-cash-custody.ts',
    unit: 'verifyOfficeCash',
    kinds: { execute: 1 },
    sha256: '5fa93e15770822cda5d744239b3fa314e49361fe2a389ad2ffb1126f850e6330',
    reason:
      'Column-scoped verification INSERT for the locked cash payment and its hand-in. The office finance checker must differ from the collector.',
  },
];
