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

Lead commands use the tenant authority supplied by the caller. The sale port checks `new_sales` inside the payment transaction before recording a fresh sale. `updateScopedAgentLeadStatus` checks it in the agent-scoped write transaction when the requested status is `converted`.

For cash, `startPayment` takes a lead ID and the accepted plan version, terms version, rate, MKD minor amount, cash channel, operation key and the accepted `collectionCurrency` (`EUR` or `MKD`). It requires session authority for the same agent and branch used in the lead scope. The sale port validates the accepted quote and freezes the sale. The linked attempt takes its amount and currency from the frozen sale through `leadCash` of membership billing: the euro list price under the law `XK`, the denar amount under `MK`. Any other law, a missing amount or another currency gives no cash. The accepted currency is an expectation only: if it differs from that pair, the answer is `stale_offer` and the fresh sale and charge roll back. An amount above the integer range of the attempt gives no cash either: the offer names no collection currency, and a submitted one is a `stale_offer`. The lead status, linked attempt and `lead.cash_attempt_created` maker audit commit with the sale. An identical replay returns the original attempt, even after the rate or the law of the entity changes. A retry with another accepted currency, or one that meets a stored attempt with other money than its sale, is a `conflict`. A status-only request for `payment_pending` and a card request are refused. Older attempts created without the audit record have no maker proof.

WP-07 criterion 07.07 requires an immutable sale link on new attempts matching their tenant and lead. The trigger of migration 0136 also refuses every new approval, by any role, unless it can lock the live individual cash sale of the same tenant and lead whose own cash pair is the amount and currency of the attempt; the lock keeps a void and an approval apart. The runtime role has no UPDATE right on `id`, `tenant_id` or `lead_id` of an attempt, only SELECT and INSERT. Only the owner of the table can insert an attempt without a sale (seeds, fixtures, rows from before the link). Such an attempt can be read, rejected, returned for information and erased; it is never approved, resubmitted or converted. Company and card sales remain open in 07.07. This path writes no office receipt and no custody: WP-08 must settle the agent's euros against the MKD charge before real agent cash sales open.

`@interdomestik/domain-leads/sales-admission` exports `assertLeadSalesOpen` for cash approval and resubmission to check admission in their own tenant transactions. The check takes the same share lock and records a failed switch read before throwing `SalesClosedError`.

`convertLeadToMember` requires an admission alongside the lead ID. `{ kind: 'check' }` checks the sales switch and refuses fulfillment without verified payment. A manually set `converted` status gives no entitlement. `{ kind: 'verified_cash', attemptId }` uses cash operator scope and requires a paid lead and a succeeded cash attempt with a stored verifier and verification time. Both approval and fulfillment lock the same live sale of the lead and tenant and check the attempt amount and currency against it. The subscription takes its plan and tier from the sale and uses a sale-derived ID, which also identifies the frozen price in the sale. The lead lock and subscription primary key limit fulfillment to one entitlement per sale.

An attempt without a sale is refused before its state is considered, so a repeated approval of an older unlinked attempt is a conflict as well. A sale voided after its approval leaves the attempt and the lead as they are; the conversion then refuses. Verified fulfillment can finish after a stop. A cash membership ends at the Skopje midnight before its anniversary. The result carries `lastCoveredDay` of the stored row. A repeated approval converts nothing and reads the day again through `readConvertedLastCoveredDay`, covered by `packages/database/test/converted-lead-last-day-restricted-rls.test.ts`.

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
