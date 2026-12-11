// Exact schema block measured on published WP-14 → the WP-08 release candidate.
export const WP08_SCHEMA_TRANSITION = {
  barrier: {
    length: 2624,
    before: '0922560c078f54a56ab6b1b24954104dc09f204afe2268ef574c45d0cd80986d',
    after: 'c157e0a0e5c2d516220a685b908a1fa84e6e31ee837c5e98939336dc83af2cfe',
    suffix:
      "export * from './membership-bank-accounts';\nexport * from './membership-bank-statement-items';\nexport * from './membership-cash-deposits';\nexport * from './membership-payment-close';\nexport * from './membership-payment-settlements';\nexport * from './membership-payments';\n",
  },
  entries: {
    'packages/database/src/tenant.ts#withTenantContext': [
      'v2:ec54addd0c743e3dde04e5c2a5eb0804442c384f16bf1e48729b4f4c9bc8dba3',
      'v2:8776551e5f2643ce4a16925c5db0b4766b400f10a1e1f9a57ebf30acec846229',
    ],
    'packages/database/src/tenant.ts#withTenantDb': [
      'v2:78d3ea05d64d79df78347eeab06e6410b1458ce0bddc40c77fef8627e06fd637',
      'v2:b53a73bc015d48e095f59db614501f0863219a9554dec6fe0ea1191f2928c97b',
    ],
    'packages/database/src/db.ts#db': [
      'v2:d3161753ae14e48b2804999117d25018c4739218365a5f3a38622ffd161ed1d7',
      'v2:fd9f25af0f9c6e477c901cb89765ecaaf6c63212a8eac797362da3d3ae8cbbf7',
    ],
  },
  modules: [
    [
      'packages/database/src/schema/membership-bank-accounts.ts',
      '87a511a7b63f1b91472091e1e27cecf842b74e426104c298f3e4298894e684e6',
      [
        ['drizzle-orm', [], 'drizzle-orm', false],
        ['drizzle-orm/pg-core', [], 'drizzle-orm/pg-core', false],
        [
          './tenant-entity-decomposition',
          ['packages/database/src/schema/tenant-entity-decomposition.ts'],
          null,
          false,
        ],
      ],
    ],
    [
      'packages/database/src/schema/membership-bank-statement-items.ts',
      'd9509834b341a71f3ca034455fd87c1506744f7237ed0c73c857981c28becd9f',
      [
        ['drizzle-orm', [], 'drizzle-orm', false],
        ['drizzle-orm/pg-core', [], 'drizzle-orm/pg-core', false],
        ['./auth', ['packages/database/src/schema/auth.ts'], null, false],
        [
          './membership-bank-accounts',
          ['packages/database/src/schema/membership-bank-accounts.ts'],
          null,
          false,
        ],
      ],
    ],
    [
      'packages/database/src/schema/membership-cash-deposits.ts',
      '15f4ecbbc8f230e2e5f6acd051b1d7ee44fa5e7d7502c49fe2e61b71bcdbcc48',
      [
        ['drizzle-orm', [], 'drizzle-orm', false],
        ['drizzle-orm/pg-core', [], 'drizzle-orm/pg-core', false],
        ['./auth', ['packages/database/src/schema/auth.ts'], null, false],
        ['./rbac', ['packages/database/src/schema/rbac.ts'], null, false],
        [
          './tenant-entity-decomposition',
          ['packages/database/src/schema/tenant-entity-decomposition.ts'],
          null,
          false,
        ],
      ],
    ],
    [
      'packages/database/src/schema/membership-payment-close.ts',
      'd519f47b22699800658b62f3650969c94063df8b0acb0140fe2bed809eab7f30',
      [
        ['drizzle-orm', [], 'drizzle-orm', false],
        ['drizzle-orm/pg-core', [], 'drizzle-orm/pg-core', false],
        ['./auth', ['packages/database/src/schema/auth.ts'], null, false],
        ['./rbac', ['packages/database/src/schema/rbac.ts'], null, false],
        [
          './tenant-entity-decomposition',
          ['packages/database/src/schema/tenant-entity-decomposition.ts'],
          null,
          false,
        ],
      ],
    ],
    [
      'packages/database/src/schema/membership-payment-settlements.ts',
      'b26957e06a629718eb0e8aaaa84e9b68ad64493ea6094ecb413c8da0706e1328',
      [
        ['drizzle-orm', [], 'drizzle-orm', false],
        ['drizzle-orm/pg-core', [], 'drizzle-orm/pg-core', false],
        ['./auth', ['packages/database/src/schema/auth.ts'], null, false],
        [
          './membership-bank-statement-items',
          ['packages/database/src/schema/membership-bank-statement-items.ts'],
          null,
          false,
        ],
        [
          './membership-payments',
          ['packages/database/src/schema/membership-payments.ts'],
          null,
          false,
        ],
      ],
    ],
    [
      'packages/database/src/schema/membership-payments.ts',
      '3b7e043ed5e027170c81d8b6c6f1d36bad08162714a6761f504ba6888c5aee75',
      [
        ['drizzle-orm', [], 'drizzle-orm', false],
        ['drizzle-orm/pg-core', [], 'drizzle-orm/pg-core', false],
        ['./auth', ['packages/database/src/schema/auth.ts'], null, false],
        ['./membership-sales', ['packages/database/src/schema/membership-sales.ts'], null, false],
        [
          './membership-bank-accounts',
          ['packages/database/src/schema/membership-bank-accounts.ts'],
          null,
          false,
        ],
        ['./rbac', ['packages/database/src/schema/rbac.ts'], null, false],
      ],
    ],
  ],
};
