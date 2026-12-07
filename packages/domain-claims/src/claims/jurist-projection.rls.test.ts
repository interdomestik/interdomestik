import { expect } from 'vitest';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import {
  ids,
  phaseTime,
  sentinels,
  malformedReferences,
  snapshotJuristRecords,
} from './__tests__/jurist/data.test-support';
import { withJuristFixture, juristRlsTest as test } from './__tests__/jurist/fixture';
import { forbidden, notFound, session } from './__tests__/jurist/assertions.test-support';

import {
  isNormalizedReference,
  referenceExcludedPattern,
} from './__tests__/jurist/reference.test-support';
import { mutateJuristScope } from './__tests__/jurist/concurrency.test-support';

test('D1 lists several assigned cases with bounded deterministic metadata and tenant totals', async () => {
  await withJuristFixture(async ({ reader, otherReader, admin }) => {
    const before = await snapshotJuristRecords(admin);
    const authority = session();
    const first = { reference: ids.first, phase: 'submitted', phaseChangedAt: phaseTime };
    const second = { reference: ids.second, phase: 'court', phaseChangedAt: null };
    expect(await reader.list(authority, { limit: 1 })).toEqual({
      ok: true,
      value: { cases: [first], total: 2, next: ids.first },
    });
    expect(await reader.list(authority, { limit: 1, after: ids.first })).toEqual({
      ok: true,
      value: { cases: [second], total: 2, next: null },
    });
    expect(await reader.list(authority, { limit: 10 })).toEqual({
      ok: true,
      value: { cases: [first, second], total: 2, next: null },
    });
    expect(await otherReader.list(session(ids.otherJurist), { limit: 10 })).toEqual({
      ok: true,
      value: {
        cases: [{ reference: ids.other, phase: 'evaluation', phaseChangedAt: phaseTime }],
        total: 1,
        next: null,
      },
    });
    const detail = await reader.detail(authority, { reference: ids.first });
    expect(detail).toEqual({
      ok: true,
      value: {
        ...first,
        correspondence: [
          { direction: 'outbound', channel: 'email', partyKind: 'insurer', occurredAt: phaseTime },
          { direction: 'inbound', channel: 'post', partyKind: 'bureau', occurredAt: phaseTime },
        ],
        correspondenceTruncated: false,
      },
    });
    for (const sentinel of sentinels) expect(JSON.stringify(detail)).not.toContain(sentinel);
    expect(await snapshotJuristRecords(admin)).toEqual(before);
  });
});

test('D1 gives identical not-found for every invisible case and rejects ambiguous assignments', async () => {
  await withJuristFixture(async ({ reader, admin }) => {
    const before = await snapshotJuristRecords(admin);
    for (const reference of [
      'UNKNOWN',
      ids.unassigned,
      ids.other,
      ids.draft,
      ids.moved,
      ids.invalid,
      ids.duplicate,
      'D1-AWAY',
    ]) {
      expect(await reader.detail(session(), { reference })).toEqual(notFound);
    }
    const [{ count }] = await admin`select count(*)::int as count from d1_assignments
      where tenant_id=${ids.tenant} and claim_id='x' and state='active' and revoked_at is null`;
    expect(count).toBe(2);
    const [{ count: collisions }] =
      await admin`select count(*)::int as count from d1_cases where reference=${ids.first}`;
    expect(collisions).toBe(2);
    const [sameBranch] = await admin`select c.branch_id as case_branch,p.branch_id as jurist_branch,
      (select count(*)::int from d1_assignments a where a.tenant_id=c.tenant_id
        and a.claim_id=c.id and a.principal_id=p.principal_id) as assignments
      from d1_cases c join d1_principals p on p.tenant_id=c.tenant_id
      where c.id='u' and p.principal_id=${ids.jurist}`;
    expect(sameBranch).toEqual({
      case_branch: ids.branch,
      jurist_branch: ids.branch,
      assignments: 0,
    });
    expect(await reader.detail(session(), { reference: ids.unassigned })).toEqual(notFound);
    expect(await snapshotJuristRecords(admin)).toEqual(before);
  });
});

test('D1 refuses invalid sealed authority before any protected read', async () => {
  await withJuristFixture(async ({ createReader }) => {
    let reads = 0;
    const reader = createReader({
      protectedRead: () => {
        reads += 1;
      },
    });
    const invalid = [
      null,
      {},
      session(ids.otherJurist),
      session(ids.jurist, { purpose: 'test' }),
      session(ids.jurist, { accessTenantId: ids.away }),
      ...['member', 'agent', 'staff', 'tenant_admin', 'admin', 'branch_manager'].map(role =>
        session(ids.jurist, { role })
      ),
    ];
    for (const authority of invalid) {
      expect(await reader.list(authority as TenantAuthority, { limit: 10 })).toEqual(forbidden);
      expect(await reader.detail(authority as TenantAuthority, { reference: ids.first })).toEqual(
        forbidden
      );
    }
    const expired = createReader({
      now: () => Date.now() + 600_001,
      protectedRead: () => {
        reads += 1;
      },
    });
    expect(await expired.detail(session(), { reference: ids.first })).toEqual(forbidden);
    expect(reads).toBe(0);
  });
});

test('D1 scopes the effective view owner and restricts the reader to the approved projection', async () => {
  await withJuristFixture(async ({ admin, runtime, projector, login }) => {
    const before = await snapshotJuristRecords(admin);
    const [role] = await runtime`select session_user as login,current_user as effective,
      rolsuper,rolbypassrls,rolinherit,rolcreaterole,rolcreatedb from pg_roles where rolname=current_user`;
    expect(role).toEqual({
      login,
      effective: login,
      rolsuper: false,
      rolbypassrls: false,
      rolinherit: false,
      rolcreaterole: false,
      rolcreatedb: false,
    });
    const [viewOwner] =
      await admin`select rolsuper,rolbypassrls,rolcanlogin,rolinherit from pg_roles where rolname=${projector}`;
    expect(viewOwner).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcanlogin: false,
      rolinherit: false,
    });
    const tables =
      await admin`select relname,relrowsecurity,relforcerowsecurity,pg_get_userbyid(relowner) as owner
      from pg_class where relname in ('d1_principals','d1_cases','d1_assignments','d1_correspondence') order by relname`;
    expect(tables).toHaveLength(4);
    for (const table of tables) {
      expect(table.relrowsecurity).toBe(true);
      expect(table.relforcerowsecurity).toBe(true);
      expect(table.owner).not.toBe(projector);
      expect(table.owner).not.toBe(login);
    }
    const views =
      await admin`select relname,reloptions,pg_get_userbyid(relowner) as owner from pg_class
      where relname in ('d1_case_projection','d1_correspondence_projection') order by relname`;
    expect(views).toHaveLength(2);
    for (const view of views) {
      expect(view.owner).toBe(projector);
      expect(view.reloptions).toContain('security_barrier=true');
      expect(view.reloptions).not.toContain('security_invoker=true');
    }
    for (const table of [
      'd1_principals',
      'd1_cases',
      'd1_assignments',
      'd1_correspondence',
      'd1_audit',
    ]) {
      await expect(runtime.unsafe(`select * from ${table}`)).rejects.toMatchObject({
        code: '42501',
      });
    }
    await expect(
      runtime`insert into d1_assignments values ('rogue',${ids.tenant},'a',${ids.jurist},'active',null)`
    ).rejects.toMatchObject({ code: '42501' });
    await expect(runtime`update d1_assignments set revoked_at=now()`).rejects.toMatchObject({
      code: '42501',
    });
    await expect(runtime`set role ${runtime(projector)}`).rejects.toMatchObject({ code: '42501' });
    await expect(runtime`delete from d1_case_projection`).rejects.toThrow();
    await expect(runtime`grant ${runtime(projector)} to ${runtime(login)}`).rejects.toMatchObject({
      code: '42501',
    });
    // Even altered session settings cannot select another principal through these views.
    await runtime.begin(async tx => {
      await tx`select set_config('app.current_tenant_id',${ids.tenant},true),
        set_config('app.current_access_tenant_id',${ids.tenant},true),
        set_config('app.current_actor_id',${ids.otherJurist},true)`;
      expect(await tx`select * from d1_case_projection`).toHaveLength(0);
      expect(await tx`select * from d1_correspondence_projection`).toHaveLength(0);
    });
    expect(await snapshotJuristRecords(admin)).toEqual(before);
  });
});

test('D1 rechecks assignment revocation and transfer on every same-session page and detail', async () => {
  await withJuristFixture(async ({ reader, otherReader, writer }) => {
    const authority = session();
    expect((await reader.detail(authority, { reference: ids.first })).ok).toBe(true);
    await mutateJuristScope(writer, [ids.tenant], async tx => {
      await tx`update d1_assignments set revoked_at=now() where claim_id='a'`;
    });
    expect(await reader.detail(authority, { reference: ids.first })).toEqual(notFound);
    expect(await reader.list(authority, { limit: 1 })).toEqual({
      ok: true,
      value: {
        cases: [{ reference: ids.second, phase: 'court', phaseChangedAt: null }],
        total: 1,
        next: null,
      },
    });
    expect(await reader.list(authority, { limit: 1, after: ids.first })).toEqual(
      await reader.list(authority, { limit: 1 })
    );
    await mutateJuristScope(writer, [ids.tenant], async tx => {
      await tx`update d1_assignments set principal_id=${ids.otherJurist} where claim_id='b'`;
    });
    expect(await reader.detail(authority, { reference: ids.second })).toEqual(notFound);
    expect((await otherReader.detail(session(ids.otherJurist), { reference: ids.second })).ok).toBe(
      true
    );
    await mutateJuristScope(writer, [ids.tenant, ids.away], async tx => {
      await tx`update d1_cases set access_tenant_id=${ids.away} where id='b'`;
    });
    expect(await otherReader.detail(session(ids.otherJurist), { reference: ids.second })).toEqual(
      notFound
    );
  });
});

test('D1 bounds correspondence and returns unavailable on a technical failure', async () => {
  await withJuristFixture(
    async ({ reader, runtime }) => {
      const result = await reader.detail(session(), { reference: ids.first });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('Expected assigned case');
      expect(result.value.correspondence).toHaveLength(100);
      expect(result.value.correspondenceTruncated).toBe(true);
      await runtime.end({ timeout: 5 });
      expect(await reader.detail(session(), { reference: ids.first })).toEqual({
        ok: false,
        code: 'unavailable',
      });
    },
    { metadataOverflow: true }
  );
});

test('D1 excludes malformed assigned references before totals and cursor pagination', async () => {
  await withJuristFixture(async ({ reader, admin }) => {
    const stored = await admin`select c.reference from d1_cases c join d1_assignments a
      on a.tenant_id=c.tenant_id and a.claim_id=c.id
      where c.id like 'malformed-%' and a.principal_id=${ids.jurist}
        and a.state='active' and a.revoked_at is null order by c.reference collate "C"`;
    expect(stored.map(row => row.reference)).toEqual([...malformedReferences].sort());
    expect(stored[0].reference < ids.first).toBe(true);
    for (const reference of [...malformedReferences, ids.first, 'MË-Ж-😀', '😀'.repeat(128)]) {
      const [{ eligible }] = await admin`select char_length(${reference}::text) between 1 and 128
        and ${reference}::text collate "C" !~ ${referenceExcludedPattern} as eligible`;
      expect(eligible).toBe(isNormalizedReference(reference));
    }
    const first = await reader.list(session(), { limit: 1 });
    expect(first).toEqual({
      ok: true,
      value: {
        cases: [{ reference: ids.first, phase: 'submitted', phaseChangedAt: phaseTime }],
        total: 2,
        next: ids.first,
      },
    });
    if (!first.ok || !first.value.next) throw new Error('Expected a usable next cursor');
    expect(await reader.list(session(), { limit: 1, after: first.value.next })).toEqual({
      ok: true,
      value: {
        cases: [{ reference: ids.second, phase: 'court', phaseChangedAt: null }],
        total: 2,
        next: null,
      },
    });
    for (const reference of malformedReferences) {
      expect(await reader.detail(session(), { reference })).toEqual({ ok: false, code: 'invalid' });
    }
    expect((await reader.detail(session(), { reference: ids.first })).ok).toBe(true);
    expect((await reader.detail(session(), { reference: ids.second })).ok).toBe(true);
  });
});
