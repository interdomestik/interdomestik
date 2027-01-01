import { PRIOR_PAID_CSV_HEADER } from '@interdomestik/domain-membership-billing/member-import/prior-paid-format';
import { expect } from 'vitest';
import { runSequentially } from '../../../../../../packages/database/test/in-order';
import { effects, ROWS } from './wp18-action.fixture';
import { form, ok, prepare, preview, submit, type World } from './wp18-action-world.fixture';

export async function denials(world: World) {
  const { db, ks, mk } = world;
  const selection = { rows: [ROWS.direct[0]] };
  // Sign everyone in first: a session row is not an import effect.
  await runSequentially(['staff', 'direct', 'idle', 'agent', 'decider'] as const, actor =>
    world.as(actor, () => Promise.resolve())
  );
  await world.as('staff', () => Promise.resolve(), mk);
  const before = await effects(db);
  expect(await preview(world, null, selection)).toMatchObject({ code: 'UNAUTHORIZED' });
  await runSequentially(['agent', 'decider'] as const, async actor => {
    expect(await preview(world, actor, selection), actor).toMatchObject({ code: 'FORBIDDEN' });
  });
  expect(await preview(world, 'idle', selection)).toMatchObject({ code: 'NOT_FOUND' });
  expect(await preview(world, 'staff', { ...selection, entity: 'unknown' })).toMatchObject({
    code: 'NOT_FOUND',
  });
  expect(
    await preview(world, 'staff', { ...selection, entity: mk.fixture.entities[0].id })
  ).toMatchObject({ code: 'NOT_FOUND' });
  // A real session of the other tenant cannot name this tenant's entity.
  expect(
    await world.as(
      'staff',
      actions => actions.previewAssignedImport(undefined, form(world, selection, { mode: 'new' })),
      mk
    )
  ).toMatchObject({ code: 'NOT_FOUND' });
  expect(
    await world.as('staff', actions =>
      actions.previewAssignedImport(
        undefined,
        form(world, selection, { mode: 'new', tenantId: 'tenant_mk' })
      )
    )
  ).toMatchObject({ code: 'VALIDATION_ERROR' });
  // One target outside the actor's assignments blocks every group of the upload.
  expect(await preview(world, 'direct', { rows: [ROWS.direct[0], ROWS.broker[0]] })).toMatchObject({
    code: 'NOT_FOUND',
  });
  expect(await preview(world, 'direct', selection)).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });

  await db`update "user" set role='agent' where id=${ks.actorId('peer')}`;
  expect(await preview(world, 'peer', selection)).toMatchObject({ code: 'FORBIDDEN' });
  await db`update "user" set role='staff' where id=${ks.actorId('peer')}`;
  await db`delete from session where "userId"=${ks.actorId('peer')}`;
  expect(await preview(world, 'peer', selection)).toMatchObject({ code: 'UNAUTHORIZED' });
  await world.forget('peer');
  await db`update tenants set is_active=false where id='tenant_ks'`;
  expect(await preview(world, 'staff', selection)).toMatchObject({ code: 'NOT_FOUND' });
  await db`update tenants set is_active=true where id='tenant_ks'`;
  expect(await effects(db)).toEqual({
    ...before,
    sessions: expect.any(Number),
    sessionVersions: expect.any(Number),
  });
}

export async function nineColumnDenials(world: World) {
  const { db, ks, mk } = world;
  const sheet =
    PRIOR_PAID_CSV_HEADER + '\nGiven,Family,one@example.test,individual,,,ref,2040-12-31,sq';
  const check = (
    actor: Parameters<World['as']>[0],
    entity = ks.fixture.entities[0].id,
    from = ks
  ) =>
    world.as(
      actor,
      actions => {
        const data = form(world, { rows: [ROWS.direct[0]], entity }, { mode: 'new' });
        data.set('file', new File([sheet], 'format.csv'));
        return actions.previewAssignedImport(undefined, data);
      },
      from
    );

  await runSequentially(['staff', 'agent', 'decider', 'idle'] as const, actor =>
    world.as(actor, () => Promise.resolve())
  );
  await world.as('staff', () => Promise.resolve(), mk);
  const before = await effects(db);
  expect(ok(await check('staff'))).toEqual({
    status: 'format',
    viewer: expect.any(String),
    preview: { ok: true, version: 2, rowCount: 1 },
  });
  expect(await check(null)).toMatchObject({ code: 'UNAUTHORIZED' });
  await runSequentially(['agent', 'decider'] as const, async actor => {
    expect(await check(actor)).toMatchObject({ code: 'FORBIDDEN' });
  });
  expect(await check('idle')).toMatchObject({ code: 'NOT_FOUND' });
  expect(await check('staff', mk.fixture.entities[0].id)).toMatchObject({ code: 'NOT_FOUND' });
  expect(await check('staff', ks.fixture.entities[0].id, mk)).toMatchObject({ code: 'NOT_FOUND' });
  expect(await effects(db)).toEqual(before);
}

/** Two independent sessions compete for the last seat of the contract year. */
export async function lastSeat(world: World) {
  const contenders = [
    ['staff', await prepare(world, 'staff', { rows: [ROWS.company[1]] })],
    ['peer', await prepare(world, 'peer', { rows: [ROWS.company[2]] })],
  ] as const;
  const before = await effects(world.db);
  const answers = await Promise.all(contenders.map(([actor, item]) => submit(world, actor, item)));
  const outcomes = answers.map(answer => (answer.success ? 'recorded' : answer.code));
  expect(new Set(outcomes)).toEqual(new Set(['recorded', 'IMPORT_CONFLICT']));
  const after = await effects(world.db);
  expect([after.lists - before.lists, after.seats - before.seats]).toEqual([1, 1]);
}
