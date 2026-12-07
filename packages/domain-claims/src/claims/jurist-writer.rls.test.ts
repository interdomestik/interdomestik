import { expect } from 'vitest';
import { ids, snapshotJuristRecords } from './__tests__/jurist/data.test-support';
import { withJuristFixture, juristRlsTest as test } from './__tests__/jurist/fixture';

test('D1 uses a distinct authenticated writer restricted to synthetic assignment scope changes', async () => {
  await withJuristFixture(async ({ admin, writer, writerLogin, login, projector }) => {
    const before = await snapshotJuristRecords(admin);
    const [role] = await writer`select session_user as login,current_user as effective,
      rolsuper,rolbypassrls,rolinherit,rolcreaterole,rolcreatedb,rolreplication
      from pg_roles where rolname=current_user`;
    expect(role).toEqual({
      login: writerLogin,
      effective: writerLogin,
      rolsuper: false,
      rolbypassrls: false,
      rolinherit: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolreplication: false,
    });
    expect(writerLogin).not.toBe(login);
    expect(writerLogin).not.toBe(projector);
    const tables = await admin`select relname,relrowsecurity,relforcerowsecurity,
      pg_get_userbyid(relowner) as owner from pg_class
      where relname in ('d1_writer_principals','d1_assignments','d1_cases') order by relname`;
    expect(tables).toHaveLength(3);
    for (const table of tables) {
      expect(table.owner).not.toBe(writerLogin);
      expect(table.relrowsecurity).toBe(true);
      expect(table.relforcerowsecurity).toBe(true);
    }
    // Mutating GUCs cannot widen the login-OID-bound writer scope.
    await writer.begin(async tx => {
      await tx`select set_config('app.current_tenant_id',${ids.away},true)`;
      expect(await tx`select tenant_id from d1_writer_principals`).toEqual([
        { tenant_id: ids.tenant },
      ]);
      expect(
        (await tx`update d1_assignments set revoked_at=now() where tenant_id=${ids.away}`).count
      ).toBe(0);
      expect(
        (await tx`update d1_cases set access_tenant_id=${ids.tenant} where tenant_id=${ids.away}`)
          .count
      ).toBe(0);
    });
    for (const query of [
      'select private_note from d1_cases',
      'select * from d1_correspondence',
      'select * from d1_audit',
      'select * from d1_case_projection',
      'select * from d1_principals',
      "update d1_assignments set state='revoked'",
      "update d1_assignments set tenant_id='d1-tenant-b'",
      'delete from d1_assignments',
      "insert into d1_assignments values ('rogue','d1-tenant-a','a','rogue','active',null)",
      "update d1_writer_principals set tenant_id='d1-tenant-b'",
      "update d1_cases set private_note='rogue'",
    ])
      await expect(writer.unsafe(query)).rejects.toMatchObject({ code: '42501' });
    await expect(writer`set role ${writer(projector)}`).rejects.toMatchObject({ code: '42501' });
    await expect(writer`set role ${writer(login)}`).rejects.toMatchObject({ code: '42501' });
    await expect(
      writer`grant ${writer(projector)} to ${writer(writerLogin)}`
    ).rejects.toMatchObject({ code: '42501' });
    const [foreign] = await admin`select a.revoked_at,c.access_tenant_id from d1_assignments a
      join d1_cases c on c.id=a.claim_id and c.tenant_id=a.tenant_id where a.tenant_id=${ids.away}`;
    expect(foreign).toEqual({ revoked_at: null, access_tenant_id: null });
    expect(await snapshotJuristRecords(admin)).toEqual(before);
  });
});
