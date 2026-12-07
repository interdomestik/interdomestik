import { mintTestTenantAuthority } from "@interdomestik/database/testing/tenant-authority";
import { describe, expect, it } from "vitest";
import { decideShiftAcceptance } from "./shift-acceptance-policy";
import { decideShiftClose } from "./shift-handover-policy";

const scope = { tenantId: "tenant-1", branchId: "branch-1" };
const staff = (
  userId: string,
  branchId: string | null = scope.branchId,
  tenantId = scope.tenantId,
) =>
  mintTestTenantAuthority(tenantId, {
    userId,
    branchId,
    purpose: "session",
    role: "staff",
  });
const closer = staff("outgoing");
const receiver = staff("receiving");
const nextStaff = {
  ...scope,
  userId: "receiving",
  shiftId: "incoming-shift",
  active: true,
  role: "staff",
};
const officeLead = {
  ...scope,
  userId: "lead",
  active: true,
  role: "branch_manager",
};
const dueAt = "2026-12-08T10:00:00.000Z";
const item = {
  caseId: "case-1",
  ownerId: "receiving",
  nextStep: "Review the reply",
  dueAt,
};
const close = {
  shiftId: "ending-shift",
  expectedRevision: 3,
  requestId: "close-1",
  items: [item],
};
const closeContext = {
  actorActive: true,
  shift: {
    ...scope,
    id: "ending-shift",
    nextShiftId: "incoming-shift",
    actorId: "outgoing",
    state: "open" as const,
    revision: 3,
  },
  cases: [{ ...scope, id: "case-1", visibleToActor: true, open: true }],
  staff: [nextStaff],
  officeLead,
};
const accept = { itemId: "item-1", expectedRevision: 1, requestId: "accept-1" };
const acceptanceContext = {
  actorActive: true,
  assignment: nextStaff,
  item: {
    ...scope,
    id: "item-1",
    ownerId: "receiving",
    receivingShiftId: "incoming-shift",
    revision: 1,
    state: "pending" as const,
  },
  pendingCount: 2,
};

describe("decideShiftClose", () => {
  it("closes without a handover when no work remains", () => {
    expect(
      decideShiftClose(closer, { ...close, items: [] }, closeContext),
    ).toEqual({
      ok: true,
      decision: "close",
      request: { ...close, items: [] },
      plan: { shift: "closed", handover: "none", items: [], alerts: [] },
    });
  });

  it("closes the shift independently of pending acceptance and plans the urgent alert", () => {
    expect(
      decideShiftClose(
        closer,
        { ...close, items: [{ ...item, urgent: true }] },
        closeContext,
      ),
    ).toEqual({
      ok: true,
      decision: "close",
      request: { ...close, items: [{ ...item, urgent: true }] },
      plan: {
        shift: "closed",
        handover: "pending",
        items: [{ ...item, urgent: true }],
        alerts: [
          { itemIndex: 0, recipientId: "lead", dueAt, severity: "urgent" },
        ],
      },
    });
  });

  it.each([
    null,
    { ...officeLead, active: false },
    { ...officeLead, branchId: "other" },
  ])("refuses an urgent close without a verified office lead", (lead) => {
    expect(
      decideShiftClose(
        closer,
        { ...close, items: [{ ...item, urgent: true }] },
        {
          ...closeContext,
          officeLead: lead,
        },
      ),
    ).toEqual({ ok: false, code: "urgent_recipient_unavailable" });
  });

  it.each([
    null,
    staff("outgoing", null),
    staff("outgoing", "other"),
    staff("outgoing", scope.branchId, "foreign"),
    staff("other-actor"),
    mintTestTenantAuthority(scope.tenantId, {
      userId: "outgoing",
      role: "member",
      branchId: scope.branchId,
      purpose: "session",
    }),
  ])("conceals an unauthorized ending shift", (authority) => {
    expect(decideShiftClose(authority, close, closeContext)).toEqual({
      ok: false,
      code: "not_found",
    });
  });

  it.each([
    { ...close, tenantId: scope.tenantId },
    { ...close, items: [{ ...item, deadlineOwner: "other" }] },
    { ...close, items: [{ ...item, dueAt: "2026-12-08T10:00:00" }] },
    { ...close, items: [item, item] },
  ])("rejects malformed or injected close input", (input) => {
    expect(decideShiftClose(closer, input, closeContext)).toEqual({
      ok: false,
      code: "invalid",
    });
  });

  it("conceals inaccessible, closed, or foreign cases and invalid receiving owners", () => {
    const storedCase = closeContext.cases[0];
    for (const candidate of [
      { ...closeContext, cases: [{ ...storedCase, visibleToActor: false }] },
      { ...closeContext, cases: [{ ...storedCase, open: false }] },
      { ...closeContext, cases: [{ ...storedCase, branchId: "other" }] },
      { ...closeContext, staff: [{ ...nextStaff, active: false }] },
      { ...closeContext, staff: [{ ...nextStaff, shiftId: "other" }] },
    ]) {
      expect(decideShiftClose(closer, close, candidate)).toEqual({
        ok: false,
        code: "not_found",
      });
    }
  });

  it("returns the original close receipt without re-planning alerts", () => {
    const urgentInput = { ...close, items: [{ ...item, urgent: true }] };
    const firstInput = {
      ...urgentInput,
      items: [{ ...item, urgent: true, dueAt: "2026-12-08T11:00:00+01:00" }],
    };
    const plan = decideShiftClose(closer, firstInput, closeContext);
    if (!plan.ok || plan.decision !== "close")
      throw new Error("fixture close failed");
    const closed = {
      ...closeContext,
      shift: { ...closeContext.shift, state: "closed" as const, revision: 4 },
      cases: closeContext.cases.map((claim) => ({ ...claim, open: false })),
      officeLead: null,
      receipt: { actorId: "outgoing", request: plan.request, plan: plan.plan },
    };
    expect(decideShiftClose(closer, firstInput, closed)).toEqual({
      ok: true,
      decision: "replay",
      receipt: plan.plan,
    });
    expect(
      decideShiftClose(closer, urgentInput, {
        ...closed,
        cases: closed.cases.map((claim) => ({
          ...claim,
          visibleToActor: false,
        })),
      }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      decideShiftClose(closer, urgentInput, {
        ...closed,
        cases: closed.cases.map((claim) => ({ ...claim, branchId: "other" })),
      }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      decideShiftClose(closer, urgentInput, { ...closed, actorActive: false }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      decideShiftClose(closer, { ...urgentInput, items: [] }, closed),
    ).toEqual({
      ok: false,
      code: "conflict",
    });
    expect(
      decideShiftClose(closer, { ...close, expectedRevision: 2 }, closeContext),
    ).toEqual({
      ok: false,
      code: "conflict",
    });
  });
});

describe("decideShiftAcceptance", () => {
  it.each([
    [2, "pending"],
    [1, "accepted"],
  ] as const)(
    "accepts the assigned item and projects the group from %i pending items",
    (pendingCount, handover) => {
      expect(
        decideShiftAcceptance(receiver, accept, {
          ...acceptanceContext,
          pendingCount,
        }),
      ).toEqual({
        ok: true,
        decision: "accept",
        request: accept,
        plan: { item: "accepted", handover },
      });
    },
  );

  it("conceals requests for another owner, inactive assignee or wrong receiving shift", () => {
    expect(decideShiftAcceptance(closer, accept, acceptanceContext)).toEqual({
      ok: false,
      code: "not_found",
    });
    for (const assignment of [
      { ...nextStaff, active: false },
      { ...nextStaff, shiftId: "wrong" },
    ]) {
      expect(
        decideShiftAcceptance(receiver, accept, {
          ...acceptanceContext,
          assignment,
        }),
      ).toEqual({
        ok: false,
        code: "not_found",
      });
    }
  });

  it("refuses caller acceptance identity, detects stale revisions and only replays the matching receipt", () => {
    expect(
      decideShiftAcceptance(
        receiver,
        { ...accept, acceptedBy: "receiving" },
        acceptanceContext,
      ),
    ).toEqual({
      ok: false,
      code: "invalid",
    });
    expect(
      decideShiftAcceptance(
        receiver,
        { ...accept, expectedRevision: 0 },
        acceptanceContext,
      ),
    ).toEqual({
      ok: false,
      code: "conflict",
    });
    const firstInput = { ...accept, requestId: "  accept-1  " };
    const first = decideShiftAcceptance(
      receiver,
      firstInput,
      acceptanceContext,
    );
    if (!first.ok || first.decision !== "accept")
      throw new Error("fixture acceptance failed");
    const { plan } = first;
    const accepted = {
      ...acceptanceContext,
      item: {
        ...acceptanceContext.item,
        state: "accepted" as const,
        revision: 2,
      },
      receipt: { actorId: "receiving", request: first.request, plan },
    };
    expect(decideShiftAcceptance(receiver, firstInput, accepted)).toEqual({
      ok: true,
      decision: "replay",
      receipt: plan,
    });
    expect(
      decideShiftAcceptance(
        receiver,
        { ...accept, requestId: "other" },
        accepted,
      ),
    ).toEqual({
      ok: false,
      code: "conflict",
    });
  });
});
