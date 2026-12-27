import { sql, type SQLWrapper } from 'drizzle-orm';
import type { ClaimsSession } from '../claims/types';
import {
  unansweredOutbound,
  type AssignedClaimAttention,
  type StaffClaimDeadline,
  type StaffClaimTask,
} from './assigned-claim-attention';
import type { ClaimRow, StaffClaimsListItem } from './staff-claims-list-mapper';

export type StaffQueueView = 'all' | 'office' | 'member' | 'late';

export type StaffQueueOptions = {
  session: ClaimsSession;
  page: number;
  view: StaffQueueView;
  taskLabels?: Partial<Record<StaffClaimTask, readonly string[]>>;
  now?: Date;
};

export type StaffQueueDeadline = Pick<StaffClaimsListItem, 'id' | 'title' | 'claimNumber'> &
  StaffClaimDeadline;

export type StaffQueuePage = {
  claims: StaffClaimsListItem[];
  attention: Record<string, AssignedClaimAttention>;
  counts: Record<StaffQueueView, number>;
  page: number;
  oldestLate: StaffQueueDeadline | null;
  nextDeadline: StaffQueueDeadline | null;
};

type DeadlineFields = {
  dueAt: Date | string | null;
  source: StaffClaimDeadline['source'] | null;
};
type PageRow = ClaimRow &
  DeadlineFields & {
    task: StaffClaimTask | null;
    nextActor: AssignedClaimAttention['nextActor'];
    late: boolean;
  };
export type StaffQueueReadRow = {
  all: number;
  office: number;
  member: number;
  late: number;
  page: number;
  claim: PageRow | null;
  oldestLate: (Pick<PageRow, 'id' | 'title' | 'claimNumber'> & DeadlineFields) | null;
  nextDeadline: StaffQueueReadRow['oldestLate'];
};

function toDeadline(row: DeadlineFields | null): StaffClaimDeadline | null {
  if (row?.dueAt == null || row.source === null) return null;
  return { dueAt: new Date(row.dueAt).toISOString(), source: row.source };
}

function toQueueDeadline(row: StaffQueueReadRow['oldestLate']): StaffQueueDeadline | null {
  const deadline = toDeadline(row);
  if (!deadline || !row) return null;
  return { ...deadline, id: row.id, title: row.title, claimNumber: row.claimNumber };
}

function toAttention(row: PageRow): AssignedClaimAttention {
  const deadline = toDeadline(row);
  return {
    nextActor: row.nextActor,
    overdueFollowUpDueAt: row.late ? (deadline?.dueAt ?? null) : null,
    overdueFollowUpSource:
      row.late && deadline?.source !== 'member_request' ? 'case_register' : undefined,
    deadline: deadline ?? undefined,
    task: row.task ?? undefined,
  };
}

function taskSearch(search: string, labels: StaffQueueOptions['taskLabels']) {
  const term = search.toLowerCase();
  const tasks = Object.entries(labels ?? {})
    .filter(([, words]) => words.some(word => word.toLowerCase().includes(term)))
    .map(([task]) => sql`${task}`);
  return tasks.length ? sql`task in (${sql.join(tasks, sql`, `)})` : sql`false`;
}

export function staffQueueStatement(params: {
  scope: SQLWrapper;
  textMatches: SQLWrapper;
  attentionStaffId: string | null;
  registerAdmitted: boolean;
  queue: StaffQueueOptions;
  limit: number;
  search?: string;
}) {
  const { scope, attentionStaffId, registerAdmitted, queue, limit } = params;
  const search = params.search?.trim();
  const pattern = search ? `%${search}%` : null;

  const now = (queue.now ?? new Date()).toISOString();
  const matchesView = {
    all: sql`true`,
    office: sql`next_actor <> 'member'`,
    member: sql`next_actor = 'member'`,
    late: sql`is_late`,
  }[queue.view];
  const matchesSearch = search
    ? sql`exists (${params.textMatches}) or task_match or ${taskSearch(search, queue.taskLabels)}`
    : sql`true`;

  // One statement uses a single snapshot for all four counts, the two deadlines and the page.
  // All attention inputs join the existing scoped queue and then narrow to the assigned reader.
  return sql`
    with scoped as (${scope}),
    assigned as (
      select id, tenant_id from scoped where staff_id = ${attentionStaffId}
    ),
    requests as (
      select r.claim_id,
        min(r.due_at) filter (where e.submitted_at is null) as member_due,
        min(r.due_at) filter (where e.submitted_at is null and r.due_at >= ${now}::timestamptz) as member_upcoming,
        bool_or(e.submitted_at is not null) as has_evidence,
        bool_or(r.requested_information ilike ${pattern}) as task_match
      from claim_information_requests r
      join assigned a on a.tenant_id = r.tenant_id and a.id = r.claim_id
      left join claim_information_request_evidence e
        on e.tenant_id = r.tenant_id and e.claim_id = r.claim_id and e.request_id = r.id
      where r.status = 'open'
      group by r.claim_id
    ),
    outbound_dates as (
      select outbound.claim_id, min(outbound.follow_up_at) as due_at,
        min(outbound.follow_up_at) filter (where outbound.follow_up_at >= ${now}::timestamptz) as upcoming_due
      from claim_correspondence outbound
      join assigned a on a.tenant_id = outbound.tenant_id and a.id = outbound.claim_id
      where ${registerAdmitted} and ${unansweredOutbound()}
      group by outbound.claim_id
    ),
    deadlines as (
      select s.*, r.claim_id is not null as has_request,
        r.has_evidence, r.task_match, r.member_due, r.member_upcoming,
        case when f.case_follow_up_at >= ${now}::timestamptz then f.case_follow_up_at end as case_upcoming,
        o.upcoming_due as outbound_upcoming,
        least(f.case_follow_up_at, o.due_at) as office_due,
        case when o.due_at is not null and
          (f.case_follow_up_at is null or o.due_at < f.case_follow_up_at)
          then 'correspondence' else 'case_register' end as office_source
      from scoped s
      left join requests r on r.claim_id = s.id
      left join assigned a on a.id = s.id
      left join claim_case_fields f
        on ${registerAdmitted} and f.tenant_id = a.tenant_id and f.claim_id = a.id
      left join outbound_dates o on o.claim_id = a.id
    ),
    classified as (
      select d.*,
        case
          when office_due < ${now}::timestamptz or has_evidence then 'staff'
          when has_request then 'member'
          else 'untracked'
        end as next_actor,
        case
          when office_due < ${now}::timestamptz then 'register'
          when has_evidence then 'review'
          when member_due < ${now}::timestamptz then 'contact'
          when has_request then 'await'
          when office_due is not null then 'register'
          when staff_id is null then 'assign'
        end as task,
        least(office_due, member_due) as oldest_due,
        case when office_due is not null and (member_due is null or office_due <= member_due)
          then office_source else 'member_request' end as oldest_source,
        least(
          case_upcoming, outbound_upcoming, member_upcoming
        ) as upcoming_due
      from deadlines d
    ),
    matched as (
      select *, coalesce(oldest_due < ${now}::timestamptz, false) as is_late
      from classified where ${matchesSearch}
    ),
    totals as (
      select count(*)::int as "all",
        count(*) filter (where next_actor <> 'member')::int as office,
        count(*) filter (where next_actor = 'member')::int as member,
        count(*) filter (where is_late)::int as late,
        count(*) filter (where ${matchesView})::int as selected
      from matched
    ),
    pagination as (
      select *, least(${queue.page}, greatest(1, ceil(selected::numeric / ${limit})::int)) as page
      from totals
    ),
    page_rows as (
      select * from matched where ${matchesView}
      order by updated_at desc, id desc
      limit ${limit} offset (select (page - 1)::bigint * ${limit} from pagination)
    ),
    oldest_late as (
      select json_build_object('id', id, 'title', title, 'claimNumber', claim_number,
        'dueAt', oldest_due, 'source', oldest_source) as item
      from matched where is_late order by oldest_due, id limit 1
    ),
    next_deadline as (
      select json_build_object('id', id, 'title', title, 'claimNumber', claim_number,
        'dueAt', upcoming_due,
        'source', case when upcoming_due = case_upcoming then 'case_register'
          when upcoming_due = outbound_upcoming then 'correspondence' else 'member_request' end
      ) as item
      from matched where upcoming_due is not null order by upcoming_due, id limit 1
    )
    select p."all", p.office, p.member, p.late, p.page,
      l.item as "oldestLate", n.item as "nextDeadline",
      case when q.id is not null then json_build_object(
        'id', q.id, 'title', q.title, 'claimNumber', q.claim_number,
        'companyName', c."companyName", 'status', null,
        'caseLifecycleState', c.case_lifecycle_state,
        'recoveryLifecycleState', c.recovery_lifecycle_state,
        'staffId', q.staff_id, 'updatedAt', q.updated_at at time zone 'UTC',
        'memberName', m.name, 'memberNumber', m.member_number,
        'assigneeName', a.name, 'assigneeEmail', a.email,
        'nextActor', q.next_actor, 'task', q.task, 'late', q.is_late,
        'dueAt', case when q.task = 'register' then q.office_due else q.oldest_due end,
        'source', case when q.task = 'register' then q.office_source else q.oldest_source end
      ) end as claim
    from pagination p
    left join oldest_late l on true
    left join next_deadline n on true
    left join page_rows q on true
    left join "claim" c on c.tenant_id = q.tenant_id and c.id = q.id
    left join "user" m on m.id = c."userId"
    left join "user" a on a.id = c."staffId"
    order by q.updated_at desc, q.id desc
  `;
}

export function mapStaffQueuePage(
  result: readonly StaffQueueReadRow[]
): Omit<StaffQueuePage, 'claims'> & { rows: ClaimRow[] } {
  const [summary] = result;
  if (!summary) throw new Error('Staff queue statement returned no totals');
  const rows = result.flatMap(({ claim }) => (claim ? [claim] : []));
  return {
    rows,
    attention: Object.fromEntries(rows.map(row => [row.id, toAttention(row)])),
    counts: {
      all: summary.all,
      office: summary.office,
      member: summary.member,
      late: summary.late,
    },
    page: summary.page,
    oldestLate: toQueueDeadline(summary.oldestLate),
    nextDeadline: toQueueDeadline(summary.nextDeadline),
  };
}
