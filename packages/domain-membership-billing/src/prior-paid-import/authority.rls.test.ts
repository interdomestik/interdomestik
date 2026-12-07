import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

import { openDisposableClient } from '../../../database/src/disposable-client';
import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import { quoteIdentifier, quoteSqlLiteral } from '../../../database/test/rls-test-connection';
import { commandAuthority } from './__tests__/registered-authority.test-support';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';

usePriorPaidCommandTemplate();

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a rejects NULL scope, stale grants, stronger isolation and caller-shaped source targets',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      for (const field of ['actor', 'tenant', 'token'] as const)
        for (const value of [null, '']) {
          const args = { actor: f.actor, tenant: f.tenant, token: f.token, [field]: value };
          const result = await withCommandLocks(f, async tx => {
            const [{ reply }] =
              await tx`select b2a.verify_finance(${args.actor},${args.tenant},${args.token},${f.row},${f.handle},'null-scope',${'a'.repeat(64)}) as reply`;
            return reply;
          });
          expect(result).toEqual({ ok: false, code: 'forbidden' });
        }
      for (const isolation of ['repeatable read', 'serializable'] as const) {
        const result = await f.finance.begin(async tx => {
          await tx.unsafe(`set transaction isolation level ${isolation}`);
          return verify(f, tx);
        });
        expect(result).toEqual({ ok: false, code: 'isolation_required' });
      }
      await f.db`update b2a.principals set expires_at=now()-interval '1 day' where login=${f.operator}`;
      expect(await withCommandLocks(f, tx => verify(f, tx))).toEqual({
        ok: false,
        code: 'forbidden',
      });
      await f.db`update b2a.principals set expires_at=now()+interval '1 day' where login=${f.operator}`;
      await f.db`update public."user" set role='member' where id=${f.actor}`;
      expect(await withCommandLocks(f, tx => verify(f, tx))).toEqual({
        ok: false,
        code: 'forbidden',
      });
      await f.db`update public."user" set role='staff' where id=${f.actor}`;
      await f.db`update b2a.finance_designations set revoked=true where id=${f.designation}`;
      expect(await withCommandLocks(f, tx => verify(f, tx))).toEqual({
        ok: false,
        code: 'forbidden',
      });
      await f.db`update b2a.finance_designations set revoked=false where id=${f.designation}`;
      const forgedHandle = randomUUID();
      await f.db`insert into b2a.sources select tenant_id,legal_entity_id,list_id,origin,import_row_id,member_user_id,member_verified_at,evidence_class,evidence_ref,
      source_paid_through,list_digest,${forgedHandle},'malformed-target-v1',content_digest,recorder_id,recorder_authority,recorded_at,target_kind,'other-same-tenant-source',state
      from b2a.sources where handle=${f.handle}`;
      await f.db`update b2a.finance_designations set target_id='other-same-tenant-source' where id=${f.designation}`;
      expect(
        await withCommandLocks(f, tx => verify(f, tx, 'forged-source', { handle: forgedHandle }))
      ).toEqual({ ok: false, code: 'proof_mismatch' });
      await f.db`update b2a.finance_designations set target_id='b1-fixture' where id=${f.designation}`;
      const result = await withCommandLocks(f, async tx => {
        await tx`create temporary table finance_versions(private_value text) on commit drop`;
        await tx`insert into finance_versions values ('B2A_PRIVATE_SENTINEL')`;
        await tx`set local search_path=pg_temp,public`;
        return verify(f, tx);
      });
      expect(result).toMatchObject({ ok: true, status: 'verified' });
      expect(JSON.stringify(result)).not.toContain('B2A_PRIVATE_SENTINEL');
    });
  },
  30000
);

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a crossed registered actors within one tenant refuse in both directions',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      const login = 'b2a_peer_' + randomUUID().replaceAll('-', '').slice(0, 12);
      const actor = randomUUID(),
        token = randomUUID(),
        designation = randomUUID(),
        password = randomUUID();
      const [database] = await f.db`select current_database() as name`;
      const [scope] =
        await f.db`select legal_entity_id,recorder_id from b2a.sources where handle=${f.handle}`;
      await f.db.unsafe(
        `create role ${quoteIdentifier(login)} login noinherit nosuperuser nobypassrls nocreaterole nocreatedb password ${quoteSqlLiteral(password)}`
      );
      let peer: ReturnType<typeof openDisposableClient> | undefined;
      try {
        await f.db`insert into public."user" (id,tenant_id,name,email,"emailVerified",role,"createdAt","updatedAt")
        values (${actor},${f.tenant},'Synthetic peer',${actor + '@example.test'},true,'staff',now(),now())`;
        await f.db`insert into b2a.principals values (${login},${actor},${f.tenant},'staff',${token},now()+interval '1 day')`;
        await f.db`insert into b2a.finance_designations values (${designation},${actor},${f.tenant},${scope.legal_entity_id},
        'individual_source','b1-fixture',${scope.recorder_id},now()-interval '1 day',now()+interval '1 day',false)`;
        await f.db`grant usage on schema b2a to ${f.db(login)}`;
        await f.db`grant execute on function b2a.verify_finance(text,text,text,text,text,text,text) to ${f.db(login)}`;
        await f.db`grant execute on function b2a.prepare(text[],text[],text[]) to ${f.db(login)}`;
        const url = new URL(process.env.DATABASE_URL!);
        url.pathname = '/' + database.name;
        url.username = login;
        url.password = password;
        await f.db`grant execute on function b2a.prepare(text[],text[],text[]) to ${f.db(login)}`;
        peer = openDisposableClient(url.toString(), { applicationName: 'b2a_peer_proof' });
        const other = {
          ...f,
          finance: peer,
          operator: login,
          actor,
          token,
          designation,
          authority: commandAuthority(f.tenant, actor, 'staff'),
        };
        expect(await withCommandLocks(f, tx => verify(f, tx, 'crossed', { actor, token }))).toEqual(
          { ok: false, code: 'forbidden' }
        );
        expect(
          await withCommandLocks(other, tx =>
            verify(other, tx, 'crossed', { actor: f.actor, token: f.token })
          )
        ).toEqual({ ok: false, code: 'forbidden' });
        expect(await withCommandLocks(other, tx => verify(other, tx))).toMatchObject({
          ok: true,
          status: 'verified',
        });
      } finally {
        await peer?.end({ timeout: 2 });
        await f.db.unsafe(`drop owned by ${quoteIdentifier(login)}`);
        await f.db.unsafe(`drop role ${quoteIdentifier(login)}`);
      }
    });
  },
  30000
);
