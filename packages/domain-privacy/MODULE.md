# Privacy domain

`@interdomestik/domain-privacy` owns the stored legal acceptance contract.

## Stored acceptance

The global `legal_document_versions` registry binds each kind, version and
locale to a digest of the displayed text. Migrations publish immutable versions.
The tenant-scoped `legal_acceptances` table records the member's acceptance
of terms or acknowledgment of the privacy notice with a database timestamp.

The domain exposes `getAcceptanceState`, `acceptLegalDocuments` and
`listMembersWithoutAcceptance`. The web layer resolves session authority,
enforces admission at member entry points and renders the submitted locale and
current document versions for digest verification. The command binds the actor and tenant
from session authority and stores acceptance and audit evidence in one
transaction. Only a tenant admin can list members without current acceptance
in that tenant.

The gated raw session roles are `member` and `user`. Both current documents
must be approved in production. Runtime acceptance rows are append-only.
Actor and access-tenant settings are transaction-local and bound by the
application to the minted session authority.

Before accepting, a member can still open documents of an own case by direct link
and mark own notifications as read (`deferred_13a2` in the entry list). The change
that closes the two document routes waits for a review of their tenant-guard pins.
`account-creation-paths.test.ts`
lists every place that creates an account, and
`account-paths-acceptance.rls.test.ts` proves the refusal and the stored acceptance
for the office, import, company list, agent and lead paths.

## Requests about personal data

The procedure is `docs/runbooks/privacy-rights-requests.md`. It is a rehearsal text and is never
used for a real person; its banner names the known limits, and one tested database command replaces
it before the pilot starts (`docs/pilot-entry-criteria.md`). Its statements run in
`privacy-rights-procedure.rls.test.ts`, and its register of tables and buckets is
compared with the schema in `privacy-personal-data-register.test.ts`.

Migration `0130` starts the command that takes the place of these statements. Its
relations, `privacy_requests`, `privacy_request_cases`, `privacy_scope_rows`,
`privacy_map` and `privacy_map_links`, belong to this domain; `packages/database/MODULE.md`
describes them. The review lists candidate files named only by another account’s run with the holder outside the scope. The data protection officer checks every table listed under `not_read` and records explicit role findings before any later step uses the scope.
