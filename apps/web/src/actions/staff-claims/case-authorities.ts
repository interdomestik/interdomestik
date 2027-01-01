'use server';

import { defineAction } from '@/lib/safe-action';
import {
  recordCaseAuthority as recordAuthority,
  recordCaseAuthorityInputSchema,
  revokeCaseAuthority as revokeAuthority,
  revokeCaseAuthorityInputSchema,
} from '@interdomestik/domain-claims/claims/case-authorities';
import {
  updateGreenCardCaseFields as updateCaseFields,
  updateGreenCardCaseFieldsInputSchema,
} from '@interdomestik/domain-claims/claims/green-card-case-fields';
import { ROLES } from '@interdomestik/shared-auth';
import { registerActionFailure } from './register-action-failure';
import { withoutParameters } from './register-failure';

export const recordCaseAuthority = defineAction({
  name: 'staffClaims.recordCaseAuthority',
  basis: { kind: 'role', roles: [ROLES.staff, ROLES.admin, ROLES.tenant_admin] },
  subject: { type: 'claim', from: 'claimId' },
  input: recordCaseAuthorityInputSchema,
  async handler(input, { authority, session }) {
    const result = await withoutParameters(
      recordAuthority(session, authority, input),
      'case authority write'
    );
    if (result.ok) return { authorityId: result.authorityId };
    return registerActionFailure(result);
  },
});

export const revokeCaseAuthority = defineAction({
  name: 'staffClaims.revokeCaseAuthority',
  basis: { kind: 'role', roles: [ROLES.staff, ROLES.admin, ROLES.tenant_admin] },
  subject: { type: 'claim', from: 'claimId' },
  input: revokeCaseAuthorityInputSchema,
  async handler(input, { authority, session }) {
    const result = await withoutParameters(
      revokeAuthority(session, authority, input),
      'case authority write'
    );
    if (result.ok) return { authorityId: result.authorityId };
    return registerActionFailure(result);
  },
});

export const updateGreenCardCaseFields = defineAction({
  name: 'staffClaims.updateGreenCardCaseFields',
  basis: { kind: 'role', roles: [ROLES.staff, ROLES.admin, ROLES.tenant_admin] },
  subject: { type: 'claim', from: 'claimId' },
  input: updateGreenCardCaseFieldsInputSchema,
  async handler(input, { authority, session }) {
    const result = await withoutParameters(
      updateCaseFields(session, authority, input),
      'case fields write'
    );
    if (result.ok) return result.fields;
    return registerActionFailure(result);
  },
});
