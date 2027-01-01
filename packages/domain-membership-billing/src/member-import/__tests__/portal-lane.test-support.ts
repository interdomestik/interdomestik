import { randomUUID } from 'node:crypto';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import { runSequentially } from '../../../../database/test/in-order';
import { insert, type Scope } from '../../../../database/test/sponsor-seed.test-support';
import { asPrincipal } from '../../../../database/test/wp09-import.fixture';
import {
  addActor,
  directList,
  grant,
  seedImport,
  type ImportSeedBatch,
} from '../../../../database/test/wp18-import.fixture';
import { skopjeDate } from '../../port/calendar';
import { fixtureSheet, importFixture, type ImportFixture } from '../fixture.server';
import type { StaffImportPreview, StaffImportResult } from '../staff-contract.server';
import { synthetic } from './synthetic.test-support';

export const session = (s: Scope, userId = s.staff, role = 'staff'): TenantAuthority =>
  mintTestTenantAuthority(s.tenant, { purpose: 'session', userId, role });

export async function counts(db: DisposableClient) {
  const [result] = await db`select
    (select count(*) from membership_import_lists) as lists,
    (select count(*) from membership_import_lists where decision is not null) as decided,
    (select count(*) from membership_import_rows) as rows,
    (select count(*) from sponsor_contract_year_seats) as seats,
    (select count(*) from membership_import_receipts) as receipts,
    (select count(*) from membership_prior_paid_list_revisions) as revisions,
    (select count(*) from audit_log) as audits,
    (select count(*) from membership_periods) as periods,
    (select count(*) from "user") as users,
    (select count(*) from sponsor_mail_outbox) as mail`;
  return result;
}

export type Portal = typeof import('../staff.server');
export const [DIRECT, FINAL_DAY, SPARE_DIRECT, LATER_DIRECT, BROKER] = [0, 1, 2, 3, 4];
export const [SPARE_BROKER, COMPANY, RIVAL, LAST_SEAT] = [5, 6, 7, 8];

export function value<T>(result: StaffImportResult<T>): T {
  if (!result.ok) throw new Error(result.code);
  return result.value;
}
export function eligible(result: StaffImportResult<StaffImportPreview>) {
  const preview = value(result);
  if (preview.status !== 'eligible') throw new Error(preview.status);
  return preview;
}

export async function portalFixture(
  db: DisposableClient,
  { staffImportPortal }: Portal,
  batch?: ImportSeedBatch
) {
  const { tx = db, write } = batch ?? {};
  const s = await seedImport(db, batch);
  const broker = await grant(tx, s, s.staff, 'import', 'broker', undefined, write);
  const peer = await addActor(tx, s, 'staff', write);
  const rival = await addActor(tx, s, 'staff', write);
  await runSequentially(['direct', 'broker', null], async source => {
    await grant(tx, s, peer, 'import', source, undefined, write);
  });
  const base = importFixture({
    tenant: s.tenant,
    entity: s.entity,
    sponsor: s.sponsors,
    term: s.sponsor_terms,
    year: s.year,
    agreement: 'fixture-agreement',
    writers: [s.staff, peer, rival],
  });
  const today = skopjeDate(new Date());
  const fixture: ImportFixture = {
    ...base,
    rows: base.rows.map((item, index) =>
      index === FINAL_DAY ? { ...item, row: { ...item.row, paid_through_date: today } } : item
    ),
  };
  const { live } = synthetic().provider;
  const as = (actor: string, sessionId = `session-${actor}`) =>
    staffImportPortal({ authority: session(s, actor), session: sessionId, live }, fixture);
  const upload = (...rows: number[]) => ({
    entity: s.entity,
    bytes: fixtureSheet(fixture, ...rows),
    predecessor: null as string | null,
  });
  const prepare = async (portal: ReturnType<typeof as>, input: ReturnType<typeof upload>) => {
    const { key, intent, proof } = eligible(await portal.preview({ mode: 'new', ...input }));
    return { retained: { ...input, key, intent }, proof };
  };
  return { s, fixture, live, broker, peer, rival, as, upload, prepare };
}

/** A company list commits only with one seat per row, so its single row takes the next seat. */
export async function companyList(...[tx, s, patch, rowPatch]: Parameters<typeof directList>) {
  const created = await directList(tx, s, patch, rowPatch);
  const [{ slot, limit }] = await tx`select y.current_limit as limit,
    (select count(*)::int + 1 from sponsor_contract_year_seats where contract_year_id=y.id) as slot
    from sponsor_contract_years y where y.id=${s.year}`;
  await insert(tx, 'sponsor_contract_year_seats', {
    id: randomUUID(),
    tenant_id: s.tenant,
    legal_entity_id: s.entity,
    contract_year_id: s.year,
    import_row_id: created.row.id,
    slot,
    year_current_limit: limit,
    reserved_at: created.list.submitted_at,
  });
  return created;
}

/** The list is visible to this principal under list RLS alone, so a denial proves another filter. */
export function visibleLists(db: DisposableClient, s: Scope, actor: string) {
  return asPrincipal(db, { tenant: s.tenant, actor, role: 'staff' }, async tx => {
    const rows = await tx<{ id: string }[]>`select id from membership_import_lists order by id`;
    return rows.map(row => row.id);
  });
}
