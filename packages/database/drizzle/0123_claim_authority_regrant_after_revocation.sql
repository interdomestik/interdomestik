-- R-37 / Lead24 #112.6: explicit re-grant of a case authority after an explicit revocation.
-- Owner decision: a NEW grant of the same (tenant, claim, kind) is recorded as a new row only
-- once the earlier authority carries revoked_at. A revoked or expired row is never updated back
-- to active, and expiry alone does not release the slot: an expired-but-not-revoked authority
-- still blocks a new grant until the authorised actor revokes it explicitly.
-- The full unique index becomes a partial one of the SAME NAME, so the existing unique-violation
-- mapping to the `conflict` answer is unchanged. claim_authorities_correlation_uq (all history),
-- every row, the guards, the policies and the runtime grants stay as they are. No column, grant
-- or function changes.
-- Rollback is a forward correction: once a replacement row exists the old full index cannot be
-- rebuilt over the retained history, so the correction stops the writer creating replacements
-- and keeps every audit row; it never deletes history to restore the old index.
DROP INDEX "claim_authorities_claim_kind_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "claim_authorities_claim_kind_uq" ON "claim_authorities" USING btree ("tenant_id","claim_id","kind") WHERE "claim_authorities"."revoked_at" is null;
