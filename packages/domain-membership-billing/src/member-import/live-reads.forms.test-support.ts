// The complete text of every statement of the server that reads assignments, as reviewed. A changed
// query needs a changed and reviewed form here. `$` is a parameter; `$tenant`, `$actor` and
// `$capacity` are parameters that must carry that value. Parts that several statements share are
// written once. A line break stands for one space.
const LIVE = `("membership_import_assignments"."staff_user_id" = $actor
 and "membership_import_assignments"."capacity" = $capacity
 and "membership_import_assignments"."revoked_at" is null
 and "membership_import_assignments"."valid_from" <= statement_timestamp()
 and "membership_import_assignments"."valid_until" > statement_timestamp())`;
const OWN = `("membership_import_assignments"."tenant_id" = $tenant and ${LIVE})`;

/** The live assignment for one exact target. */
const TARGET = `select "id" from "membership_import_assignments"
 where ("membership_import_assignments"."tenant_id" = $tenant
 and ("membership_import_assignments"."legal_entity_id" = $
 and "membership_import_assignments"."staff_user_id" = $actor
 and "membership_import_assignments"."capacity" = $capacity
 and "membership_import_assignments"."source_key" is not distinct from $::text
 and "membership_import_assignments"."sponsor_id" is not distinct from $::text
 and "membership_import_assignments"."revoked_at" is null
 and "membership_import_assignments"."valid_from" <= statement_timestamp()
 and "membership_import_assignments"."valid_until" > statement_timestamp())) limit $`;

/** Every live assignment of the staff member. */
const STAFF = `select "id", "legal_entity_id", "source_key", "sponsor_id"
 from "membership_import_assignments" where ${OWN}
 order by "membership_import_assignments"."id" limit $`;

/** Every live delegation of the reviewer. */
const DELEGATIONS = `select "membership_import_assignments"."id",
 "membership_import_assignments"."legal_entity_id",
 "membership_import_assignments"."source_key",
 "membership_import_assignments"."sponsor_id"
 from "membership_import_assignments"
 inner join "legal_entities"
 on ("legal_entities"."tenant_id" = "membership_import_assignments"."tenant_id"
 and "legal_entities"."id" = "membership_import_assignments"."legal_entity_id"
 and "legal_entities"."is_active" = $)
 where ${OWN} limit $`;

/** The assignments with every reservation they expose; a review also reads the row itself. */
const population = (row: string) => `select "membership_import_assignments"."id",
 "membership_import_assignments"."legal_entity_id",
 "membership_import_assignments"."source_key",
 "membership_import_assignments"."sponsor_id",${row}
 "membership_import_lists"."origin", "membership_import_lists"."submitted_by",
 "membership_import_rows"."contract_year_id", "membership_import_rows"."email_alias_key",
 "membership_import_rows"."member_user_id", "membership_import_rows"."identity_released_at",`;
const POPULATION_FROM = `"sponsor_contract_year_seats"."slot"
 from "membership_import_assignments"
 left join "membership_import_lists"
 on ("membership_import_lists"."tenant_id" = "membership_import_assignments"."tenant_id"
 and "membership_import_lists"."legal_entity_id" = "membership_import_assignments"."legal_entity_id"
 and ("membership_import_lists"."source_key" = "membership_import_assignments"."source_key"
 or "membership_import_lists"."sponsor_id" = "membership_import_assignments"."sponsor_id"))
 left join "membership_import_rows"
 on ("membership_import_rows"."tenant_id" = "membership_import_lists"."tenant_id"
 and "membership_import_rows"."list_id" = "membership_import_lists"."id")
 left join "sponsor_contract_year_seats"
 on ("sponsor_contract_year_seats"."tenant_id" = "membership_import_rows"."tenant_id"
 and "sponsor_contract_year_seats"."import_row_id" = "membership_import_rows"."id")
 where ${OWN}
 order by "membership_import_assignments"."id", "membership_import_rows"."id" limit $`;
const STAFF_POPULATION = `${population(' "membership_import_rows"."id",')} ${POPULATION_FROM}`;
const REVIEW_POPULATION = `${population(' "membership_import_lists"."id",')}
 "membership_import_rows"."id", ${POPULATION_FROM}`;

/** The receipt of a list counts only while the assignment it records is live. */
const RECEIPT = `"membership_import_receipts"."assignment_id" in (select "id"
 from "membership_import_assignments"
 where ("membership_import_assignments"."tenant_id" = $tenant
 and (${LIVE}
 and "membership_import_assignments"."legal_entity_id" = "membership_import_lists"."legal_entity_id"
 and ("membership_import_assignments"."source_key" = "membership_import_lists"."source_key"
 or "membership_import_assignments"."sponsor_id" = "membership_import_lists"."sponsor_id"))))`;
const STATE = `case when exists (select 1 from "membership_prior_paid_list_revisions"
 where ("membership_prior_paid_list_revisions"."tenant_id" = "membership_import_lists"."tenant_id"
 and "membership_prior_paid_list_revisions"."legal_entity_id" = "membership_import_lists"."legal_entity_id"
 and "membership_prior_paid_list_revisions"."list_id" = "membership_import_lists"."id"
 and "membership_prior_paid_list_revisions"."digest" = "membership_import_lists"."digest"
 and "membership_prior_paid_list_revisions"."revision" = $
 and "membership_prior_paid_list_revisions"."event_kind" = $))
 then 'revoked' else coalesce("membership_import_lists"."decision",'pending') end`;
const PLACE = `select "membership_import_lists"."id", "membership_import_lists"."legal_entity_id",
 "membership_import_lists"."origin", "membership_import_lists"."source_key",
 "membership_import_lists"."sponsor_id", "membership_import_lists"."contract_year_id",`;
const TIMES = `extract(epoch from "membership_import_lists"."submitted_at")*1000,
 extract(epoch from "membership_import_lists"."verified_at")*1000,`;
const anyOf = (count: number, target: string) => `(${new Array(count).fill(target).join(' or ')})`;

/** The history of the staff member, limited to this number of targets. */
const history = (targets: number) => `${PLACE} "membership_import_lists"."upload_position",
 "membership_import_lists"."upload_list_count", "membership_import_lists"."row_count",
 ${TIMES} "membership_import_receipts"."outcome",
 ${STATE}, "successor"."id" is not null
 from "membership_import_receipts"
 inner join "membership_import_lists"
 on ("membership_import_lists"."tenant_id" = "membership_import_receipts"."tenant_id"
 and "membership_import_lists"."legal_entity_id" = "membership_import_receipts"."legal_entity_id"
 and "membership_import_lists"."id" = "membership_import_receipts"."list_id")
 left join "membership_import_receipts" "successor"
 on ("successor"."tenant_id" = "membership_import_receipts"."tenant_id"
 and "successor"."previous_list_id" = "membership_import_receipts"."list_id")
 where ("membership_import_receipts"."tenant_id" = $tenant
 and ("membership_import_receipts"."actor_id" = $actor
 and "membership_import_receipts"."operation" = $
 and "membership_import_lists"."submitted_by" = $actor
 and "membership_import_lists"."origin" in ($, $)
 and "membership_import_lists"."canonicalization_version" = $
 and ${anyOf(
   targets,
   `("membership_import_lists"."legal_entity_id" = $
 and "membership_import_lists"."source_key" is not distinct from $::text
 and "membership_import_lists"."sponsor_id" is not distinct from $::text)`
 )}
 and ${RECEIPT}))
 order by "membership_import_lists"."submitted_at" desc,
 "membership_import_lists"."upload_key", "membership_import_lists"."upload_position" limit $`;

/** The lists the reviewer may decide, limited to this number of targets and to `which`. */
const items = (targets: number, which: string) => `${PLACE}
 "membership_import_lists"."template_version", "membership_import_lists"."row_count",
 ${TIMES} extract(epoch from "membership_import_lists"."decided_at")*1000,
 ${STATE}, "membership_import_receipts"."outcome", "membership_import_receipts"."reason_code",
 (row_number() over (order by "membership_import_lists"."decided_at" desc,
 case when "membership_import_lists"."decided_at" is null
 then "membership_import_lists"."submitted_at" end asc,
 "membership_import_lists"."id" asc))::int
 from "membership_import_lists"
 left join "membership_import_receipts"
 on ("membership_import_receipts"."tenant_id" = "membership_import_lists"."tenant_id"
 and "membership_import_receipts"."legal_entity_id" = "membership_import_lists"."legal_entity_id"
 and "membership_import_receipts"."list_id" = "membership_import_lists"."id"
 and "membership_import_receipts"."operation" = $
 and "membership_import_receipts"."actor_id" = $actor
 and ${RECEIPT})
 where ("membership_import_lists"."tenant_id" = $tenant
 and (("membership_import_lists"."submitted_by" <> $actor
 and "membership_import_lists"."verified_by" <> $actor
 and "membership_import_lists"."origin" in ($, $)
 and "membership_import_lists"."canonicalization_version" = $
 and "membership_import_lists"."template_version" = $
 and ${anyOf(
   targets,
   `("membership_import_lists"."legal_entity_id" = $
 and "membership_import_lists"."origin" = $
 and "membership_import_lists"."source_key" is not distinct from $::text
 and "membership_import_lists"."sponsor_id" is not distinct from $::text
 and "membership_import_lists"."contract_year_id" is not distinct from $::text)`
 )})
 and ${which}))`;
const one = (targets: number) => `${items(targets, '"membership_import_lists"."id" = $')} limit $`;
const queue = (
  targets: number
) => `(${items(targets, '"membership_import_lists"."decision" is null')}
 order by "membership_import_lists"."submitted_at" asc, "membership_import_lists"."id" asc limit $)
 union all (${items(targets, '"membership_import_lists"."decision" is not null')}
 order by "membership_import_lists"."decided_at" desc, "membership_import_lists"."id" asc limit $)`;

/** The fixture has three targets; a revocation in the matrix leaves two. */
export const REVIEWED: readonly string[] = [
  TARGET,
  STAFF,
  STAFF_POPULATION,
  history(3),
  history(2),
  DELEGATIONS,
  REVIEW_POPULATION,
  one(3),
  one(2),
  queue(3),
  queue(2),
];
