# Users domain

This package owns user administration and user settings commands. The
`./admin/resolve-tenant-classification` export confirms a user in the current tenant
under the caller's tenant authority. Confirmation requires a verified email address
and returns `EMAIL_NOT_PROVEN` when an account was found and the conditional update
changed no row.

`getAgentRenewals` in `./agent/get-users` filters the existing own-client read
under the same tenant authority. An agent needs a nonblank session branch that
matches both the member and the effective active direct subscription. The known
exclusive end must be after the read instant and before the start of the Skopje
civil day 14 days from today. Both the home count and its destination use this
read. Optional search keeps the existing client name and email behavior.

`./admin/pilot-roles` implements grant, revoke and receipt reconciliation for the
WP-10 pilot role action. The action supplies the authenticated actor, Better Auth
session ID and tenant authority. Keep the same operation key for any retry of
the same request. The database command verifies the live session, role, binding
and operator delegation and writes the receipt with the role change.

`searchAssignableStaff(tx, { authority, search, afterId })` returns staff
options for admin claim detail using the caller's verified admin session and
restricted transaction. It searches name and email within that tenant's
`staff` role, returning up to 25 rows ordered by ID. A continuation uses the
last emitted ID. The list projects only ID, name and email. Assignment
eligibility is checked again by the existing assignment command on submission.

The public `./admin/rbac` export includes
`grantUserRoleCore({ session, authority, userId, role, branchId? })` and
`revokeUserRoleCore({ session, authority, userId, role, branchId? })`.
Both commands take one request argument. The previous optional audit logger
argument is replaced by audit persistence owned by the role transaction.

A successful grant writes `user.role_granted` after the primary role and
assignment have persisted. A successful revoke writes `user.role_revoked`
after the scoped assignment is deleted and any primary role fallback is
applied. A role that stands only on the locked account, without an assignment
row, is revoked the same way when its role and branch match the request exactly;
`member` is no such role. `admin/role-audit.ts` inserts exactly one event in that same
transaction. The tenant comes from the verified authority, the actor ID and
role come from the session, and the target is the user ID. Metadata contains
the normalized assigned or revoked role and its effective branch. A
tenant-wide assignment records a null branch. Revocation records the
revoked role's branch.

An audit insert error or an unexpected returned row count rejects the
transaction and rolls back the role and assignment writes. The existing
web action wrapper handles that rejection through its failure response.
Rejected grants, missing assignments, branch conflicts and denied targets
produce no successful role-change event.

The role writer inventory is `admin/roles.ts` for the locked grant and revoke
transactions and `admin/role-audit.ts` for their audit insert.
`roles.test.ts`, `roles.revoke.test.ts` and `roles.authorization.test.ts`
cover authoritative metadata, scope, denial and audit failure.
`roles-audit.postgres.test.ts` uses the test-owned
`__tests__/role-audit.pg-fixture.ts` to exercise the actual commands and
transaction rollback on disposable PG16 with a restricted runtime role and
forced tenant RLS. That fixture uses a minimal schema for the columns touched
by these commands. The ordinary database lanes retain journal and runtime
grant coverage. `roles-account-only.postgres.test.ts` covers the removal of a
role without an assignment row, its refusals and its race on the same fixture.
