# MODULE — `packages/domain-leads`

Created on 2026-11-22 for the R-37 role-check fix, because R-19 requires this file before the package's public API changes (the new `./list` export). It records only what that change verified in the code; the package's other commands are listed from their exports and writes and were **not reviewed** here. A full module contract is open work.

## Responsibility

The member-lead lifecycle: capture (`create`), payment attempts (`payment`), conversion into a member (`convert`) and the member-email conflict check (`member-email-conflict`). Since this change it also decides **who sees which member leads** (`list`), the rule R-16 places with the table's owner.

## Public API

`./activation-invite-outcome` owns the converted-lead and successful-payment locks for the initial
activation invite, and reserves the outcome in that transaction. It also exposes reservation and
hold checks for the operator resend transaction. Callers supply the canonical outcome ID and retain
their existing role and branch admission. The commands keep the conversion and resend checks in the
caller's tenant transaction or in the transaction opened with the supplied tenant authority.

`package.json` exports `.`, `./create`, `./payment`, `./list`, `./convert`, `./member-email-conflict`, `./agent-status` and `./sales-admission`. From `./list`:

- `listVisibleMemberLeads(actor, authority, input)`: the member leads the actor may see, newest first, at most 100, with their payment attempts. It returns `{ ok: true, leads }` or `{ ok: false, code }`, where `code` is `FORBIDDEN`, `FORBIDDEN_NO_BRANCH` or `VALIDATION_ERROR`.
- `memberLeadListRefusal(actor, authority)`: the same refusal, decided before any input is parsed, or `null`.
- `listMemberLeadsSchema`: the strict input (`status`, `branchId`, `search`). An unknown key, such as an identity or a tenant, is a validation error.

## Sales admission (WP-10 closed pilot)

Lead commands use the tenant authority supplied by the caller. `startPayment` takes the tenant's `new_sales` share lock in the transaction that marks payment pending and writes the attempt. `updateScopedAgentLeadStatus` applies the same check in the agent-scoped write transaction when the requested status is `converted`. Both commands throw `SalesClosedError` when admission is closed.

For cash, `startPayment` requires session authority for the same agent and branch used in the lead scope. It records `lead.cash_attempt_created` in `audit_log` with the tenant and maker from the authority and an event ID bound to the payment attempt. The audit record, payment attempt and lead status are written in one transaction. A status-only request for `payment_pending` and a payment request with method `card` are refused. Historical attempts created without the audit record have no maker proof.

WP-07 criterion 07.07 requires a frozen sale, its linked cash attempt and the maker audit to commit together. New attempts require an immutable sale link matching their tenant and lead. Historical attempts retain their null links. The accepted-offer payment path and linked approval and conversion are required before the migration can ship. Company and card sales remain open in 07.07.

`@interdomestik/domain-leads/sales-admission` exports `assertLeadSalesOpen` for cash approval and resubmission to check admission in their own tenant transactions. The check takes the same share lock and records a failed switch read before throwing `SalesClosedError`.

`convertLeadToMember` requires an admission alongside the lead ID and optional plan. Under the lead lock, `{ kind: 'check' }` requires open sales. `{ kind: 'verified_cash', attemptId }` requires a paid lead and a succeeded, verified cash attempt for that lead in the same tenant. This second path completes a sale admitted before a stop. A cash membership ends at the Skopje midnight before its anniversary; a provider sale keeps the clock time. The result carries `lastCoveredDay` of the stored row, and the approval screen names it in the confirmation. A repeated approval converts nothing and reads the day again through `readConvertedLastCoveredDay`. That read is proven under the restricted role by `packages/database/test/converted-lead-last-day-restricted-rls.test.ts` (`test:rls`). When it fails, the approval stands and the approval screen says that the day could not be read.

## Dormant cash verifier (F14 C2a)

The internal cash verification policy plans a decision for a first pending cash attempt. It binds the original C1 maker proof and verified finance checker to the same tenant and attempt. Approval requires open sales. Fresh decisions carry the exact compare-and-set preimage and audit data for a single transaction. Replay requires the original checker, request, and recorded committed version. The pilot trusts the application runtime credential as the writer of C1 evidence; the proof is not a separate database-enforced issuer. The policy has no route or live caller.

## Owned tables

Written by this package (counted from its `insert` and `update` calls, not reviewed): `member_leads` and `lead_payment_attempts`. Conversion also writes `user`, `subscriptions`, `membership_cards` and `audit_log` rows. Which package owns those is not settled here.

## Invariants

- **Lead visibility comes only from the authority's principal, bound to the actor.** The actor is the session's user; a principal with another id, role or branch is refused with `FORBIDDEN`.
  - An agent sees its own leads.
  - A branch manager sees its branch. Without a branch it is refused with `FORBIDDEN_NO_BRANCH`.
  - `admin`, `tenant_admin` and `super_admin` see the tenant, and may narrow to one branch.
  - Every other role, and a principal without a role, is refused with `FORBIDDEN`.
  - The rule is enforced in code (`src/list.ts`). It is proven on a real database by `packages/database/test/member-leads-list-restricted-rls.test.ts` (`test:rls`).
- The tenant comes from the authority, and the read runs in one `withTenantAuthority` transaction under the `member_leads` row policy.

## Tests to run

- Unit, through the action: `apps/web/src/actions/leads/dashboard.test.ts`.
- Restricted role on a real database: `pnpm db:rls:test`.
- Package unit tests: `pnpm --filter @interdomestik/domain-leads test:unit`.

## Cash decisions

`./cash-decision` projects the opaque six-digit PostgreSQL version and owns
the session-authorized cash decision. Every operator, including a super admin,
must have session authority with matching home and access tenants. Other
purposes and cross-tenant grants fail with `FORBIDDEN` before any query.
The internal `cash-decision-state.ts` validates the request and decides whether a
locked attempt can change, is already settled, or must return a conflict. The
command checks the actor and any prior receipt before making that decision.
Lock new sales for candidate approval,
then the cash attempt and its lead, then the assigned agent for needs-info.
The audit receipt binds the key to the actor, exact note and displayed version.
Replays check current access before returning the current state and reading the
outcome for the original receipt. A fresh needs-info or rejection receipt
reserves its email in the decision transaction when cash mail is enabled.
Only the winning reservation grants a process-local dispatch handle bound to
the decision authority and assigned agent. The mailbox read checks the current
assignment and verified agent in the transaction that authorizes dispatch,
and renders with the stored recipient locale. `prepareCashMail` returns the
delivery and lease after commit. `finishCashMailOutcome` uses the same authority
and reads back a failed or missing finish in a separate transaction. It returns
only an incident classification when read-back fails. Verified conversion remains
independently retryable.
