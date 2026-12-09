-- R-37 / Lead24 #112.6: explicit new record of a case authority after an explicit revocation.
-- Owner decision: a NEW authority of the same (tenant, claim, kind) becomes a new row only once
-- the earlier authority carries revoked_at. A revoked or expired row is never updated back to
-- active, and expiry alone does not free the slot: an expired-but-not-revoked authority still
-- blocks a new record until the authorised actor revokes it explicitly.
-- The full unique index becomes a partial one of the SAME NAME, so the existing unique-violation
-- mapping to the `conflict` answer is unchanged. claim_authorities_correlation_uq (all history),
-- every row, the guards, the policies and the runtime privileges stay as they are. No column,
-- privilege or function changes.
-- Rollback is a forward correction: once a replacement row exists the old full index cannot be
-- rebuilt over the retained history, so the correction stops the writer creating replacements
-- and keeps every audit row; it never deletes history to restore the old index.
-- The TS schema module is protected by the tenant guard, so it keeps the full index and
-- meta/0123_snapshot.json deliberately declares the full index too; the declared-versus-built
-- difference is a reviewed drift pinned in test/journal-schema-parity.support.ts.
DROP INDEX "claim_authorities_claim_kind_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "claim_authorities_claim_kind_uq" ON "claim_authorities" USING btree ("tenant_id","claim_id","kind") WHERE "claim_authorities"."revoked_at" is null;
