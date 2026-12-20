// Reviewed C1 successor admissions for the Better Auth 1.7 reset race fix (see c1-admissions.mjs for
// the all-or-nothing semantics; W3d-G successor pattern). Owner approval 2026-12-20 (ledger L7753):
// "i miratoj 3-jat". reset-completion.ts revokes every session once more after the new hash is
// written. The successors rebind only that file; the predecessors stay for main and history.
import { successor } from './c1-admission-successor.mjs';
import { ACQ2C_CREDENTIAL_HARDENING } from './c1-admissions-auth.mjs';
import { WP10_CLOSED_PILOT } from './c1-admissions-pilot.mjs';

const REBIND = {
  'apps/web/src/lib/auth/reset-completion.ts': {
    sha256: '28545c314918b780ddd53f0e99a876f94d57c4e4e12805a8a9e2ae3d3bb6a7c9',
  },
};
const REASON =
  'Better Auth 1.7: the reset plugin revokes every session of the user once more after the new ' +
  'hash is written, so no session from before the password change survives it. The auth ' +
  'instance, identity storage, request authority and tenant transactions are unchanged.';

export const ACQ2C_BETTER_AUTH_17 = successor(ACQ2C_CREDENTIAL_HARDENING, {
  id: 'acq2c-credential-hardening-better-auth-17',
  reason: REASON,
  rebind: REBIND,
});

export const WP10_CLOSED_PILOT_BETTER_AUTH_17 = successor(WP10_CLOSED_PILOT, {
  id: 'wp10-closed-pilot-better-auth-17',
  reason: REASON,
  rebind: REBIND,
});
