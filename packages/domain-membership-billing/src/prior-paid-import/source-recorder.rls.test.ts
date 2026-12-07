import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { quoteIdentifier } from '../../../database/test/rls-test-connection';
import {
  B2A_LONG_CASE_TIMEOUT_MS,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
  verify,
} from './__tests__/commands.fixture';
import { withSourceRecorder, type SourceRecorder } from './__tests__/source-recorder.test-support';

usePriorPaidCommandTemplate();

async function withFixtureRecorder(
  f: Parameters<Parameters<typeof withCommandFixture>[0]>[0],
  work: (recorder: SourceRecorder) => Promise<void>
) {
  const [list] =
    await f.db`select legal_entity_id,source_key,submitted_by from public.membership_import_lists where id=${f.list}`;
  return withSourceRecorder(
    f.db,
    f.tenant,
    list.legal_entity_id,
    { kind: 'individual_source', id: list.source_key },
    list.submitted_by,
    work
  );
}

const test = it.runIf(process.env.BILLING_RLS_INTEGRATION === '1');

test(
  'B2a authenticated recorder binds immutable source metadata before independent Finance verification',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async () => {
    await withCommandFixture(async f =>
      withFixtureRecorder(f, async recorder => {
        const input = {
          rowId: f.row,
          handle: randomUUID(),
          objectVersion: 'recorder-object-v2',
          contentDigest: 'd'.repeat(64),
        };
        const result = await recorder.record(input);
        expect(result).toEqual({ ok: true, status: 'recorded', versionId: input.handle });
        expect(await recorder.record(input)).toEqual(result);
        const [stored] =
          await f.db`select recorder_id,recorder_authority,handle,object_version,content_digest,
      (recorded_at<=clock_timestamp()) as server_time from b2a.sources where handle=${input.handle}`;
        expect(stored).toEqual({
          recorder_id: recorder.actor,
          recorder_authority: recorder.grantId,
          handle: input.handle,
          object_version: input.objectVersion,
          content_digest: input.contentDigest,
          server_time: true,
        });
        expect(recorder.actor).not.toBe(f.actor);
        await f.db`update b2a.principals set actor_id=${recorder.actor} where login=${f.operator}`;
        await f.db`update b2a.finance_designations set actor_id=${recorder.actor} where id=${f.designation}`;
        const selfVerified = await withCommandLocks(f, async tx => {
          const [{ digest }] =
            await tx`select encode(sha256(convert_to(jsonb_build_array(${recorder.actor}::text,${f.tenant}::text,${f.row}::text,${input.handle}::text)::text,'UTF8')),'hex') digest`;
          const [{ result }] =
            await tx`select b2a.verify_finance(${recorder.actor},${f.tenant},${f.token},${f.row},${input.handle},'self-verification',${digest}) result`;
          return result;
        });
        expect(selfVerified).toEqual({ ok: false, code: 'forbidden' });
        await f.db`update b2a.principals set actor_id=${f.actor} where login=${f.operator}`;
        await f.db`update b2a.finance_designations set actor_id=${f.actor} where id=${f.designation}`;
        expect(
          await withCommandLocks(f, tx =>
            verify(f, tx, 'recorder-source', { handle: input.handle })
          )
        ).toMatchObject({ ok: true, status: 'verified' });

        const [owner] =
          await f.db`select rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb from pg_roles where rolname=${recorder.owner}`;
        expect(owner).toEqual({
          rolcanlogin: false,
          rolsuper: false,
          rolbypassrls: false,
          rolcreaterole: false,
          rolcreatedb: false,
        });
        expect(await f.db`select count(*)::int n from b2a.audit where command<>'verify'`).toEqual([
          { n: 0 },
        ]);
      })
    );
  }
);

test(
  'B2a source recording refuses overwrite, duplicate version and direct mutable source access',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async () => {
    await withCommandFixture(async f =>
      withFixtureRecorder(f, async recorder => {
        const input = {
          rowId: f.row,
          handle: randomUUID(),
          objectVersion: 'immutable-recorder-v2',
          contentDigest: 'e'.repeat(64),
        };
        expect(await recorder.record(input)).toMatchObject({ ok: true });
        expect(await recorder.record({ ...input, contentDigest: 'f'.repeat(64) })).toEqual({
          ok: false,
          code: 'conflict',
        });
        expect(await recorder.record({ ...input, objectVersion: 'replacement' })).toEqual({
          ok: false,
          code: 'conflict',
        });
        expect(await recorder.record({ ...input, handle: randomUUID() })).toEqual({
          ok: false,
          code: 'conflict',
        });
        for (const client of [recorder.client, f.finance, f.runtime]) {
          await expect(client`update b2a.sources set recorder_id='forged'`).rejects.toMatchObject({
            code: '42501',
          });
          await expect(client`delete from b2a.sources`).rejects.toMatchObject({ code: '42501' });
          await expect(client`truncate b2a.sources`).rejects.toMatchObject({ code: '42501' });
        }
        await expect(
          recorder.client.unsafe('set role ' + quoteIdentifier(recorder.owner))
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          f.finance`select b2a.record_source(null,null,null,null)`
        ).rejects.toMatchObject({
          code: '42501',
        });
        await expect(
          recorder.client`select b2a.verify_finance(null,null,null,null,null,null,null)`
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          f.db.begin(async tx => {
            await tx.unsafe('set local role ' + quoteIdentifier(f.owner));
            await tx`update b2a.sources set content_digest=${'f'.repeat(64)}`;
          })
        ).rejects.toMatchObject({ code: '42501' });
        const [finance] =
          await f.db`select has_any_column_privilege(${f.owner},'b2a.sources','INSERT') as insert,
      has_any_column_privilege(${f.owner},'b2a.sources','UPDATE') as update`;
        expect(finance).toEqual({ insert: false, update: false });
      })
    );
  }
);

test(
  'B2a source recorder rereads current actor and source authority instead of request or GUC claims',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async () => {
    await withCommandFixture(async f =>
      withFixtureRecorder(f, async recorder => {
        const input = {
          rowId: f.row,
          handle: randomUUID(),
          objectVersion: 'current-authority-v2',
          contentDigest: 'f'.repeat(64),
        };
        expect(await recorder.record({ ...input, rowId: 'unknown' })).toEqual({
          ok: false,
          code: 'proof_unavailable',
        });
        expect(await recorder.record({ ...input, contentDigest: '' })).toEqual({
          ok: false,
          code: 'invalid',
        });
        await f.db`update b2a.source_recorder_grants set actor_id=${f.actor} where id=${recorder.grantId}`;
        expect(await recorder.record(input)).toEqual({ ok: false, code: 'forbidden' });
        await f.db`update b2a.source_recorder_grants set actor_id=${recorder.actor},revoked=true where id=${recorder.grantId}`;
        expect(await recorder.record(input)).toEqual({ ok: false, code: 'forbidden' });
        await f.db`update b2a.source_recorder_grants set revoked=false,target_id='different-source' where id=${recorder.grantId}`;
        expect(await recorder.record(input)).toEqual({ ok: false, code: 'forbidden' });
        await f.db`update b2a.source_recorder_grants set target_id=(select source_key from public.membership_import_lists where id=${f.list}) where id=${recorder.grantId}`;
        await f.db`update public."user" set role='member' where id=${recorder.actor}`;
        expect(await recorder.record(input)).toEqual({ ok: false, code: 'forbidden' });
        await f.db`update public."user" set role='staff' where id=${recorder.actor}`;
        const [{ result }] = await recorder.client.begin(async tx => {
          await tx`select set_config('app.current_actor_id',${f.actor},true),set_config('app.current_access_tenant_id','foreign',true)`;
          return tx`select b2a.record_source(${input.rowId},${input.handle},${input.objectVersion},${input.contentDigest}) result`;
        });
        expect(result).toMatchObject({ ok: true, status: 'recorded' });
        const [row] =
          await f.db`select recorder_id,tenant_id from b2a.sources where handle=${input.handle}`;
        expect(row).toEqual({ recorder_id: recorder.actor, tenant_id: f.tenant });
      })
    );
  }
);
