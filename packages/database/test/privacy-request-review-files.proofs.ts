import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { checkChangedCandidateHolder } from './privacy-request-copy.proofs';
import {
  candidateDocument,
  candidatePath,
  seedLeadPayments,
} from './privacy-request-payment.fixture';
import { reviewAcrossChanges } from './privacy-request-review-pause.fixture';
import { attachment, pack, run } from './privacy-request-rows.fixture';
import {
  add,
  digest,
  holdersOf,
  openAndReview,
  withoutText,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';

const refusal = { code: 'P1318', message: 'RESULT_CHANGED' };
const reviewPause = { table: 'documents', key: candidateDocument };

async function requestIsolationAndSharedPath(bench: Bench) {
  const first = await openAndReview(bench);
  const second = await openAndReview(bench, { user: neighbour.user, email: neighbour.email });
  await bench.admin.begin(async tx => {
    await tx`select set_config('privacy.tenant', ${tenant}, true)`;
    async function holders(request: string) {
      await tx`select set_config('privacy.request', ${request}, true)`;
      return tx`select table_name, row_key, in_scope
        from public.privacy_file_holders(${request}) where digest = ${digest(candidatePath)}`;
    }
    assert.deepEqual(
      [...(await holders(first.number))],
      [{ table_name: 'documents', row_key: [candidateDocument], in_scope: false }]
    );
    assert.deepEqual([...(await holders(second.number))], []);
  });
  const shared = 'review-candidate-shared-file';
  await add(bench.admin, [
    'policies',
    {
      id: shared,
      tenant_id: tenant,
      user_id: subject.user,
      file_url: candidatePath,
      provider: 'Synthetic insurer',
      policy_number: shared,
      analysis_json: {},
    },
  ]);
  try {
    const { lines } = await openAndReview(bench);
    assert.deepEqual(holdersOf(lines, candidatePath), [
      `documents ${candidateDocument}`,
      `policies ${shared} scope`,
    ]);
  } finally {
    await bench.admin`delete from policies where id = ${shared}`;
  }
}

async function pathAndOwnershipChanges(bench: Bench, t: TestContext) {
  const path = 'pii/synthetic/review-pack.pdf';
  const newPath = 'pii/synthetic/review-pack-moved.pdf';
  const packId = 'review-race-pack';
  const doc = 'review-race-pack-file';
  const runId = 'review-race-owned-run';
  const packRun = 'review-race-pack-run';
  const policy = `${subject.user}-policy`;
  await add(
    bench.admin,
    pack(packId, subject.user),
    attachment(doc, 'share_pack', packId, path),
    run(runId, {
      requested_by: subject.user,
      request_json: { fileUrl: 'pii/synthetic/owned-run.pdf' },
    }),
    run(packRun, { document_id: doc }),
    run('review-race-policy-run', { entity_type: 'policy', entity_id: policy })
  );
  const { number, lines } = await openAndReview(bench);
  assert.deepEqual(holdersOf(lines, path), [`ai_runs ${packRun} scope`, `documents ${doc} scope`]);
  await t.test('a reassigned policy never publishes its previous run keys', async () => {
    assert.ok(lines.some(line => line.item === 'values' && line.facts?.key === policy));
    const restore = (sql: postgres.Sql) =>
      sql`update policies set user_id = ${subject.user} where id = ${policy}`;
    try {
      const updated = await reviewAcrossChanges(
        bench,
        number,
        {
          ...reviewPause,
          change: sql => sql`update policies set user_id = ${neighbour.user} where id = ${policy}`,
        },
        restore
      );
      assert.ok(!updated.some(line => line.item === 'values' && line.facts?.key === policy));
    } finally {
      await restore(bench.admin);
    }
  });
  await t.test('lost run ownership refuses a buffered review', async () => {
    try {
      await assert.rejects(
        reviewAcrossChanges(bench, number, {
          ...reviewPause,
          change: sql =>
            sql`update ai_runs set requested_by = ${neighbour.user} where id = ${runId}`,
        }),
        refusal
      );
    } finally {
      await bench.admin`update ai_runs set requested_by = ${subject.user} where id = ${runId}`;
    }
  });
  await t.test('a moved path is read live, including its run', async () => {
    try {
      const moved = await reviewAcrossChanges(bench, number, {
        ...reviewPause,
        change: sql => sql`update documents set storage_path = ${newPath} where id = ${doc}`,
      });
      assert.deepEqual(holdersOf(moved, path), []);
      assert.deepEqual(holdersOf(moved, newPath), [
        `ai_runs ${packRun} scope`,
        `documents ${doc} scope`,
      ]);
    } finally {
      await bench.admin`update documents set storage_path = ${path} where id = ${doc}`;
    }
  });
  await t.test(
    'losing the share-pack ancestor invalidates document and run ownership',
    async () => {
      try {
        await assert.rejects(
          reviewAcrossChanges(bench, number, {
            ...reviewPause,
            change: sql => sql`update share_packs set created_by_user_id = ${neighbour.user}
          where id = ${packId}`,
          }),
          refusal
        );
      } finally {
        await bench.admin`update share_packs set created_by_user_id = ${subject.user} where id = ${packId}`;
      }
    }
  );
}

export async function provesReviewFiles(t: TestContext) {
  await withPrivacyBench(t, 'privacy_candidate_holders', async bench => {
    await seedLeadPayments(bench);
    await t.test('removing the candidate clause permits a changed holder again', () => {
      const clause = `
       OR (c.source = 'documents' AND c.tenant_id = c.home
           AND EXISTS (
             SELECT FROM public.privacy_scope_rows w
             WHERE (w.tenant_id,w.request_id,w.table_name,w.row_key)
                 = (c.home,c.request_id,'documents',c.key)
               AND NOT w.own AND w.action = 'confirm'
               AND w.parent_table = 'lead_payment_attempts'))`;
      return withoutText(bench.admin, 'public.privacy_file_holders(text)', clause, '', () =>
        checkChangedCandidateHolder(bench, 'approve', false)
      );
    });
    await t.test(
      'withheld paths bind only the same request and a public path shows all holders',
      () => requestIsolationAndSharedPath(bench)
    );
    await t.test('file and policy races', child => pathAndOwnershipChanges(bench, child));
  });
}
