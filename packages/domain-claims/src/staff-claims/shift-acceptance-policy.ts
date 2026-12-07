import type { TenantAuthority } from "@interdomestik/database/tenant-authority";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  isAssignedStaff,
  readShiftStaff,
  sameBranch,
  type BranchScope,
  type ShiftStaff,
} from "./shift-handover-scope";

const acceptRequest = z.strictObject({
  itemId: z.string().trim().min(1).max(128),
  expectedRevision: z.int().nonnegative(),
  requestId: z.string().trim().min(1).max(128),
});
type AcceptRequest = z.output<typeof acceptRequest>;
type AcceptPlan = { item: "accepted"; handover: "pending" | "accepted" };
type AcceptContext = Readonly<{
  actorActive: boolean;
  assignment: ShiftStaff;
  item: BranchScope & {
    id: string;
    ownerId: string;
    receivingShiftId: string;
    revision: number;
    state: "pending" | "accepted";
  };
  pendingCount: number;
  receipt?: { actorId: string; request: AcceptRequest; plan: AcceptPlan };
}>;
type AcceptDecision =
  | { ok: false; code: "invalid" | "not_found" | "conflict" }
  | { ok: true; decision: "accept"; request: AcceptRequest; plan: AcceptPlan }
  | { ok: true; decision: "replay"; receipt: AcceptPlan };

export function decideShiftAcceptance(
  authority: TenantAuthority | null,
  input: unknown,
  context: AcceptContext,
): AcceptDecision {
  const actor = readShiftStaff(authority, context.actorActive);
  if (!actor) return { ok: false, code: "not_found" };
  const parsed = acceptRequest.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const request = parsed.data;
  const { item, assignment, pendingCount, receipt } = context;
  if (
    item.id !== request.itemId ||
    item.ownerId !== actor.userId ||
    !item.receivingShiftId ||
    !sameBranch(item, actor) ||
    !isAssignedStaff(assignment, item, actor.userId, item.receivingShiftId)
  ) {
    return { ok: false, code: "not_found" };
  }
  if (
    item.state === "accepted" &&
    receipt?.actorId === actor.userId &&
    isDeepStrictEqual(receipt.request, request)
  ) {
    return { ok: true, decision: "replay", receipt: receipt.plan };
  }
  if (
    item.state !== "pending" ||
    item.revision !== request.expectedRevision ||
    !Number.isSafeInteger(pendingCount) ||
    pendingCount < 1
  ) {
    return { ok: false, code: "conflict" };
  }
  return {
    ok: true,
    decision: "accept",
    request,
    plan: {
      item: "accepted",
      handover: pendingCount === 1 ? "accepted" : "pending",
    },
  };
}
