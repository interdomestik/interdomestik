import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';
import { withDomainPools } from './claim-correspondence-domain.fixture';
import { runSequentially } from './in-order';
import { quoteSqlLiteral } from './rls-test-connection';
import { provePushEndpointCollisions } from './runtime-grants-push-collision.proof';

/** Supply a verified session at Better Auth's API seam and stub object storage.
 * App admission, tenant contexts, commands and PostgreSQL writes are real. */
export async function proveAuthenticatedRuntimeEntries(
  owner: postgres.Sql,
  admin: postgres.Sql,
  login: postgres.Sql
) {
  const [actor] = await admin<
    { id: string; email: string; name: string; branchId: string; tenantId: string }[]
  >`
    select u.id, u.email, u.name, u.branch_id as "branchId", u.tenant_id as "tenantId"
    from "user" u join subscriptions s on s.user_id = u.id and s.tenant_id = u.tenant_id
    where u.role = 'member' and u.tenant_id = 'tenant_mk' and s.status = 'active'
      and u.branch_id is not null order by u.id limit 1`;
  assert.ok(actor, 'golden seed includes an active member');
  const session = { user: { ...actor, role: 'member' } };
  const needsUploadSecret = process.env.CLAIM_UPLOAD_INTENT_SECRET === undefined;
  const endpoint = 'https://example.test/runtime-identity';
  const title = 'Journal runtime authority probe';
  const fixturePrefix = 'file:///runtime-grants-auth-test/';
  const authSessionUrl = `${fixturePrefix}auth-session.json`;
  const webSource = new URL('../../../apps/web/src/', import.meta.url);
  const shims: Record<string, string> = {
    auth: "exports.auth = { api: { getSession: async () => (await import('./auth-session.json', { with: { type: 'json' } })).default } };",
    'next/headers': 'exports.headers = async () => new Headers();',
    'next/cache': 'exports.revalidatePath = () => {}; exports.revalidateTag = () => {};',
    'next/server':
      'exports.NextResponse = { json: (value, options) => Response.json(value, options) };',
    'server-only': '',
    '@sentry/nextjs':
      'exports.setUser = () => {}; exports.setTag = () => {}; exports.captureException = () => {}; exports.captureMessage = () => {};',
    '@/lib/storage/service-role': `
      exports.uploadTenantObject = async () => ({ error: null });
      exports.usesDeterministicE2EStorage = () => true;
    `,
    'rate-limit':
      'exports.enforceRateLimit = async () => null; exports.enforceRateLimitForAction = async () => ({ limited: false });',
  };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === './auth-session.json' && context.parentURL === `${fixturePrefix}auth`) {
        return { url: authSessionUrl, format: 'json', shortCircuit: true };
      }
      let seam = specifier;
      if (
        specifier === '@/lib/auth' ||
        (specifier === './auth' && context.parentURL?.includes('/apps/web/src/lib/'))
      )
        seam = 'auth';
      if (specifier === '@/lib/rate-limit') seam = 'rate-limit';
      if (Object.hasOwn(shims, seam)) {
        return { url: fixturePrefix + seam, format: 'commonjs', shortCircuit: true };
      }
      // The database test runner loads its own tsconfig, which has no web alias.
      if (specifier.startsWith('@/') && context.parentURL?.startsWith(webSource.href)) {
        return nextResolve(fileURLToPath(new URL(specifier.slice(2), webSource)), context);
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === authSessionUrl) {
        return { format: 'json', source: JSON.stringify(session), shortCircuit: true };
      }
      return url.startsWith(fixturePrefix)
        ? { format: 'commonjs', source: shims[url.slice(fixturePrefix.length)], shortCircuit: true }
        : nextLoad(url, context);
    },
  });
  try {
    if (needsUploadSecret) process.env.CLAIM_UPLOAD_INTENT_SECRET = randomBytes(32).toString('hex');
    await withDomainPools(admin, login, async () => {
      const { currentLegalVersions } = await import('../../domain-privacy/src/acceptance');
      await runSequentially(Object.entries(currentLegalVersions), async ([kind, version]) => {
        await admin`insert into legal_acceptances
          (id, tenant_id, subject_user_id, document_kind, document_version, locale, text_sha256, source_surface)
          select gen_random_uuid()::text, ${actor.tenantId}, ${actor.id}, kind, version, locale, text_sha256, 'member_activation'
          from legal_document_versions where kind = ${kind} and version = ${version} and locale = 'en'
          on conflict (tenant_id, subject_user_id, document_kind, document_version) do nothing`;
      });
      assert.equal(
        (await admin`select id from legal_acceptances where subject_user_id = ${actor.id}`).length,
        2
      );
      const { sessionRouteOrigins } = await import('../../../apps/web/src/lib/safe-route.origins');
      const [origin] = sessionRouteOrigins();
      assert.ok(origin, 'the authenticated route proof needs a configured origin');
      const fetchMetadata = { Origin: origin, 'Sec-Fetch-Site': 'same-origin' };
      const { POST } = await import('../../../apps/web/src/app/api/settings/push/route');
      await provePushEndpointCollisions(owner, admin, actor, POST, origin);

      const evidenceClaimId = `b1-evidence-${randomUUID()}`;
      await admin`insert into claim (id, tenant_id, "userId", branch_id, title, category,
        "companyName", case_lifecycle_state, recovery_lifecycle_state)
        values (${evidenceClaimId}, ${actor.tenantId}, ${actor.id}, ${actor.branchId},
          'Evidence authority fixture', 'vehicle', 'Synthetic company', 'submitted', 'not_started')`;
      // Fail the real write if the context passed by the authenticated surface is inconsistent.
      const expectedActor = quoteSqlLiteral(actor.id);
      await admin.unsafe(`
        create function public.b1_request_scope_probe() returns trigger
        language plpgsql security invoker set search_path = pg_catalog as $body$
        begin
          if session_user <> 'interdomestik_runtime_rls' or current_user <> session_user
            or current_setting('app.current_tenant_id', true) is distinct from new.tenant_id
            or current_setting('app.current_access_tenant_id', true) is distinct from new.tenant_id
            or current_setting('app.user_role', true) is distinct from 'member' then
            raise exception 'Unexpected authenticated request PostgreSQL context';
          end if;
          if tg_nargs = 1 and (
            current_setting('app.current_actor_id', true) is distinct from tg_argv[0]
            or current_setting('app.current_actor_role', true) is distinct from 'member'
          ) then
            raise exception 'Unexpected authenticated request PostgreSQL actor';
          end if;
          return new;
        end;
        $body$;
        create trigger b1_request_scope_push before insert on public.push_subscriptions
          for each row execute function public.b1_request_scope_probe();
        create trigger b1_request_scope_claim before insert on public.claim
          for each row execute function public.b1_request_scope_probe();
        create trigger b1_request_scope_evidence before insert on public.claim_documents
          for each row execute function public.b1_request_scope_probe(${expectedActor});
      `);

      const injection = {
        userId: 'request-imposter',
        tenantId: 'request-tenant',
        role: 'tenant_admin',
      };
      const route = await POST(
        new Request(new URL('/api/settings/push', origin), {
          method: 'POST',
          headers: { ...fetchMetadata, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint,
            keys: { p256dh: 'fixture-key', auth: 'fixture-auth' },
            ...injection,
          }),
        })
      );
      assert.equal(route.status, 200);
      assert.deepEqual(
        [
          ...(await admin`select user_id, tenant_id from push_subscriptions
        where endpoint = ${endpoint}`),
        ],
        [{ user_id: actor.id, tenant_id: actor.tenantId }]
      );

      const { createClaim } = await import('../../../apps/web/src/actions/claims.core');
      const form = new FormData();
      for (const [name, value] of Object.entries({
        title,
        category: 'vehicle',
        companyName: 'Synthetic company',
        ...injection,
      }))
        form.set(name, value);
      const action = await createClaim(null, form);
      assert.equal(action.success, true);
      const [claim] = await admin<{ id: string; owner: string; tenant: string }[]>`
        select id, "userId" as owner, tenant_id as tenant from claim where title = ${title}`;
      assert.equal(claim?.owner, actor.id);
      assert.equal(claim?.tenant, actor.tenantId);

      const pdf = new File(['%PDF-1.7\n%%EOF\n'], 'authority-probe.pdf', {
        type: 'application/pdf',
      });
      const assertUploader = async (fileId: string) => {
        assert.deepEqual(
          [
            ...(await admin`select uploaded_by, tenant_id, claim_id from claim_documents where id = ${fileId}`),
          ],
          [{ uploaded_by: actor.id, tenant_id: actor.tenantId, claim_id: evidenceClaimId }]
        );
      };
      const { confirmUpload } =
        await import('../../../apps/web/src/features/member/claims/actions');
      const { createClaimUploadIntentToken } =
        await import('../../../apps/web/src/features/claims/upload/server/claim-upload-intent');
      const { buildEvidenceStoragePath } =
        await import('../../../apps/web/src/features/claims/upload/server/storage-path');
      const { resolveEvidenceBucketName } =
        await import('../../../apps/web/src/lib/storage/evidence-bucket');
      const uploadScope = {
        bucket: resolveEvidenceBucketName(),
        claimId: evidenceClaimId,
        fileId: randomUUID(),
        tenantId: actor.tenantId,
      };
      const storagePath = buildEvidenceStoragePath({
        ...uploadScope,
        fileName: pdf.name,
        shape: 'assigned',
      });
      const upload = {
        claimId: evidenceClaimId,
        fileId: uploadScope.fileId,
        storagePath,
        originalName: pdf.name,
        mimeType: pdf.type,
        fileSize: pdf.size,
      };
      const uploadIntentToken = createClaimUploadIntentToken({
        ...uploadScope,
        storagePath,
        mimeType: pdf.type,
        fileSize: pdf.size,
        actorId: actor.id,
      });
      assert.deepEqual(await confirmUpload({ ...upload, uploadIntentToken, ...injection }), {
        success: true,
      });
      await assertUploader(upload.fileId);

      const { POST: uploadEvidence } =
        await import('../../../apps/web/src/app/api/claims/evidence-upload/route');
      const evidence = new FormData();
      for (const [name, value] of Object.entries({
        claimId: evidenceClaimId,
        category: 'evidence',
        locale: 'en',
        ...injection,
      }))
        evidence.set(name, value);
      evidence.set('file', pdf);
      const uploaded = await uploadEvidence(
        new Request(new URL('/api/claims/evidence-upload', origin), {
          method: 'POST',
          headers: fetchMetadata,
          body: evidence,
        })
      );
      const uploadedBody = await uploaded.json();
      assert.equal(uploaded.status, 200, JSON.stringify(uploadedBody));
      assert.ok(typeof uploadedBody.fileId === 'string');
      await assertUploader(uploadedBody.fileId);
      assert.deepEqual(
        [
          ...(await admin`select actor_id, actor_role, tenant_id
        from domain_events where entity_id = ${claim.id}`),
        ],
        [{ actor_id: actor.id, actor_role: 'member', tenant_id: actor.tenantId }]
      );
      assert.deepEqual(
        [
          ...(await admin`select actor_id, actor_role, tenant_id from audit_log
        where entity_id = ${endpoint} and action = 'push_subscription.upsert'`),
        ],
        [{ actor_id: actor.id, actor_role: 'member', tenant_id: actor.tenantId }]
      );
    });
  } finally {
    hooks.deregister();
    if (needsUploadSecret) delete process.env.CLAIM_UPLOAD_INTENT_SECRET;
  }
}
