// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { readSources } from './pilot-sales-admission.test-support';

// WP-10 line 7: sign-in, activation by link, password reset, claims, messages, the expiry notice,
// the roster opt-out link, the tracking link and a share pack ask neither pilot switch, so closing
// them cannot stop service. The sales switch has its own closed list
// (pilot-sales-admission.contract.test.ts); this is the list for public intake. A new file that
// asks it must be a public entry and be added here, never a path of line 7.
const intakeReader =
  /\b(?:authorizeOpenPublicIntake|isPublicIntakeOpenForTenant|isPublicIntakeOpen|readFreeStartDraftIntakeOpen|readPilotSwitch)\b/u;

const intakeCallers = [
  'apps/web/src/actions/admin-settings/pilot-switches.core.ts',
  'apps/web/src/actions/claim-pack-internal.ts',
  'apps/web/src/actions/different-email-recovery.core.ts',
  'apps/web/src/actions/free-start-drafts/lifecycle.core.ts',
  'apps/web/src/actions/free-start-drafts/write-admission.core.ts',
  'apps/web/src/actions/free-start/submit.core.ts',
  'apps/web/src/app/[locale]/(site)/business-membership/_core.entry.tsx',
  'apps/web/src/app/[locale]/(site)/pricing/_core.entry.tsx',
  'apps/web/src/app/api/auth/[...all]/neutral-otp-route.ts',
  'apps/web/src/app/api/auth/[...all]/route.ts',
  'apps/web/src/lib/actions/business-membership-lead-internal.ts',
  'apps/web/src/lib/auth/different-email-recovery-store.ts',
  'apps/web/src/lib/auth/user-authority-assignment.ts',
  'apps/web/src/lib/tenant/public-intake-admission.ts',
  'apps/web/src/lib/tenant/public-offer.ts',
  'packages/database/src/free-start-drafts.ts',
  'packages/database/src/free-start-drafts/intake.ts',
  'packages/database/src/pilot-switch.ts',
  // The daily check of suspension trigger (b) reads the sales switch; it admits and refuses nothing.
  'packages/domain-membership-billing/src/pilot-triggers/closed-sales.ts',
];

describe('paths that stay open while the pilot switches are closed', () => {
  it('lets only the listed public entries ask the public intake switch', () => {
    const asking = [...readSources()]
      .filter(([, text]) => intakeReader.test(text))
      .map(([file]) => file);
    expect(new Set(asking)).toEqual(new Set(intakeCallers));
  });
});
