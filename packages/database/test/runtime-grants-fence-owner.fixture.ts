import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { runSequentially } from './in-order';

export const fenceRoutines = [
  'public.member_sign_in_closed(text)',
  'public.member_sign_in_guard()',
];

export async function assertFenceOwner(owner: postgres.Sql) {
  const [posture] = await owner`
    select row_security_active(oid) as active, relforcerowsecurity as forced,
      relowner = current_user::regrole as owned, public.member_sign_in_closed(null) as denied,
      public.member_sign_in_closed('absent') as closed
    from pg_class where oid = 'public.member_sign_in_fences'::regclass`;
  assert.deepEqual(
    { ...posture },
    { active: true, forced: true, owned: true, denied: true, closed: false }
  );
  await runSequentially(fenceRoutines, async routine => {
    const [access] = await owner`
      select proowner = current_user::regrole as owned, prosecdef as definer,
        has_function_privilege('public', oid, 'EXECUTE') as exposed
      from pg_proc where oid = ${routine}::regprocedure`;
    assert.deepEqual({ ...access }, { owned: true, definer: true, exposed: false }, routine);
  });

  await assert.rejects(
    owner.begin(async tx => {
      await tx`drop policy member_sign_in_owner_read on public.member_sign_in_fences`;
      await tx`select public.member_sign_in_closed('absent')`;
    }),
    { code: '42501', message: 'Member sign-in fence visibility rejected' }
  );
}
