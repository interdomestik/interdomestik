# Module contract for domain communications

## WP-11 outcome store

`./auth-delivery` runs one credential email with a tenant, subject, operation and outcome binding. Only its outcome store runs the restricted transaction. It resolves the stored recipient locale, saves the dispatch authorization before calling one provider, and reads a lost finish back by ID. It records no additional audit row from this capability. An uncertain result holds the delivery for review.

The notification delivery export owns reservation, authorization, completion and safe projection of outcome records. Migration 0133 enforces uniqueness on the pair of required tenant and delivery IDs. Only the winning reservation may authorize one provider call, after commit. Claim delivery records keep their original keys and may repeat only after proven non-send.

Claim deliveries store `dispatch_authorized` in `last_error_code` in the same committed write as the transport. The failed list and redrive exclude uncertainty, and the unconfirmed list shows expired authorized leases and failed rows held for reconciliation.

Before 0133 and before any application rollback, close and drain dispatch, the failed-delivery list and count, and redrive. Reopen only after every active reader and writer uses the marker-aware code. After rollback, keep redrive closed until rows carrying `dispatch_authorized`, `acceptance_unknown`, or `finish_missing` have also been reconciled. See the [0133 runtime runbook](../database/runtime-grants-continuation.md).

Cash decisions reserve their email outcomes in the decision transaction and render with the recipient's stored locale. Needs-info uses the restricted payment notice catalogue. Rejection mail requires its existing inbox write to succeed. A failed prerequisite is recorded as `preparation_failed` on the email outcome. The shared finish writes one system audit in the caller's transaction when it stores a failed, skipped or unconfirmed outcome. Clock projections are read-only. The first stored `schedule_expired` or `finish_missing` end uses the same audit path.

Migration 0133 permits email rows for `password_reset`, `sign_in_code` and `activation`. Verification email needs its own kind in a later migration. Public reset and sign-in code mail use the store in their existing deferred tasks. The two recovery sends use the validated action locale and complete before their action replies. Abandoned reservations and expired dispatch leases both appear in the Unconfirmed view as `finish_missing`.

If two requests for one mailbox generate the same sign-in code and the second starts and deletes between the first request's expiry calculation and insert, the second mail can show as sent after the stored code expires by less than the time between the two starts, and sign-in rejects the code.

A deferred reset task that runs about an hour late can send a link after the stored token expires because its delivery window starts in the callback, so the delivery shows as sent and password reset rejects the link.

A difference above five seconds between the database and application clocks, a stall after provider entry, or a stall that uses up the lease before provider entry can leave a row dispatching, which the administrator's Unconfirmed list shows after two minutes as `finish_missing`, with `finish_write_failed` logged on a refused finish and `finish_read_failed` only if readback throws.

The package handles messages, notifications, and email and Web Push delivery.

## WP-11 preparation

The internal `src/claim-mail/catalogues` directory defines the copy keys and requires text in all five locales for each key. It provides the copy for localized claim emails rendered from supplied facts. Restricted member messages use generic copy. Staff messages use a claim number, a catalogue category and a link.

`./email` exposes `sendEmailOutcome` and `./push` exposes `sendPushOutcome` for the delivery record. Each call targets one named provider and returns a typed outcome within the caller's timeout with a sanitized error code on failure. Email accepts an optional absolute deadline and a clock on the same millisecond scale, defaulting to `Date.now`. It caps the timer by the remaining time and refuses provider entry at or after the deadline. `./email` also exports `configuredEmailTransports`.

`./email` exposes `isExactEmailRecipient` for sponsor roster admission and delivery. It requires a local part and a domain with at least one character other than a dot. The supplied string must match the single parsed recipient and the SMTP envelope address exactly.

`src/email-transport.ts` owns transport configuration and the single-transport email outcome path.

`configuredEmailTransports()` lists only a validated loopback SMTP catcher in automated mode, or an empty list if none is available. The sponsor adapter uses an empty list for non-activation mail in automated mode even when a catcher is configured. `sendEmailOutcome` with `automatedCatcher: false` returns `email_unconfigured` for an eligible recipient in that mode before creating an SMTP client. Outside automated mode, SMTP and Resend selection is independent of the catcher option.

`src/email.ts` owns provider selection and fallback for `sendEmail`. `src/email-delivery.ts` checks Resend availability, initializes its client, and returns the result when no provider is configured.

`src/engagement-email.ts` binds engagement templates to the shared sender. Callers continue to use the senders exported by `./email`. The email unit lane covers provider delivery. These mails are English only and unsent: the routes that reach them answer 410. The second engagement path (an Inngest sequence and a seasonal campaign with their own ledger) was removed in WP-14.

`sendEmail` accepts an optional synchronous `canDispatch` check. Each SMTP or Resend handoff, including fallback, checks it immediately before invoking the provider. A refused handoff returns `email_dispatch_blocked`.

`./notification-deliveries` owns transactional enqueue, failed delivery listing, and re-drive for `notification_deliveries` (declared in `packages/database/src/schema/notification-deliveries.ts`). `./notification-deliveries/worker` exposes lease operations and rendering to `@interdomestik/domain-claims/claims/notification-delivery-runner`, which runs scheduled and targeted dispatch. The consumer claims one row at a time under a lease and records its transport before calling a provider.

The delivery module re-exports the database proof codes and predicate for delivery readers. Explicit codes outside the proof list remain unconfirmed. The claim runner validates provider outcomes before storing a result.

Claim producers write deterministic inbox rows and queue eligible email and push deliveries in the same transaction as the claim event or message. Restricted inbox rows record the preview restriction. Domain claims selects staff recipients at enqueue and re-applies the same selection before delivery. `enqueueInformationRequestCreatedNotification`, `enqueueInformationRequestAnsweredNotification` and `enqueueClaimAssignedNotification` write deterministic in-app rows only, in the caller's transaction. The request notice goes to a member the caller has already locked in the claim tenant; the assignment notice is keyed by the assignment's audit row id. An answer whose assignee is missing, outside the tenant or no longer staff writes a `notification.unrouted` audit row instead.

Staff-only inbox notices are defined in `src/notifications/audience.ts`: the types in `STAFF_ONLY_NOTIFICATION_TYPES`, plus `sla_warning` rows whose link starts with `STAFF_NOTICE_URL_PREFIX` (rows of the removed seasonal campaign also have `sla_warning`, for members and agents, with a `/dashboard` link). Their writers name their type or link through that module, and `notifyClaimAssigned` refuses a recipient without a staff-side role. `./notifications/get` returns staff-only notices, and `./notifications/mark-read` acknowledges them, only while the reader's current role, the request authority's principal, is staff-side by `isStaffOrHigher`. Both run under that authority (`withTenantAuthority`) and refuse one whose principal is not the session user (`src/notifications/inbox-owner.ts`). An account that loses its staff role keeps its rows but no longer sees or changes them. Member-claim notices follow the same rule for the agent role: `inboxAudienceCondition` hides rows whose type is in `MEMBER_CLAIM_NOTIFICATION_TYPES`, or whose link starts with `MEMBER_CLAIM_URL_PREFIX` or `DASHBOARD_CLAIM_URL_PREFIX` (which covers the shared `new_message`), from a reader whose current role is `agent`, for the list, the unread count, and single and bulk acknowledgement, because attribution never grants claim access (owner R-37, 2026-12-08). Members keep their own claim notices. This is a reader-side classification, not a writer contract: the claim writers use literal types and links, so a new claim-bearing notice type or link must be added to these constants.

`./messages/store` handles idempotent message insertion for `@interdomestik/domain-claims/claims/send-message`. That command locks the claim, records the message and its qualifying public response effects in one transaction, and returns the new delivery IDs for post-commit dispatch.

Claim message reads and receipts refuse an agent role before accessing claims or messages. An active client attribution does not grant message access.

`./messages/select` shares the message and sender projection for reads and command results. It scopes the query to the supplied tenant and applies the caller's operation-specific predicate within the existing transaction.

`./recipient-locale` resolves the stored locale and applies the tenant default. Its preference writer binds the authenticated user to the session authority principal and writes within the authority when it covers the same profile tenant. A session outside that tenant receives a distinct scope-unavailable outcome. `./tenant-locale` exports the tenant default rule.

The expiry notice worker uses `captureVerifiedRecipientInTx` at claim and `authorizeVerifiedRecipientInTx` at dispatch. Both take the caller's read-committed tenant transaction and a live, principal-less scheduled-work authority that matches both tenant settings. After the tenant gate and billing's aggregate lock, they share-lock the current member account, then the exact locale preference. The verified mailbox and supported stored locale are required. The process-local handle binds the tenant, member, lease and both row versions. The worker uses it after claim commit and keeps recipient data out of delivery records. Recipient refusals expose only fixed codes.

The single-provider email outcome path logs only the classified failure code at its SMTP, Resend and outer error boundaries. Sponsor work supplies one monotonic handoff deadline and a final scope check. SMTP and Resend check both at provider entry after setup.

`src/recipient-allow-list.ts` adds the recipient policy to `selectEmailRecipients`, the one recipient filter every application send path uses. A hosted (Vercel) runtime is keyed on `INTERDOMESTIK_DEPLOY_ENV`, set in each Vercel project's settings: `production` sends as before; `staging` sends only to mailboxes `EMAIL_RECIPIENT_ALLOWLIST` names (ASCII dot-atom, case-insensitive) or to their exact domain, and an empty or invalid list refuses every recipient; an unset or unknown value refuses every send. Off Vercel, `staging` is gated the same way, other unrecognised values refuse every send, and unset, `local`, `development` and `production` are unchanged, so local development keeps its loopback catcher. Where the policy is not open, `.invalid` stays refused even through the automated catcher. A refused send ends as `email_suppressed` and logs only its reason (`deploy_env_unknown`, `allowlist_empty` or `recipient_not_allowlisted`), never the address. Claim deliveries pre-check it and record `skipped`; the expiry worker has no pre-check and records such a refusal as a terminal, non-retryable failure with `email_suppressed`.

`src/pilot-recipient-limit.ts` adds a stricter limit for mail that carries `recipientLimit: 'pilot_test'`. Outside production such a mail goes to one bare address from `pilot-test+m0001@interdomestik.com` to `pilot-test+m1400@interdomestik.com`, compared exactly, or to nobody. `sendEmailOutcome`, `sendEmail` and `sendViaResend` all apply it, before the policy above, which still applies. Only `INTERDOMESTIK_DEPLOY_ENV=production` lifts it, never in an automated run or a Vercel preview. A refusal ends as `email_suppressed` with the reason `not_pilot_test_address`. Mail without the mark is unchanged.

`src/closed-office-mail-contract.ts` specifies dormant office-only recipient admission and content-free skipped receipts. It reads an opaque authority and accepts a supplied recipient snapshot. It has no runtime callers or package export. The synthetic tests simulate dispatch and receipt recording without reaching a provider or database.

## Membership renewal notice

`./membership-renewal-mail` exposes `renderMembershipRenewalMail` for the 30-day renewal notice (WP-14), a service message. It renders pure content with no side effects: no database, provider, network or clock access, and it sends nothing. The caller supplies `locale` (`sq`, `en`, `mk`, `sr` or `de`; Serbian is in Latin script, like the sponsor copy), `endDate` (already formatted for the recipient's locale), `renewUrl` and `supportEmail`. It returns `{ subject, html, text }` and uses the shared sponsor-mail layout, without a first name. Recipient resolution, tenant gating and delivery stay with the expiry notice worker.

## Member invitation

`./member-invitation-mail` exposes `renderMemberInvitationMail` (`sq` and `mk`), which renders the invitation to activate an imported member's account. It sends nothing and has no runtime caller yet. The caller supplies the name, the activation link, the formatted link expiry, the privacy link and the support address. The wording is a draft for the lawyer. The result carries `recipientLimit: 'pilot_test'`; pass it to the sender whole.

## Office-to-agent contact notices

`./notification-deliveries` exposes `enqueueOfficeAgentContactNotification` for the caller-owned tenant transaction. The two notice kinds use fixed localized copy and static workspace links. They carry no member or case details, with independent notice IDs linked to the originating request. The strict inbox write throws unless it creates exactly the expected notice and preview flag. Claim writers retain their idempotent conflict handling.

The same linked request audience applies to inbox reads and single or bulk acknowledgements. The badge derives from those reads. Eligible sessions open the request RLS principal context. The audience requires the matching notice kind, workspace link, and visible request for the same tenant, plus the linked agent or terminal office outcome. A stale/revoked attribution or loss of office authorization hides the notice and also refuses acknowledgement by a previously collected ID.

## Payment verification

`./payment-notice` writes the localized payment inbox row and explicit preview
restriction on the caller's tenant transaction. Both inserts must return their
expected ID. The email template contains only restricted copy. The caller
rechecks the assignment and mailbox after commit before sending it.
Both `enqueuePaymentNotice` and `paymentMail` take a `PaymentCopy` catalogue
as their last argument and select the recipient's stored locale in the supplied
transaction. The web application supplies the fixed `notifications.paymentNeedsInfo`
title and content for every supported locale.

`./server-error` exports `safeErrorClass` for the upload and document diagnostics.
It returns a fixed error name and, when recognized, a SQLSTATE, a Node network
code or a numeric HTTP error status. It reads data properties without invoking
getters and never includes error content or nested causes.
