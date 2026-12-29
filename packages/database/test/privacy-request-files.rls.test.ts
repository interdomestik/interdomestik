// WP-13c slice 1 on a real database: files and the values read from them are listed with everybody
// who names them, and nothing is decided. The numbers are the cases of the design's tests.md.
import assert from 'node:assert/strict';
import test from 'node:test';

import { runSequentially } from './in-order';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import { finishClearedCommand } from './privacy-request-challenge.proofs';
import {
  addWithheldCopyRows,
  assertWithheldCopy,
  attachment,
  pack,
  run,
  withheldConfirmationCases,
} from './privacy-request-rows.fixture';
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
  type Line,
} from './privacy-request.fixture';
import { staff } from './privacy-rights-persons.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';

const files = `pii/tenants/${tenant}`;
const factsOf = (lines: readonly Line[], path: string) =>
  lines.find(({ item, name }) => item === 'file' && name === digest(path))?.facts;
const policy = (id: string, user: string, path: string, home = tenant) =>
  [
    'policies',
    {
      id,
      tenant_id: home,
      user_id: user,
      file_url: path,
      provider: 'Synthetic insurer',
      policy_number: `number-${id}`,
      analysis_json: { holder: 'Synthetic' },
    },
  ] as [string, Record<string, unknown>];

/** No line may repeat a path, a file name, a value read from a file, an address or a phone. */
function assertNoContent(lines: readonly Line[]) {
  const text = JSON.stringify(lines);
  for (const value of ['pii/', '.pdf', '.jpg', 'Synthetic', 'number-', '@example', '+389']) {
    assert.ok(!text.includes(value), `the review repeats ${value}`);
  }
}

async function filesOfOthersAreNamed(bench: Bench) {
  const upload = `${files}/policies/${neighbour.user}/upload.pdf`;
  await add(
    bench.admin,
    policy('policy-of-others-file', subject.user, upload),
    policy('policy-abroad', other.user, upload, other.tenant)
  );
  const { lines } = await openAndReview(bench);
  assert.deepEqual(holdersOf(lines, upload), [
    'policies policy-abroad other-tenant',
    'policies policy-of-others-file scope',
  ]);
  // Case 51: the folder of another account is said, not decided.
  assert.equal(factsOf(lines, upload)?.folderOf, 'other');
  assert.equal(factsOf(lines, `${files}/policies/${subject.user}/a.pdf`)?.folderOf, 'account');
  assertNoContent(lines);
}

async function oneUploadOfTwoCases(bench: Bench) {
  const shared = `${files}/claims/${subject.case}/070555001.pdf`;
  const evidence = (id: string, claim: string) =>
    [
      'claim_documents',
      {
        id,
        tenant_id: tenant,
        access_tenant_id: tenant,
        claim_id: claim,
        name: '070555001.pdf',
        file_path: shared,
        file_type: 'application/pdf',
        file_size: 10,
        // Case 55: staff uploaded it, so nothing but the case says whose it is.
        uploaded_by: staff,
      },
    ] as [string, Record<string, unknown>];
  await add(
    bench.admin,
    evidence('evidence-a', subject.case),
    evidence('evidence-b', neighbour.case)
  );
  const { lines } = await openAndReview(bench, { kind: 'erase', cases: [subject.case] });
  assert.deepEqual(holdersOf(lines, shared), [
    'claim_documents evidence-a scope',
    'claim_documents evidence-b',
  ]);
  assert.equal(factsOf(lines, shared)?.folderOf, 'case');
  assert.ok(!JSON.stringify(lines).includes('070555001'));
}

async function foldersWithTheSameId(bench: Bench) {
  const abroad = `pii/tenants/${other.tenant}/claims/${subject.case}/x.pdf`;
  const first = `${files}/claims/${subject.user}/unassigned/first.pdf`;
  const bare = `${files}/claims/${subject.user}/second.pdf`;
  await add(
    bench.admin,
    attachment('folder-abroad', 'member', subject.user, abroad),
    attachment('folder-first', 'member', subject.user, first),
    attachment('folder-bare', 'member', subject.user, bare)
  );
  const { lines } = await openAndReview(bench);
  assert.equal(factsOf(lines, abroad)?.folderOf, 'other');
  assert.equal(factsOf(lines, first)?.folderOf, 'account');
  assert.equal(factsOf(lines, bare)?.folderOf, 'other');
}

async function runsThatReadAnotherFile(bench: Bench) {
  const own = `${files}/policies/${subject.user}/own.pdf`;
  const foreign = `${files}/policies/${neighbour.user}/foreign.pdf`;
  await add(
    bench.admin,
    policy('policy-read', subject.user, own),
    attachment('policy-read-file', 'policy', 'policy-read', own),
    run('run-foreign', {
      entity_type: 'policy',
      entity_id: 'policy-read',
      document_id: 'policy-read-file',
      request_json: { fileUrl: foreign },
    }),
    run('run-own', {
      entity_type: 'policy',
      entity_id: 'policy-read',
      document_id: 'policy-read-file',
      request_json: { fileUrl: '' },
    })
  );
  const { lines } = await openAndReview(bench);
  const values = lines.find(({ item, facts }) => item === 'values' && facts?.key === 'policy-read');
  assert.deepEqual(values?.facts?.runs, [
    { key: 'run-foreign', readsPolicyFile: false },
    { key: 'run-own', readsPolicyFile: true },
  ]);
  assert.deepEqual(holdersOf(lines, foreign), ['ai_runs run-foreign scope']);

  // Case 64 (c): a run of B names a file under the folder of A by its request path only.
  const lent = `${files}/policies/${subject.user}/lent.pdf`;
  await add(
    bench.admin,
    run('run-of-neighbour', {
      entity_type: 'policy',
      entity_id: `${neighbour.user}-policy`,
      request_json: { fileUrl: lent },
    })
  );
  const after = await openAndReview(bench);
  assert.deepEqual(holdersOf(after.lines, lent), ['ai_runs run-of-neighbour']);
  assert.equal(factsOf(after.lines, lent)?.folderOf, 'account');
  assertNoContent(after.lines);
  await withoutText(
    bench.admin,
    'public.privacy_file_holders(text)',
    "(a.request_json ->> 'fileUrl')",
    '(NULL)',
    async () => {
      assert.deepEqual(holdersOf(await review(bench.operator, after.number), lent), []);
    }
  );
}

async function analysisPathDoesNotNameTheFamily(bench: Bench) {
  const path = `${files}/synthetic-private-filename.pdf`;
  await add(
    bench.admin,
    run('run-with-unclassified-path', {
      requested_by: subject.user,
      request_json: { fileUrl: path },
    })
  );
  const { lines } = await openAndReview(bench);
  assert.deepEqual(holdersOf(lines, path), ['ai_runs run-with-unclassified-path scope']);
  assert.equal(factsOf(lines, path)?.family, 'other');
  assertNoContent(lines);
}

async function packDocumentsAreKept(bench: Bench) {
  const { admin, operator } = bench;
  const user = 'member-without-a-case';
  const email = 'member-without-a-case@example.invalid';
  const now = new Date().toISOString();
  const folder = `${files}/share-packs`;
  const path = `${folder}/pack-own/a.pdf`;
  await add(
    admin,
    [
      'user',
      {
        id: user,
        email,
        tenant_id: tenant,
        name: 'Synthetic',
        role: 'member',
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    pack('pack-own', user),
    pack('pack-neighbour', neighbour.user),
    attachment('pack-own-file', 'share_pack', 'pack-own', path),
    attachment(
      'pack-neighbour-file',
      'share_pack',
      'pack-neighbour',
      `${folder}/pack-neighbour/a.pdf`
    )
  );
  const { number, lines } = await openAndReview(bench, { user, email, kind: 'erase' });
  assert.deepEqual(await scopeRows(admin, number, 'claim'), []);
  assert.deepEqual(await scopeRows(admin, number, 'share_packs'), ['pack-own keep']);
  assert.deepEqual(await scopeRows(admin, number, 'documents'), ['pack-own-file keep']);
  assert.equal(countOf(lines, 'keep', 'share_packs'), 1);
  assert.equal(countOf(lines, 'keep', 'documents'), 1);
  assert.deepEqual(holdersOf(lines, path), ['documents pack-own-file scope']);
  const setPackEntityNames = (names: string) =>
    `update privacy_map set entity_names = '{${names}}' where table_name = 'share_packs'`;
  await changed(admin, setPackEntityNames(''), setPackEntityNames('share_pack'), async () => {
    const without = await review(operator, number);
    assert.equal(countOf(without, 'keep', 'share_packs'), 1);
    assert.equal(countOf(without, 'keep', 'documents'), 0);
    assert.deepEqual(await scopeRows(admin, number, 'documents'), []);
  });
  assert.equal(countOf(await review(operator, number), 'keep', 'documents'), 1);
}

test('a review lists files and their holders and decides nothing', async t => {
  await withPrivacyBench(t, 'privacy_files', async bench => {
    const steps: [string, (bench: Bench) => Promise<void>][] = [
      ['48, 51: an upload of somebody else shows all its holders', filesOfOthersAreNamed],
      ['52, 55: one upload in two cases', oneUploadOfTwoCases],
      ['9: a folder with the same id is not the same folder', foldersWithTheSameId],
      ['64: the run says which file the values came from', runsThatReadAnotherFile],
      ['A: an analysis path cannot supply the family label', analysisPathDoesNotNameTheFamily],
      ['69: a creator without a case keeps a document uploaded by staff', packDocumentsAreKept],
    ];
    await runSequentially(steps, async ([name, step]) => {
      await t.test(name, () => step(bench));
    });
  });
});

test('approval refuses unavailable file and policy value confirmations', async t => {
  await withPrivacyBench(t, 'privacy_withheld_confirmations', async bench => {
    await addWithheldCopyRows(bench);
    await runSequentially(withheldConfirmationCases, ([name, confirmations]) =>
      t.test(name, async () => {
        const { number } = await openAndReview(bench, { cases: [subject.case] });
        const request = { number, email: subject.email, user: subject.user, tenant, confirmations };
        assert.deepEqual(await finishClearedCommand(bench, 'approve', request), {
          ok: false,
          code: 'P1314',
          message: 'MAP_INCOMPLETE',
        });
        await assertNoReceipt(bench.admin, number);
      })
    );
  });
});

test('the copy withholds files and policy values and counts them separately', async t => {
  await withPrivacyBench(t, 'privacy_withheld_copy', async bench => {
    await addWithheldCopyRows(bench);
    const { number, lines } = await openAndReview(bench, { cases: [subject.case] });
    const reviewDigest = lines.find(line => line.facts?.reviewDigest !== undefined)?.facts
      ?.reviewDigest;
    assert.ok(
      typeof reviewDigest === 'string',
      'Successful export requires the owner decision on the review digest'
    );
    assert.match(reviewDigest, /^[0-9a-f]{64}$/u);
    const request = { number, email: subject.email, user: subject.user, tenant, reviewDigest };
    const approval = await finishClearedCommand(bench, 'approve', request);
    assert.ok(approval.ok, approval.ok ? undefined : approval.message);
    const exported = await finishClearedCommand(bench, 'export', request);
    assert.ok(exported.ok, exported.ok ? undefined : exported.message);
    assertWithheldCopy(exported.rows, lines);
  });
});
