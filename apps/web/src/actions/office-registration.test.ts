// @vitest-environment node

import { authorizedSession, MEMBER_A, STAFF_A } from '@/test/safe-action-harness';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ids } from '../../../../packages/database/test/k1-role-writer.fixture';
import {
  approveIdentityClass,
  attestOperators,
  issueScope,
  office,
  seedOffice,
  skopjeDay,
  withOfficeLogin,
} from '../../../../packages/database/test/office-registration.fixture';
import {
  migrateJournal,
  withScratchDatabase,
} from '../../../../packages/database/test/pg/scratch-database';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  audit: vi.fn(),
  write: vi.fn(),
  preview: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@sentry/nextjs', () => ({ setTag: vi.fn(), setUser: vi.fn(), captureException: vi.fn() }));
vi.mock('@interdomestik/domain-membership-billing/office-registration', () => ({
  writeOfficeRegistration: mocks.write,
  previewOfficeRegistration: mocks.preview,
}));

import {
  approveOfficeRegistrationAction,
  previewOfficeRegistrationAction,
  submitOfficeRegistrationAction,
  suspendOfficeRegistrationAction,
  verifyOfficeRegistrationProofAction,
} from './office-registration';

const registrationId = '00000000-0000-4000-8000-000000000128';
const submission = {
  operationKey: '00000000-0000-4000-8000-000000000001',
  registrationId,
  expectedRevision: 0,
  memberName: 'Synthetic Office Member',
  memberEmail: ' Synthetic.Member@Example.invalid ',
  evidenceClass: 'receipt',
  evidenceRef: `receipt:${'a'.repeat(64)}`,
  sourcePaidThrough: '2027-01-31',
};
function withSession(user: Parameters<typeof authorizedSession>[0], sessionId = 'test-session') {
  const actor = authorizedSession(user);
  return { ...actor, session: { ...actor.session, session: { id: sessionId } } };
}
const recorder = withSession(STAFF_A);
const admin = withSession({ id: 'admin-a', role: 'tenant_admin', tenantId: 'tenant-a' });

describe('office registration actions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(recorder);
    mocks.audit.mockResolvedValue({ ok: true });
  });

  it.each(['tenantId', 'actorId', 'role', 'sessionId', 'scopeId', 'memberUserId'])(
    'refuses an injected %s before any command',
    async field => {
      await expect(
        submitOfficeRegistrationAction({ ...submission, [field]: 'test-injected' })
      ).resolves.toMatchObject({ success: false, code: 'VALIDATION_ERROR' });
      expect(mocks.write).not.toHaveBeenCalled();
    }
  );

  it('refuses a member, and staff on a decider command', async () => {
    mocks.authorize.mockResolvedValue(withSession(MEMBER_A));
    await expect(submitOfficeRegistrationAction(submission)).resolves.toMatchObject({
      success: false,
      code: 'FORBIDDEN',
    });
    mocks.authorize.mockResolvedValue(recorder);
    await expect(
      suspendOfficeRegistrationAction({
        operationKey: submission.operationKey,
        registrationId,
        expectedRevision: 3,
        reasonCode: 'evidence_withdrawn',
      })
    ).resolves.toMatchObject({ success: false, code: 'FORBIDDEN' });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('passes the authenticated actor, home tenant and session', async () => {
    mocks.write.mockResolvedValue({
      outcome: 'applied',
      registrationId,
      state: 'pending',
      revision: 1,
    });
    await expect(submitOfficeRegistrationAction(submission)).resolves.toMatchObject({
      success: true,
      data: { outcome: 'applied', state: 'pending' },
    });
    const { operationKey, ...request } = submission;
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith(
      recorder.authority,
      { id: STAFF_A.id, sessionId: 'test-session', homeTenantId: STAFF_A.tenantId },
      operationKey,
      'submit',
      request
    );
  });

  it('records a database denial as a refusal (FORBIDDEN), unlike a conflict', async () => {
    mocks.authorize.mockResolvedValue(admin);
    const proof = {
      operationKey: submission.operationKey,
      registrationId,
      expectedRevision: 1,
      evidenceRef: submission.evidenceRef,
      sourcePaidThrough: submission.sourcePaidThrough,
    };
    mocks.write.mockResolvedValue({ outcome: 'denied' });
    await expect(verifyOfficeRegistrationProofAction(proof)).resolves.toMatchObject({
      success: false,
      code: 'FORBIDDEN',
    });
    expect(mocks.audit).toHaveBeenCalledOnce();
    mocks.audit.mockClear();
    mocks.write.mockResolvedValue({ outcome: 'conflict' });
    await expect(verifyOfficeRegistrationProofAction(proof)).resolves.toMatchObject({
      code: 'OFFICE_REGISTRATION_CONFLICT',
    });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it.each(['closed', 'conflict', 'identity_review', 'inconclusive'])(
    'surfaces %s as an unsuccessful action',
    async outcome => {
      mocks.authorize.mockResolvedValue(admin);
      mocks.write.mockResolvedValue({ outcome });
      await expect(
        verifyOfficeRegistrationProofAction({
          operationKey: submission.operationKey,
          registrationId,
          expectedRevision: 1,
          evidenceRef: submission.evidenceRef,
          sourcePaidThrough: submission.sourcePaidThrough,
        })
      ).resolves.toMatchObject({
        success: false,
        code: `OFFICE_REGISTRATION_${outcome.toUpperCase()}`,
      });
    }
  );

  it('previews without an operation key or revision', async () => {
    mocks.preview.mockResolvedValue({ outcome: 'valid', canonicalDigest: 'b'.repeat(64) });
    const request = {
      registrationId,
      memberName: submission.memberName,
      memberEmail: submission.memberEmail,
      evidenceClass: submission.evidenceClass,
      evidenceRef: submission.evidenceRef,
      sourcePaidThrough: submission.sourcePaidThrough,
    };
    await expect(previewOfficeRegistrationAction(request)).resolves.toMatchObject({
      success: true,
    });
    await expect(previewOfficeRegistrationAction(submission)).resolves.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it.runIf(
    process.env.REQUIRE_RLS_INTEGRATION === '1' || process.env.REQUIRE_OFFICE_ACTION_PROOF === '1'
  )(
    'registers through the mounted actions under the restricted office login',
    async () => {
      const migrations = fileURLToPath(
        new URL('../../../../packages/database/drizzle/', import.meta.url)
      );
      await withScratchDatabase(
        'office_action',
        async (db, _, url) => {
          await migrateJournal(db, migrations);
          const sessions = await seedOffice(db);
          await approveIdentityClass(db);
          const actual = await vi.importActual<
            typeof import('@interdomestik/domain-membership-billing/office-registration')
          >('@interdomestik/domain-membership-billing/office-registration');
          mocks.write.mockImplementation(actual.writeOfficeRegistration);
          const as = (id: string, role: string, sessionId: string) => ({
            authority: mintTestTenantAuthority(ids.pilot, { userId: id, role, purpose: 'session' }),
            session: { user: { id, role, tenantId: ids.pilot }, session: { id: sessionId } },
          });
          const { registration } = await withOfficeLogin(db, url, 'scope_issuer', async issuer => {
            await attestOperators(issuer);
            return issueScope(db, issuer);
          });
          await withOfficeLogin(db, url, 'call', async (_login, commandUrl) => {
            vi.stubEnv('OFFICE_REGISTRATION_DATABASE_URL', commandUrl.href);
            try {
              const paid = await skopjeDay(db, 30);
              const evidenceRef = `receipt:${randomUUID()}`;
              const fields = {
                ...submission,
                registrationId: registration,
                evidenceRef,
                sourcePaidThrough: paid,
              };
              // Neighbouring control: a same-branch colleague is refused with no effect.
              mocks.authorize.mockResolvedValue(as(office.colleague, 'staff', sessions.colleague));
              await expect(submitOfficeRegistrationAction(fields)).resolves.toMatchObject({
                code: 'FORBIDDEN',
              });
              mocks.authorize.mockResolvedValue(as(office.recorder, 'staff', sessions.recorder));
              await expect(submitOfficeRegistrationAction(fields)).resolves.toMatchObject({
                success: true,
                data: { outcome: 'applied', state: 'pending', revision: 1 },
              });
              mocks.authorize.mockResolvedValue(as(office.reviewer, 'staff', sessions.reviewer));
              await expect(
                verifyOfficeRegistrationProofAction({
                  operationKey: randomUUID(),
                  registrationId: registration,
                  expectedRevision: 1,
                  evidenceRef,
                  sourcePaidThrough: paid,
                })
              ).resolves.toMatchObject({ success: true, data: { state: 'proof_verified' } });
              mocks.authorize.mockResolvedValue(
                as(office.decider, 'tenant_admin', sessions.decider)
              );
              await expect(
                approveOfficeRegistrationAction({
                  operationKey: randomUUID(),
                  registrationId: registration,
                  expectedRevision: 2,
                })
              ).resolves.toMatchObject({
                success: true,
                data: { state: 'registered', revision: 3 },
              });
              expect(
                await db`SELECT role, "emailVerified" AS verified FROM "user" WHERE email = ${office.email}`
              ).toEqual([{ role: 'member', verified: false }]);
            } finally {
              vi.unstubAllEnvs();
            }
          });
        },
        { loopbackOnly: true }
      );
    },
    90_000
  );
});
