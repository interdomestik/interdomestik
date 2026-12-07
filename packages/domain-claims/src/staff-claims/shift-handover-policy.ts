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

const id = z.string().trim().min(1).max(128);
const deadline = z.iso
  .datetime({ offset: true })
  .refine((value) => Number.isFinite(Date.parse(value)))
  .transform((value) => new Date(value).toISOString());
const handoverItem = z.strictObject({
  caseId: id,
  ownerId: id,
  nextStep: z.string().trim().min(1).max(500),
  dueAt: deadline,
  urgent: z.boolean().optional(),
});
const closeRequest = z.strictObject({
  shiftId: id,
  expectedRevision: z.int().nonnegative(),
  requestId: id,
  items: z
    .array(handoverItem)
    .max(100)
    .refine(
      (items) =>
        new Set(items.map((item) => item.caseId)).size === items.length,
    ),
});

type CloseRequest = z.output<typeof closeRequest>;
type Alert = {
  itemIndex: number;
  recipientId: string;
  dueAt: string;
  severity: "urgent";
};
type ClosePlan = {
  shift: "closed";
  handover: "pending" | "none";
  items: CloseRequest["items"];
  alerts: Alert[];
};
type CloseContext = Readonly<{
  actorActive: boolean;
  shift: BranchScope & {
    id: string;
    nextShiftId: string;
    actorId: string;
    state: "open" | "closed";
    revision: number;
  };
  cases: readonly (BranchScope & {
    id: string;
    visibleToActor: boolean;
    open: boolean;
  })[];
  staff: readonly ShiftStaff[];
  officeLead?:
    (BranchScope & { userId: string; role: string; active: boolean }) | null;
  receipt?: { actorId: string; request: CloseRequest; plan: ClosePlan };
}>;
type CloseDecision =
  | {
      ok: false;
      code:
        "invalid" | "not_found" | "conflict" | "urgent_recipient_unavailable";
    }
  | { ok: true; decision: "close"; request: CloseRequest; plan: ClosePlan }
  | { ok: true; decision: "replay"; receipt: ClosePlan };

function findVisibleCase(id: string, { cases, shift }: CloseContext) {
  const matches = cases.filter((candidate) => candidate.id === id);
  const [claim] = matches;
  return matches.length === 1 &&
    claim?.visibleToActor &&
    sameBranch(claim, shift)
    ? claim
    : null;
}

function canClose(
  items: CloseRequest["items"],
  context: CloseContext,
): boolean {
  const { shift } = context;
  if (
    items.length > 0 &&
    (!shift.nextShiftId || shift.nextShiftId === shift.id)
  )
    return false;
  return items.every((item) => {
    if (!findVisibleCase(item.caseId, context)?.open) return false;
    return (
      context.staff.filter((staff) =>
        isAssignedStaff(staff, shift, item.ownerId, shift.nextShiftId),
      ).length === 1
    );
  });
}

function buildUrgentAlerts(
  items: CloseRequest["items"],
  { officeLead, shift }: CloseContext,
): Alert[] | null {
  if (!items.some((item) => item.urgent === true)) return [];
  if (
    officeLead?.active !== true ||
    officeLead.role !== "branch_manager" ||
    !officeLead.userId.trim() ||
    !sameBranch(officeLead, shift)
  ) {
    return null;
  }
  return items.flatMap((item, itemIndex) =>
    item.urgent
      ? [
          {
            itemIndex,
            recipientId: officeLead.userId,
            dueAt: item.dueAt,
            severity: "urgent",
          },
        ]
      : [],
  );
}

export function decideShiftClose(
  authority: TenantAuthority | null,
  input: unknown,
  context: CloseContext,
): CloseDecision {
  const actor = readShiftStaff(authority, context.actorActive);
  if (!actor) return { ok: false, code: "not_found" };
  const parsed = closeRequest.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const request = parsed.data;
  const { shift, receipt } = context;
  if (
    shift.id !== request.shiftId ||
    shift.actorId !== actor.userId ||
    !sameBranch(shift, actor)
  ) {
    return { ok: false, code: "not_found" };
  }
  if (
    shift.state === "closed" &&
    receipt?.actorId === actor.userId &&
    isDeepStrictEqual(receipt.request, request)
  ) {
    return receipt.plan.items.every((item) =>
      findVisibleCase(item.caseId, context),
    )
      ? { ok: true, decision: "replay", receipt: receipt.plan }
      : { ok: false, code: "not_found" };
  }
  if (shift.state !== "open" || shift.revision !== request.expectedRevision) {
    return { ok: false, code: "conflict" };
  }
  if (!canClose(request.items, context))
    return { ok: false, code: "not_found" };
  const alerts = buildUrgentAlerts(request.items, context);
  if (alerts === null)
    return { ok: false, code: "urgent_recipient_unavailable" };
  return {
    ok: true,
    decision: "close",
    request,
    plan: {
      shift: "closed",
      handover: request.items.length > 0 ? "pending" : "none",
      items: request.items,
      alerts,
    },
  };
}
