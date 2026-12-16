# A1 protected staging reset

Both checked-in dispatchers stop at HOLD. The owner must approve the exact reset
run and the protected environment reviewer must approve that same run. The
provider and control store must qualify before either job can receive a lease.

## Operator procedure

1. Refresh the private export, physical ledger, dependency closure and row
   disposition. Verify the raw export hash separately from the canonical catalog
   seal. Drill backup and isolated restore, including roles, ACLs, Auth, storage
   metadata and versioned object bytes. Keep raw rows and fingerprint keys private.
2. Pin the target primary's TLS CA and host, database OID, system identifier and
   timeline. Name the executor, independent reader, provisioner and operator.
   Qualify the reader with inherited `pg_read_all_data` (`SET FALSE, ADMIN FALSE`)
   and `BYPASSRLS`. Prove the lease permits connections only to the approved database,
   and prove visibility across FORCE RLS and sequence state, including SELECT on
   replayed restricted tables such as `membership_bank_accounts`. Prove write and
   executor-role assumption are denied. Prove the executor's exact routine ADMIN
   and temporary SET authority.
3. Establish provider exclusion for direct and pooled clients, release traffic,
   workers, role changes, storage and external deliveries. The control authority
   must validate GitHub identity and the protected approval live.
4. Reserve using a strongly consistent conditional write outside staging and
   every reset and restore set. Atomically retain the target interlock, consumed
   approval and run, and provider admission ID. Keep the consumption records
   through restore and reservation closure. Require compare-and-set on the active
   reservation, generation and version for subsequent transitions.
5. Admit one executor after a positive reservation receipt. Register provider
   admission, PID, backend start and XID before either lock. Verify the sealed
   pre-state under lock. Record the post-state seal and COMMITTING durably before
   sending COMMIT once. Retain HOLD and revoke the executor lease after any outcome.
6. Reconcile with separate approval. Retire the executor before checking the
   durable registration and authoritative issuance history. Require revocation
   and backend exit. Read back a definitive XID status and the corresponding
   complete seal. If the XID was never recorded, require positive proof of no
   issuance or proof that all issued paths were revoked and exited, plus the
   approved pre-state. Revoke the reader and confirm exit before publication.
7. Only COMMITTED_VERIFIED_HOLD permits separately approved PR2 recovery. Keep
   the fence through recovery and fenced verification. A verified rollback allows
   the owner to close the reservation. A subsequent run needs fresh seals and
   approval. Restore and reopening require separate owner decisions.

## Control service contract

The authenticated TLS authority implements the `/v1/reset` reservation,
transition, executor and reader lease, revocation, reconciliation and publication
operations called by the client. A successful transition acknowledges the next
version and the active fence. A credential lease binds the approved role and the
updated reservation version. A lost response leaves the attempt consumed. The
reader path uses the exact durable registration after retiring execution,
including any registration whose acknowledgment was lost.

The readback publication binds the reset tuple, evidence digest and both exit
receipts. The authority must expose that same record to PR2's live recovery
admission and atomically check its active fence before issuing a provisioner
lease. Timeouts, expiry, inconsistent receipts, indeterminate XID status, failed
readback and a restored target retain HOLD.

Qualify on the pinned PostgreSQL 17.12 Linux amd64 fixture using
`bash scripts/ci/staging-db-reset-pg17.sh`. The fixture uses a local TLS CA and
generated logins. Offline contracts exercise the authority client with simulated
faults. The lead records PG17.12 results, provider drills, protected approval
settings, successor S2 evidence and final-head review separately.
