import assert from 'node:assert/strict';
import test from 'node:test';

import { eq, inArray } from 'drizzle-orm';

import { memberNotes } from '../src/schema';
import { withNotesProof } from './member-notes-restricted-rls.harness';

// R-06 proof for the member-notes commands of @interdomestik/domain-activities: the real commands
// run under the restricted role (no BYPASSRLS) with session authorities, on a disposable
// database. The office-only rule is authorized by #146.3 (R-37).
// This file: update, delete and pin by role and target, the public answer and the stored state.

const NOT_FOUND = { ok: false, code: 'NOT_FOUND' };
const FORBIDDEN = { ok: false, code: 'FORBIDDEN' };

test('member notes: update, delete and pin under the restricted role', async t => {
  await withNotesProof(t, async proof => {
    const { adminDb, commands, n, setAssignment, snapshot, u } = proof;
    const { A, D, S } = proof;
    type Who = ReturnType<typeof A>;
    const changeAll = async (who: Who, id: string) => [
      await commands.updateMemberNote({ ...who, input: { id, content: 'x' } }),
      await commands.deleteMemberNote({ ...who, input: { noteId: id } }),
      await commands.toggleMemberNotePin({ ...who, input: { noteId: id } }),
    ];
    const rowsOf = (ids: string[]) =>
      adminDb
        .select({
          id: memberNotes.id,
          content: memberNotes.content,
          isPinned: memberNotes.isPinned,
          type: memberNotes.type,
        })
        .from(memberNotes)
        .where(inArray(memberNotes.id, ids))
        .then(rows => ids.map(id => rows.find(row => row.id === id)));

    await t.test('conceals every note the actor may not reach, and changes nothing', async () => {
      const before = await snapshot();
      // Include office-authored and agent-authored history on an actively assigned member.
      for (const id of [n.n1, n.n2, n.n3, n.n6, n.n7, n.n8, n.n9, n.nt, n.nm]) {
        assert.deepEqual(await changeAll(A(), id), [FORBIDDEN, FORBIDDEN, FORBIDDEN], id);
      }
      // Staff and admin: the non-member account, the malformed note and the other tenant's note.
      for (const who of [S, D]) {
        for (const id of [n.nt, n.n7, n.nm]) {
          assert.deepEqual(await changeAll(who(), id), [NOT_FOUND, NOT_FOUND, NOT_FOUND], id);
        }
      }
      assert.deepEqual(await snapshot(), before);
    });

    await t.test(
      'denies a formerly office-authored historical note with its flag cleared',
      async () => {
        // The author now has an agent session and an active assignment to the member.
        await adminDb
          .update(memberNotes)
          .set({ authorId: u.agentA, isInternal: false })
          .where(eq(memberNotes.id, n.n2));
        try {
          const before = await snapshot();
          for (const who of [A(), proof.actor(u.m1, 'member')]) {
            assert.deepEqual(
              await commands.listMemberNotes({ ...who, input: { memberId: u.m1 } }),
              FORBIDDEN
            );
            assert.deepEqual(await changeAll(who, n.n2), [FORBIDDEN, FORBIDDEN, FORBIDDEN]);
          }
          const office = await commands.listMemberNotes({ ...D(), input: { memberId: u.m1 } });
          assert.ok(office.ok);
          assert.ok(office.data.some(note => note.id === n.n2));
          assert.deepEqual(await snapshot(), before);
        } finally {
          await adminDb
            .update(memberNotes)
            .set({ authorId: u.staffS, isInternal: true })
            .where(eq(memberNotes.id, n.n2));
        }
      }
    );

    await t.test('lets only the author or an admin edit or delete', async () => {
      const before = await snapshot();
      const notAuthor = { ok: false, code: 'NOT_AUTHOR' };
      assert.deepEqual(
        await commands.updateMemberNote({ ...S(), input: { id: n.n1, content: 'x' } }),
        notAuthor
      );
      assert.deepEqual(
        await commands.deleteMemberNote({ ...S(), input: { noteId: n.n1 } }),
        notAuthor
      );
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('edits and pins within scope, writing only the named fields', async () => {
      const updated = await commands.updateMemberNote({
        ...D(),
        input: { id: n.n1, content: 'Updated', isPinned: true, isInternal: false },
      });
      assert.ok(updated.ok);
      assert.equal(updated.data.isInternal, true);
      assert.deepEqual(updated.audit, { memberId: u.m1, updatedFields: ['content', 'isPinned'] });
      assert.deepEqual(await commands.toggleMemberNotePin({ ...S(), input: { noteId: n.n2 } }), {
        ok: true,
        data: { isPinned: true },
        audit: { memberId: u.m1, isPinned: true },
      });
      assert.ok(
        (await commands.updateMemberNote({ ...D(), input: { id: n.n3, type: 'call' } })).ok
      );
      assert.ok(
        (await commands.updateMemberNote({ ...S(), input: { id: n.n2, content: 'Staff edit' } })).ok
      );
      // Staff can pin historical notes by either agent.
      for (const noteId of [n.n6, n.n8]) {
        assert.deepEqual(await commands.toggleMemberNotePin({ ...S(), input: { noteId } }), {
          ok: true,
          data: { isPinned: true },
          audit: { memberId: u.m6, isPinned: true },
        });
      }
      assert.deepEqual(await rowsOf([n.n1, n.n2, n.n3, n.n6, n.n8]), [
        { id: n.n1, content: 'Updated', isPinned: true, type: 'general' },
        { id: n.n2, content: 'Staff edit', isPinned: true, type: 'general' },
        { id: n.n3, content: `content ${n.n3}`, isPinned: false, type: 'call' },
        { id: n.n6, content: `content ${n.n6}`, isPinned: true, type: 'general' },
        { id: n.n8, content: `content ${n.n8}`, isPinned: true, type: 'general' },
      ]);
    });

    await t.test(
      'refuses content that is empty once sanitized and keeps the stored note',
      async () => {
        const before = await snapshot();
        assert.deepEqual(
          await commands.updateMemberNote({ ...D(), input: { id: n.n1, content: '<p> </p>' } }),
          { ok: false, code: 'EMPTY_CONTENT' }
        );
        assert.deepEqual(await snapshot(), before);
      }
    );

    await t.test(
      'deletes for the staff author and for an admin on historical agent notes',
      async () => {
        for (const [who, id] of [
          [D, n.nd1],
          [S, n.nd3],
          [D, n.nd2],
        ] as const) {
          assert.deepEqual(await commands.deleteMemberNote({ ...who(), input: { noteId: id } }), {
            ok: true,
            data: undefined,
            audit: { memberId: u.m7 },
          });
        }
        const left = await adminDb
          .select({ id: memberNotes.id })
          .from(memberNotes)
          .where(eq(memberNotes.memberId, u.m7));
        assert.deepEqual(left, [{ id: n.nr }]);
      }
    );

    await t.test('agent denial holds when the assignment also ends', async () => {
      await setAssignment(u.agentA, u.m1, 'inactive');
      try {
        const before = await snapshot();
        assert.deepEqual(await commands.listMemberNotes({ ...A(), input: { memberId: u.m1 } }), {
          ok: false,
          code: 'FORBIDDEN',
        });
        assert.deepEqual(await changeAll(A(), n.n1), [FORBIDDEN, FORBIDDEN, FORBIDDEN]);
        assert.deepEqual(await snapshot(), before);
      } finally {
        await setAssignment(u.agentA, u.m1, 'active');
      }
    });
  });
});
