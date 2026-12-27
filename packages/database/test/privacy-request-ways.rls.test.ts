// WP-13c slice 1 on a real database: the three gaps of the sixth review of the design. Each case
// also takes its line out of the command and shows that the answer is then wrong.
import assert from 'node:assert/strict';
import test from 'node:test';

import { runSequentially } from './in-order';
import {
  add,
  changed,
  countOf,
  digest,
  holdersOf,
  openAndReview,
  other,
  review,
  scopeRows,
  withoutText,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
import { attachment, pack, run } from './privacy-request-rows.fixture';
import { staff } from './privacy-rights-persons.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';

async function analysisRunsHoldFiles(bench: Bench) {
  const lost = `pii/tenants/${tenant}/claims/${subject.user}/unassigned/lost.pdf`;
  const read = `pii/tenants/${tenant}/policies/${subject.user}/read.pdf`;
  await add(
    bench.admin,
    attachment('six-one-read', 'member', subject.user, read),
    run('run-storage-path', {
      entity_type: 'claim',
      entity_id: neighbour.case,
      request_json: { storagePath: lost },
    }),
    run('run-document', {
      entity_type: 'policy',
      entity_id: `${neighbour.user}-policy`,
      document_id: 'six-one-read',
      request_json: {},
    })
  );
  const { number, lines } = await openAndReview(bench);
  assert.deepEqual(holdersOf(lines, lost), ['ai_runs run-storage-path']);
  assert.equal(lines.find(line => line.name === digest(lost))?.facts?.folderOf, 'account');
  assert.deepEqual(holdersOf(lines, read), [
    // The run hangs on a document of the scope, so it is one of the rows that name the person.
    'ai_runs run-document scope',
    'documents six-one-read scope',
  ]);
  const holders = 'public.privacy_file_holders(text)';
  await withoutText(
    bench.admin,
    holders,
    "(a.request_json ->> 'storagePath')",
    '(NULL)',
    async () => {
      const found = holdersOf(await review(bench.operator, number), lost);
      assert.deepEqual(found, []);
    }
  );
  await withoutText(
    bench.admin,
    holders,
    '(d.storage_path)) AS way',
    '(NULL)) AS way',
    async () => {
      const found = holdersOf(await review(bench.operator, number), read);
      assert.deepEqual(found, ['documents six-one-read scope']);
    }
  );
}

async function packDocumentsAreKept(bench: Bench) {
  const folder = `pii/tenants/${tenant}/share-packs`;
  await add(
    bench.admin,
    pack('pack-own', subject.user),
    pack('pack-neighbour', neighbour.user),
    attachment('pack-own-file', 'share_pack', 'pack-own', `${folder}/pack-own/a.pdf`),
    attachment(
      'pack-neighbour-file',
      'share_pack',
      'pack-neighbour',
      `${folder}/pack-neighbour/a.pdf`
    )
  );
  const { number, lines } = await openAndReview(bench);
  const documents = await scopeRows(bench.admin, number, 'documents');
  assert.ok(documents.includes('pack-own-file keep'), String(documents));
  assert.ok(!documents.some(row => row.includes('pack-neighbour')));
  // The case fixture's pack also stays because this request approves no case.
  assert.equal(countOf(lines, 'keep', 'share_packs'), 2);
  const name = (names: string) =>
    `update privacy_map set entity_names = '{${names}}' where table_name = 'share_packs'`;
  await changed(bench.admin, name(''), name('share_pack'), async () => {
    await review(bench.operator, number);
    const without = await scopeRows(bench.admin, number, 'documents');
    assert.ok(!without.includes('pack-own-file keep'), String(without));
  });
}

async function packsFollowProvenDocuments(bench: Bench) {
  const folder = `pii/tenants/${tenant}/share-packs`;
  await add(
    bench.admin,
    attachment('proven-member-file', 'member', subject.user, `${folder}/member.pdf`),
    pack('staff-pack-of-document', staff, {
      entity_type: 'document',
      entity_id: 'proven-member-file',
    }),
    attachment('by-pack-file', 'share_pack', 'staff-pack-of-document', `${folder}/by-pack.pdf`),
    pack('staff-pack-of-pack-file', staff, { entity_type: 'document', entity_id: 'by-pack-file' })
  );
  const { number } = await openAndReview(bench);
  assert.deepEqual(
    (await scopeRows(bench.admin, number, 'share_packs')).filter(row =>
      row.startsWith('staff-pack-of-')
    ),
    ['staff-pack-of-document keep', 'staff-pack-of-pack-file keep']
  );
}

async function scopeLimitRollsBack(bench: Bench) {
  const { number } = await openAndReview(bench);
  const before = await scopeRows(bench.admin, number, 'share_packs');
  const folder = `pii/tenants/${tenant}/share-packs`;
  await add(
    bench.admin,
    attachment('deep-document-0', 'member', subject.user, `${folder}/deep-0.pdf`),
    ...Array.from({ length: 64 }, (_, index) => [
      pack(`deep-pack-${index}`, staff, {
        entity_type: 'document',
        entity_id: `deep-document-${index}`,
      }),
      attachment(
        `deep-document-${index + 1}`,
        'share_pack',
        `deep-pack-${index}`,
        `${folder}/deep-${index + 1}.pdf`
      ),
    ]).flat()
  );
  await assert.rejects(review(bench.operator, number), { code: 'P1316', message: 'SCOPE_LIMIT' });
  assert.deepEqual(await scopeRows(bench.admin, number, 'share_packs'), before);
  const [request] = await bench.admin`select scope_run from privacy_requests where id = ${number}`;
  assert.equal(request.scope_run, 1);
}

async function rowsWithoutTenantAreKept(bench: Bench) {
  const action = (id: string, actor: string, home: string | null) =>
    [
      'commercial_action_idempotency',
      {
        id,
        tenant_id: home,
        actor_user_id: actor,
        action: 'synthetic',
        idempotency_key: id,
        request_fingerprint_hash: id,
      },
    ] as [string, Record<string, unknown>];
  await add(
    bench.admin,
    action('ci-731', subject.user, null),
    action('ci-732', neighbour.user, null),
    action('ci-733', subject.user, other.tenant)
  );
  const { number, lines } = await openAndReview(bench);
  assert.deepEqual(await scopeRows(bench.admin, number, 'commercial_action_idempotency'), [
    'ci-731 keep',
  ]);
  assert.equal(countOf(lines, 'keep', 'commercial_action_idempotency'), 1);
  const unassigned = 'public.privacy_unassigned(text)';
  await withoutText(bench.admin, unassigned, 'i.actor_user_id = p_user', 'false', async () => {
    const without = await review(bench.operator, number);
    assert.equal(countOf(without, 'keep', 'commercial_action_idempotency'), 0);
  });
}

test('the review names each way to a file or a row of the person', async t => {
  await withPrivacyBench(t, 'privacy_ways', async bench => {
    const steps: [string, (bench: Bench) => Promise<void>][] = [
      ['68: a run holds a file by its storage path and by its document', analysisRunsHoldFiles],
      ['69: documents of a pack the member made are kept', packDocumentsAreKept],
      ['70: a row without a tenant that names the account is kept', rowsWithoutTenantAreKept],
    ];
    await runSequentially(steps, async ([name, step]) => {
      await t.test(name, () => step(bench));
    });
    await t.test('a staff pack and its descendants follow a proven member document', () =>
      packsFollowProvenDocuments(bench)
    );
    await t.test('a scope still changing at the limit raises and keeps the previous scope', () =>
      scopeLimitRollsBack(bench)
    );
  });
});
