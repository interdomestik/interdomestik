// Staff intake PR2. Neither the predecessor on main nor its unchanged callers are removed.
import ts from 'typescript';
import { sha256 } from './rules-digest.mjs';
import { fingerprint, unitName, unitOf } from './syntax.mjs';
import { successor } from './c1-admission-successor.mjs';
import { WP10_CLOSED_PILOT_BETTER_AUTH_17 } from './c1-admissions-better-auth-17.mjs';
import { WP11_NEUTRAL_OTP_DELIVERY } from './c1-admissions-pilot.mjs';

const READER = 'apps/web/src/lib/auth/member-sign-in-fence-reader.ts';
const READER_SHA = '4b70bc2ff272bded7c9a90799712b9454ee2c3be17740d20612310072596eca3';
const PLUGIN = 'apps/web/src/lib/auth/member-sign-in-fence.ts';

const SI_PR2_MEMBER_FENCE = {
  id: 'si-pr2-member-fence-2026-12',
  reason:
    'Before a session exists, check the exact member or normalized mailbox. No tenant context is issued. The two reads fail closed on missing or failed results.',
  files: [
    {
      file: PLUGIN,
      sha256: '736b9f2ca9a9edc7932772ff50c98908099a97a71a8341f4e504c358a9566d21',
      units: [
        'unavailableSignIn',
        'fencedReads',
        'issue',
        'validatesEmail',
        'redeem',
        'memberFencePlugin',
      ],
    },
    {
      file: READER,
      sha256: READER_SHA,
      units: ['unavailable', 'memberSignInClosed', 'mailboxSignInClosed'],
    },
  ],
  sinkEdges: [],
};
const WP10_CLOSED_PILOT_MEMBER_FENCE = successor(WP10_CLOSED_PILOT_BETTER_AUTH_17, {
  id: 'wp10-closed-pilot-member-fence-2026-12',
  reason:
    'The reviewed provider bundle registers the member fence and retains the Better Auth 1.7 reset hook and tenant-session checks.',
  rebind: {
    'apps/web/src/lib/auth/providers.ts': {
      sha256: '4874d7bd2f4abb0d3ba37263041c43532ef01a984be35a68d565de71360766c8',
    },
  },
});

const WP11_AUTH_DELIVERY = successor(WP10_CLOSED_PILOT_MEMBER_FENCE, {
  id: 'wp11-member-fence-auth-delivery-2026-12',
  reason:
    'The provider forwards exact mail bindings after existing admission. The member fence, reset hook and all other file bindings retain their checks.',
  rebind: {
    'apps/web/src/lib/auth/providers.ts': {
      sha256: '8db689bb613e8399190c31feddf512687c561d8c22d702d7addced9aefabc721',
      units: ['buildAuthProviders', 'scheduleSignInOtpDelivery'],
    },
  },
  add: [
    {
      file: 'apps/web/src/lib/auth/mail-delivery-binding.ts',
      sha256: '7b4a7f056015d80f58483192145e3386dadae9f5cdfdbe7295820ddf7c80de99',
      units: [
        'otpDispatch',
        'activation',
        'withSignInMailBinding',
        'readSignInMailBinding',
        'withActivationMailBinding',
        'readActivationMailBinding',
      ],
    },
  ],
});

const sponsorBinding = WP11_AUTH_DELIVERY.files.find(
  ({ file }) => file === 'apps/web/src/lib/auth/mail-delivery-binding.ts'
);
const WP11_SPONSOR_CALLBACK = successor(WP11_AUTH_DELIVERY, {
  id: 'wp11-sponsor-callback-preparation-2026-12',
  reason: 'Bound the private sponsor callback while its invite entry has no production caller.',
  rebind: {
    [sponsorBinding.file]: {
      sha256: 'fd23bfda7ff6fa5c63a22feb1d226233728110b94e68bbe2578ff54d7a160db3',
      units: [
        ...sponsorBinding.units,
        'sponsorActivation',
        'withSponsorActivationScope',
        'readSponsorActivationScope',
      ],
    },
  },
});

export const MEMBER_FENCE_ADMISSIONS = [
  SI_PR2_MEMBER_FENCE,
  WP10_CLOSED_PILOT_MEMBER_FENCE,
  WP11_AUTH_DELIVERY,
  WP11_SPONSOR_CALLBACK,
  WP11_NEUTRAL_OTP_DELIVERY,
];

const READS = [
  {
    file: READER,
    unit: 'memberSignInClosed',
    kinds: { execute: 1 },
    sha256: '53ee1964cd0a8756fa3843d6d96635266bee7f7b62b39b3055c8e1feb7be0d86',
    reason: 'Pre-session identity refusal using the fixed member fence query.',
  },
  {
    file: READER,
    unit: 'mailboxSignInClosed',
    kinds: { execute: 1 },
    sha256: '23bb2662223a9a9b57a6cbf11c7622978707ef91e12f78cd71b4d8adc3ddbc60',
    reason: 'Pre-session identity refusal using the fixed member fence query.',
  },
];

// The predecessor has no reader. Once either file appears in either tree, both
// operations must be present and used exactly once, including on deletion or drift.
// rules-report applies its ordinary unused-contract checks to the entire pair.
export function memberFenceContracts(sources, schemaAdmission) {
  const trees = [sources, schemaAdmission?.base?.files, schemaAdmission?.candidate?.files];
  if (!trees.some(tree => tree?.has(READER) || tree?.has(PLUGIN))) return [];
  return READS;
}

// Grant this resolved symbol only at the two reviewed execute expressions. The
// ordinary C3 scan still consumes and counts the corresponding contracts.
export function admitsFenceRead({ file, sourceFile }, key, form, node) {
  if (file !== READER || key !== 'packages/database/src/db.ts#dbAdmin' || form !== 'member')
    return false;
  const member = node.parent;
  if (
    !ts.isPropertyAccessExpression(member) ||
    member.expression !== node ||
    member.name.text !== 'execute' ||
    !ts.isCallExpression(member.parent) ||
    member.parent.expression !== member
  )
    return false;
  const unit = unitOf(node);
  const name = unitName(unit, sourceFile);
  return (
    sha256(sourceFile.text) === READER_SHA &&
    READS.some(read => read.unit === name && read.sha256 === sha256(fingerprint(unit, sourceFile)))
  );
}
