import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { waitForLockWaiters } from './exchange-rates-lock.fixture';
import { runSequentially } from './in-order';
import { reviewDigestOf } from './privacy-request-digest.proofs';
import {
  candidateDocument,
  competingAttempt,
  eligibleAttempt,
  pendingLead,
  seedLeadPayments,
} from './privacy-request-payment.fixture';
import { reviewAcrossChanges } from './privacy-request-review-pause.fixture';
import { attachment } from './privacy-request-rows.fixture';
import {
  add,
  countOf,
  openAndReview,
  openText,
  requestOf,
  review,
  scopeRows,
  withPrivacyBench,
  type Bench,
  type Line,
} from './privacy-request.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';
import { sharedPrefix } from './privacy-rights-shared.fixture';

const refusal = { code: 'P1318', message: 'RESULT_CHANGED' };
const attempts = 'lead_payment_attempts';
const ownedLead = subject.user + '-lead';
const ownedAttempt = subject.user + '-cash';
const omitOpen = (lines: Line[]) => lines.filter(({ item }) => item !== 'open_point');

export function convertContact(sql: postgres.Sql, lead: string, member: string | null) {
  return sql`update member_leads set converted_user_id = ${member} where id = ${lead}`;
}

const onCandidateDocument = (change: (sql: postgres.Sql) => Promise<unknown>) => ({
  table: 'documents',
  key: candidateDocument,
  change,
});

export async function provesConvertedContact(
  bench: Bench,
  lead: string,
  table: string,
  key?: string
) {
  const { number, lines: baseline } = await openAndReview(bench);
  const change = (sql: postgres.Sql) => convertContact(sql, lead, neighbour.user);
  try {
    const outcome = await reviewAcrossChanges(bench, number, { table, key, change }).catch(
      (error: unknown) => {
        assert.match(String(error), /RESULT_CHANGED/u);
        assert.equal((error as { code?: string }).code, refusal.code);
        return null;
      }
    );
    if (outcome) {
      const fresh = await review(bench.operator, number);
      assert.deepEqual(omitOpen(outcome), omitOpen(fresh));
      assert.ok(
        !outcome.some(line => line.item === 'confirm' && line.facts?.key?.toString() === lead)
      );
      assert.equal(
        countOf(outcome, 'other_account', 'member_leads'),
        countOf(baseline, 'other_account', 'member_leads') + 1
      );
    }
  } finally {
    await convertContact(bench.admin, lead, null);
  }
}

function addAttempt(sql: postgres.Sql, id: string, lead: string, verifiedBy: string | null = null) {
  return sql`insert into lead_payment_attempts
    (id, tenant_id, lead_id, method, status, amount, verified_by, updated_at)
    values (${id}, ${tenant}, ${lead}, 'cash', 'succeeded', 102, ${verifiedBy}, now())`;
}

function moveAttempt(sql: postgres.Sql, id: string, lead: string) {
  return sql`update lead_payment_attempts set lead_id = ${lead} where id = ${id}`;
}

async function liveInsertions(bench: Bench) {
  const extra = 'review-late-attempt';
  const doc = 'review-late-attempt-document';
  const { number, lines: baseline } = await openAndReview(bench);
  try {
    const lines = await reviewAcrossChanges(
      bench,
      number,
      onCandidateDocument(async sql => {
        await addAttempt(sql, extra, pendingLead);
        await add(
          sql,
          attachment(doc, 'payment_attempt', eligibleAttempt, 'pii/synthetic/late.pdf')
        );
      }),
      async sql => {
        await moveAttempt(sql, extra, sharedPrefix + 'lead');
        await sql`update documents set deleted_at = now() where id = ${doc}`;
      }
    );
    assert.equal(countOf(lines, 'confirm', attempts), 2);
    assert.equal(countOf(lines, 'no_key', attempts), countOf(baseline, 'no_key', attempts) + 1);
    assert.equal(
      countOf(lines, 'no_key', 'documents'),
      countOf(baseline, 'no_key', 'documents') + 1
    );
  } finally {
    await bench.admin`delete from documents where id = ${doc}`;
    await bench.admin`delete from lead_payment_attempts where id = ${extra}`;
  }
}

async function ownedAttemptOverlap(bench: Bench) {
  const { number } = await openAndReview(bench);
  try {
    await assert.rejects(
      reviewAcrossChanges(
        bench,
        number,
        onCandidateDocument(sql => moveAttempt(sql, ownedAttempt, pendingLead))
      ),
      refusal
    );
    assert.ok((await scopeRows(bench.admin, number, attempts)).includes(`${ownedAttempt} erase`));
  } finally {
    await moveAttempt(bench.admin, ownedAttempt, ownedLead);
  }
}

async function namedAttemptStays(bench: Bench) {
  const named = 'review-named-attempt';
  const { lines: baseline } = await openAndReview(bench);
  await addAttempt(bench.admin, named, neighbour.user + '-lead', subject.user);
  try {
    const { number, lines } = await openAndReview(bench);
    assert.ok((await scopeRows(bench.admin, number, attempts)).includes(`${named} keep named`));
    assert.equal(countOf(lines, 'confirm', attempts), 1);
    assert.equal(countOf(lines, 'no_key', attempts), countOf(baseline, 'no_key', attempts) + 1);
  } finally {
    await bench.admin`delete from lead_payment_attempts where id = ${named}`;
  }
}

async function movedDocumentAndProvenLead(bench: Bench) {
  const { admin } = bench;
  const { number } = await openAndReview(bench);
  const changes = [
    () =>
      onCandidateDocument(
        sql =>
          sql`update documents set entity_id = ${competingAttempt} where id = ${candidateDocument}`
      ),
    () => onCandidateDocument(sql => convertContact(sql, ownedLead, neighbour.user)),
  ];
  await runSequentially(changes, async change => {
    try {
      await assert.rejects(reviewAcrossChanges(bench, number, change()), refusal);
    } finally {
      await admin`update documents set entity_id = ${eligibleAttempt} where id = ${candidateDocument}`;
      await convertContact(admin, ownedLead, subject.user);
    }
  });
}

async function eligibleReparenting(bench: Bench) {
  const secondLead = 'review-second-eligible';
  await bench.admin`insert into member_leads
    (id, tenant_id, branch_id, agent_id, first_name, last_name, email, phone, status,
     consent_notice_version, consent_captured_at, capture_channel, updated_at)
    select ${secondLead}, tenant_id, branch_id, agent_id, first_name, last_name,
      'Subject.person@example.invalid', phone, status, consent_notice_version, consent_captured_at,
      capture_channel, updated_at from member_leads where id = ${pendingLead}`;
  const move = (sql: postgres.Sql) => moveAttempt(sql, eligibleAttempt, secondLead);
  try {
    const { number } = await openAndReview(bench);
    const lines = await reviewAcrossChanges(bench, number, onCandidateDocument(move));
    assert.deepEqual(
      lines.filter(line => line.item === 'confirm' && line.name === attempts),
      [{ item: 'confirm', name: attempts, n: 1, facts: { key: [secondLead] } }]
    );
  } finally {
    await moveAttempt(bench.admin, eligibleAttempt, pendingLead);
    await bench.admin`delete from member_leads where id = ${secondLead}`;
  }
}

async function conversionReversed(bench: Bench) {
  const { number, lines: baseline } = await openAndReview(bench);
  const restore = (sql: postgres.Sql) => convertContact(sql, pendingLead, null);
  try {
    const lines = await reviewAcrossChanges(
      bench,
      number,
      onCandidateDocument(sql => convertContact(sql, pendingLead, neighbour.user)),
      restore
    );
    assert.equal(countOf(lines, 'confirm', attempts), 0);
    assert.equal(
      countOf(lines, 'other_account', 'member_leads'),
      countOf(baseline, 'other_account', 'member_leads') + 1
    );
    assert.equal(countOf(lines, 'no_key', attempts), countOf(baseline, 'no_key', attempts) - 1);
    assert.equal(
      countOf(lines, 'no_key', 'documents'),
      countOf(baseline, 'no_key', 'documents') - 1
    );
  } finally {
    await restore(bench.admin);
  }
}

async function oneGenerationPerReview(bench: Bench) {
  const { admin, operator } = bench;
  const request = requestOf();
  const { number } = request;
  await operator.unsafe(openText(request));
  let second: Promise<Line[]> | undefined;
  const generation = (lines: Line[]) =>
    lines.find(({ item }) => item === 'open_point')?.facts?.scopeRun;
  try {
    const first = await reviewAcrossChanges(bench, number, {
      table: 'user',
      change: async (_writer, reviewPid) => {
        const pending = review(operator, number);
        second = pending;
        await Promise.race([
          waitForLockWaiters(admin, reviewPid, 1),
          pending.then(() => assert.fail('The second review did not wait for the first')),
        ]);
      },
    });
    assert.ok(second);
    const next = await second;
    assert.deepEqual([generation(first), generation(next)], [1, 2]);
    assert.notEqual(reviewDigestOf(first), reviewDigestOf(next));
    assert.ok(omitOpen(first).length > 0);
    assert.deepEqual(omitOpen(first), omitOpen(next));
    const [row] = await admin`select scope_run from privacy_requests where id = ${number}`;
    assert.equal(row.scope_run, 2);

    // Replay the same generations without contention to compare every line, including each digest.
    await admin`update privacy_requests set scope_run = 0 where id = ${number}`;
    assert.deepEqual(await review(operator, number), first);
    assert.deepEqual(await review(operator, number), next);
  } finally {
    await Promise.allSettled([second]);
  }
}

export async function provesReviewRaces(t: TestContext) {
  await withPrivacyBench(t, 'privacy_live_candidates', async bench => {
    await seedLeadPayments(bench);
    await t.test('new attempt X makes two and a new document counts before deletion', () =>
      liveInsertions(bench)
    );
    await t.test('a live candidate overlapping a stored own attempt refuses', () =>
      ownedAttemptOverlap(bench)
    );
    await t.test('a named attempt on an unrelated lead still counts', () =>
      namedAttemptStays(bench)
    );
    await t.test('reassigned candidate document and moved proven lead refuse', () =>
      movedDocumentAndProvenLead(bench)
    );
    await t.test('reparenting to an eligible lead counts under that lead', () =>
      eligibleReparenting(bench)
    );
    await t.test(
      'a conversion reversed after publication never exposes its candidate children',
      () => conversionReversed(bench)
    );
    await t.test(
      'concurrent reviews return consecutive generations and the same lines as serial reviews',
      () => oneGenerationPerReview(bench)
    );
  });
}
