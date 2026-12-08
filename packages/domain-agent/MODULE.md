# MODULE — `packages/domain-agent`

Module contract (R-19). It records what the claim-free agent read models verified in the code (owner R-37 decision of 2026-12-08).

## Responsibility

Read models for the agent portal over the members an agent is actively assigned to: the member roster, the member count and the member identity detail.

## Public API

`package.json` exports `.`, `./get-agent-members-list` and `./get-agent-member-detail`. `src/index.ts` re-exports the two modules.

- `getAgentMembersList({ authority, agentId, tenantId, role, query?, limit?, cursor? })` declares the result `{ members, total?, nextCursor? }`; today it reads no `cursor` and returns `{ members }` only.
  - Each item is `AgentMemberListItem`: `memberId`, `name`, `membershipNumber` and `lastUpdatedAt`.
  - `lastUpdatedAt` is the member's `updatedAt`, else the assignment's `joinedAt`, as an ISO string, or `null`.
  - Order: that recency, newest first, then `memberId`.
  - `query` filters by member name or member number (`ilike`).
  - It throws unless `role` is `agent`, the authority's principal is that agent, and the authority's tenant equals `tenantId`.
- `getAgentMemberCount({ authority, agentId })` returns the number of distinct actively assigned members.
- `getAgentMemberDetail({ agentId, authority, memberId })` returns `{ member: { id, fullName, membershipNumber } }`, or `null` when the agent has no active assignment to that member in the authority's tenant. A missing member number is shown as `'—'`.

## Scope

- List and count: a member is in scope only through an `agent_clients` row of the agent with `status = 'active'`, in the authority's tenant, for a user whose current role is `member`.
- Detail: an `agent_clients` row of the agent with `status = 'active'` for that member in the authority's tenant; the target's current role is not checked.
- Every read runs through `withTenantAuthority`. The package reads existing tables only (`agent_clients`, `user`) and owns no table.
- Focused tests: `pnpm --filter @interdomestik/domain-agent test:unit`.

## Boundary: no claim data

The agent read models expose no claim data. Under the owner's R-37 decision of 2026-12-08 (SRS ACT-04 deny-by-default, IDA-CRM-007), attribution never grants claim access.

Removed from the public results:

- `AgentMemberListItem` no longer has `openClaimsCount`, `activeClaimsCount` or `attentionState`. The roster is ordered by member or assignment recency only, not by claim activity.
- `AgentMemberDetail` no longer has `recentClaims`.

Do not add claim fields, claim joins or claim-derived ordering to this package. A claim view for an agent needs its own decision and its own access rule outside this package.
