# MODULE — `packages/domain-referrals`

Module contract (R-19). It records what was verified in the code when the settings save got its version check; other parts of the package are named, not described.

## Responsibility

Agent and member referral links, member referral rewards and their settings per tenant.

## Public API: settings (`./member-referrals/settings`)

- `getMemberReferralProgramSettingsCore({ authority })` returns the tenant's settings, or safe defaults when none were saved. Rewards, statistics and the member's view use it. It carries no version.
- `readMemberReferralSettingsForSave({ authority })` returns the same values and `version`, for the one admin screen that saves them. `version` is `updated_at` to the microsecond, `undated` for a stored row without that date, or `''` when there is no row.
- `saveMemberReferralSettings({ authority, observedVersion, settings })` is the only writer of `member_referral_settings`. `settings` is always complete: from a partial save nobody could tell a repeat from a lost change. In one tenant transaction it locks the row, compares and writes:
  - the wanted values already stand there: success with `changed: false`, no write. A repeat after a lost answer is safe;
  - the version is the one read: success with `changed: true`, the new values and a later version;
  - otherwise: `code: 'CONFLICT'` with the current values and their version, no write.

The caller authorizes the administrator, checks the input (a currency is a real ISO code) and records the audit event, only when `changed` is true.

## Data

Owns `member_referral_settings`, `member_referral_rewards` and the referral link tables' writes made here. Every read and write runs through `withTenantAuthority`.
Tests: `pnpm --filter @interdomestik/domain-referrals test:unit`; on PostgreSQL under the restricted role `packages/database/test/member-referral-settings-version.rls.test.ts`.
