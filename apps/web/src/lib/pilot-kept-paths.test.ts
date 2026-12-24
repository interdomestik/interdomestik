// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { readSources } from './pilot-sales-admission.test-support';

// WP-10 line 7: sign-in, activation by link, password reset, claims, messages, the expiry notice,
// the roster opt-out link, the tracking link and a share pack ask neither pilot switch, so closing
// them cannot stop service. pilot-kept-paths.behaviour.test.ts runs those paths with both switches
// closed. This list only shows a new file that asks the public-intake switch, directly or through
// the public offer. The sales switch has its own closed list (pilot-sales-admission.contract.test.ts).
const intakeReaders = [
  'authorizeOpenPublicIntake',
  'isPublicCheckoutOpen',
  'isPublicIntakeOpen',
  'isPublicIntakeOpenForTenant',
  'readFreeStartDraftIntakeOpen',
  'readPilotSwitch',
  'readPublicOffer',
];
const intakeReader = new RegExp(String.raw`\b(?:${intakeReaders.join('|')})\b`, 'u');
// A function exported here answers from the switch, so its name belongs in the list above.
const readerModules = [
  'apps/web/src/lib/tenant/public-intake-admission.ts',
  'apps/web/src/lib/tenant/public-offer.ts',
];

const intakeCallers = [
  'apps/web/src/actions/admin-settings/pilot-switches.core.ts',
  'apps/web/src/actions/claim-pack-internal.ts',
  'apps/web/src/actions/different-email-recovery.core.ts',
  'apps/web/src/actions/free-start-drafts/lifecycle.core.ts',
  'apps/web/src/actions/free-start-drafts/write-admission.core.ts',
  'apps/web/src/actions/free-start/submit.core.ts',
  // The login page asks for one link only; the sign-in itself never does (behaviour test).
  'apps/web/src/app/[locale]/(auth)/login/_core.entry.tsx',
  'apps/web/src/app/[locale]/(site)/business-membership/_core.entry.tsx',
  'apps/web/src/app/[locale]/(site)/pricing/_core.entry.tsx',
  'apps/web/src/app/[locale]/page.tsx',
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
];

describe('paths that stay open while the pilot switches are closed', () => {
  it('lets only the listed public entries ask the public intake switch', () => {
    const asking = [...readSources()]
      .filter(([file, text]) => !file.includes('-test-mocks.') && intakeReader.test(text))
      .map(([file]) => file);
    expect(new Set(asking)).toEqual(new Set(intakeCallers));
  });

  it('knows every function that answers from the switch for a public page', () => {
    const sources = readSources();
    const exported = readerModules.flatMap(file => [
      ...(sources.get(file) ?? '').matchAll(/export (?:async )?function (\w+)/gu),
    ]);
    expect(exported.length).toBeGreaterThan(0);
    expect(intakeReaders).toEqual(expect.arrayContaining(exported.map(([, name]) => name)));
  });
});
