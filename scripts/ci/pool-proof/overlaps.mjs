// Exact runner file -> proof id, runtime cap, optional distinct admin cap.
export const overlaps = Object.freeze({
  'packages/database/test/claim-evidence-expiry-overlap.rls.test.ts': ['claim-evidence-expiry', 2],
  'packages/database/test/claim-information-requests-overlap.rls.test.ts': [
    'claim-information-requests',
    2,
  ],
  'packages/database/test/draft-claim-attachment-overlap.rls.test.ts': [
    'draft-claim-attachment-rls',
    2,
  ],
  'packages/database/test/free-start-drafts-repository-overlap.rls.test.ts': [
    'free-start-drafts-repository',
    2,
  ],
  'packages/database/test/member-email-identity-overlap.rls.test.ts': [
    'member-email-identity-rls',
    2,
  ],
  'packages/database/test/member-referral-settings-version.rls.test.ts': [
    'member-referral-settings-version.rls',
    2,
  ],
  'packages/database/test/office-agent-contact-requests-overlap.rls.test.ts': [
    'office-agent-contact-requests-rls',
    2,
  ],
  'packages/database/test/claim-authority-regrant-writer-overlap.rls.test.ts': [
    'claim-authority-regrant-writer',
    2,
    1,
  ],
  'packages/database/test/claim-correspondence-inbound-pilot-overlap.rls.test.ts': [
    'claim-correspondence-inbound-pilot',
    2,
    1,
  ],
  'packages/database/test/claim-correspondence-draft-race.test.ts': [
    'claim-correspondence-draft-race',
    2,
    1,
  ],
  'packages/database/test/claim-recipient-proof.rls.test.ts': ['claim-recipient-proof', 2, 1],
  'packages/database/test/tenant-authority-overlap.rls.test.ts': [
    'tenant-authority-overlap.rls',
    4,
  ],
  'packages/database/test/tenant-locale-overlap.rls.test.ts': ['tenant-locale-overlap.rls', 2],
  'packages/database/test/s8-claim-restricted-rls-concurrency.test.ts': [
    's8-claim-restricted-rls-concurrency',
    4,
  ],
  'packages/database/test/member-notes-restricted-rls-races.test.ts': [
    'member-notes-restricted-rls-races',
    2,
  ],
  'packages/database/test/staff-assignment-audit.test.ts': ['staff-assignment-audit', 4],
  'packages/database/test/cash-resubmit-concurrency.test.ts': ['cash-resubmit-concurrency', 4],
  'packages/database/test/pilot-switch-overlap.rls.test.ts': ['pilot-switch-rls', 2],
  'packages/database/test/wp11-verified-recipient-overlap.rls.test.ts': [
    'wp11-verified-recipient-races-rls',
    2,
  ],
  'packages/database/test/wp11-claim-status-overlap.rls.test.ts': ['wp11-claim-status-rls', 4],
  'packages/database/test/wp11-claim-response-order-rls.test.ts': [
    'wp11-claim-response-order-rls',
    4,
  ],
  'packages/database/test/wp11-claim-recovery-coverage-rls.test.ts': [
    'wp11-claim-recovery-coverage-rls',
    4,
  ],
  'packages/database/test/wp11-claim-recovery-usage-rls.test.ts': [
    'wp11-claim-recovery-usage-rls',
    4,
  ],
  'packages/database/test/wp11-notification-consumer-rls.test.ts': [
    'wp11-notification-consumer-rls',
    2,
  ],
  'packages/domain-claims/src/claims/message-integration/send-idempotency-overlap.integration.test.ts':
    ['send-idempotency', 2, 1],
  'packages/domain-claims/src/claims/message-integration/send-reassignment.integration.test.ts': [
    'send-reassignment',
    2,
    1,
  ],
  'packages/domain-membership-billing/src/expiry-deliveries/expiry-authorization-race.rls.test.ts':
    ['expiry-authorization-race', 2],
  'packages/domain-membership-billing/src/port/individual-sales-overlap.rls.test.ts': [
    'individual-sales',
    2,
  ],
  'apps/web/src/actions/leads/pilot-lead-sales.cash-overlap.contract.test.ts': ['pilot-cash', 2],
  'apps/web/src/actions/leads/pilot-lead-sales-overlap.contract.test.ts': ['pilot-lead', 2],
  'apps/web/src/features/sponsors/pilot-sponsor-sales-overlap.contract.test.ts': [
    'pilot-sponsor',
    2,
  ],
  'apps/web/src/lib/actions/agent-import-sales.contract.test.ts': ['pilot-import', 2],
  'packages/domain-membership-billing/test/exchange-rates-overlap.test.ts': [
    'exchange-publication',
    2,
  ],
});
