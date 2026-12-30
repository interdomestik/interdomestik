import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import {
  importDomain,
  runtimePid,
  waitUntilBlocked,
  withDomainPools,
} from './claim-correspondence-domain.fixture';
import { withRuntime } from './claim-correspondence-runtime.fixture';
import { record, withCommand } from './privacy-request-challenge.proofs';
import { reviewDigestOf } from './privacy-request-digest.proofs';
import { openAndReview, withPrivacyBench, type Bench } from './privacy-request.fixture';
import { branch, staff, subject, tenant } from './privacy-rights-persons.fixture';

type Send = (typeof import('../../domain-claims/src/claims/send-message'))['sendMessageDbCore'];

async function clearWhilePublicReplyWaits(bench: Bench, send: Send, t: TestContext) {
  const { number, lines } = await openAndReview(bench, { cases: [subject.case] });
  const request = {
    number,
    reviewDigest: reviewDigestOf(lines),
    email: subject.email,
    user: subject.user,
    tenant,
  };
  const errors = t.mock.method(console, 'error', () => {});
  const principal = { userId: staff, role: 'staff', branchId: branch };
  await withCommand(bench, 'approve', request, async ({ pid, challenge, finished }) => {
    const nonce = await challenge;
    const reply = send({
      authority: mintTestTenantAuthority(tenant, principal),
      session: { user: { id: staff, role: 'staff', tenantId: tenant, branchId: branch } },
      claimId: subject.case,
      content: 'Synthetic public staff reply',
      requestHeaders: new Headers(),
    });
    try {
      await Promise.race([
        waitUntilBlocked(bench.admin, () => runtimePid(bench.admin, pid), pid),
        reply.then(result =>
          assert.fail(`Public reply did not wait on the account: ${JSON.stringify(result)}`)
        ),
      ]);
      assert.equal(await record(bench.approver, number, 'approve', nonce, 0), 'ROLE_CHECK_CLEAR');
      const [privacy, writer] = await Promise.all([finished, reply]);
      assert.ok(privacy.ok || privacy.code === 'P1318', JSON.stringify(privacy));
      assert.ok(
        writer.success,
        JSON.stringify(
          errors.mock.calls.flatMap(call =>
            call.arguments.flatMap(value => (value instanceof Error ? [value.cause] : []))
          )
        )
      );
    } finally {
      await bench.admin`select pg_cancel_backend(${pid})`;
      await reply;
    }
  });
}

export async function provesPublicReplyOrder(t: TestContext) {
  await withPrivacyBench(t, 'privacy_staff_reply', async bench => {
    await bench.admin`update claim set "staffId" = ${staff}, branch_id = ${branch} where id = ${subject.case}`;
    await withRuntime(
      bench.admin,
      ({ admin, runtime }) =>
        withDomainPools(admin, runtime, async () => {
          const { sendMessageDbCore } = await importDomain<{ sendMessageDbCore: Send }>(
            '/claims/send-message'
          );
          await clearWhilePublicReplyWaits(bench, sendMessageDbCore, t);
        }),
      1,
      true
    );
  });
}
