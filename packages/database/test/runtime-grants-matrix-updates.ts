import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import {
  FixtureUnavailable,
  locate,
  type Data,
  type Relation,
} from './runtime-grants-matrix.catalog';
import {
  type Scope,
  createRowFactory,
  fixtureIdentity,
  writeFixture,
} from './runtime-grants-matrix-fixture';

const STAMP = '2040-02-01T00:00:00Z';
type Update = { changes: Data; serverTimestamp?: string };
type UpdateContext = {
  tx: postgres.TransactionSql;
  row: Data;
  scope: Scope;
  parent: (name: string, values?: Data) => Promise<Data>;
};

const identityUpdates: Record<string, (context: UpdateContext) => Promise<Update[]> | Update[]> = {
  async claim({ parent, scope }) {
    return [
      {
        changes: {
          staffId: (await parent('user', { role: 'staff' })).id,
          assignedById: scope.actor.id,
          recovery_legal_tenant_id: scope.tenant,
        },
      },
    ];
  },
  async crm_leads({ parent }) {
    return [
      {
        changes: {
          agent_id: (await parent('user', { role: 'agent' })).id,
          branch_id: (await parent('branches')).id,
        },
      },
    ];
  },
  async crm_routing_rules({ parent }) {
    const agent = (await parent('user', { role: 'agent' })).id;
    return [
      {
        changes: {
          branch_id: (await parent('branches')).id,
          agent_pool: [agent],
          fallback_agent_id: agent,
          fallback_rule_id: (await parent('crm_routing_rules')).id,
        },
      },
    ];
  },
  async crm_tasks({ parent, scope }): Promise<Update[]> {
    const branch = await parent('branches');
    const staff = await parent('user', { role: 'staff', branch_id: branch.id });
    return [
      {
        changes: {
          assigned_kind: 'actor',
          assigned_actor_id: staff.id,
          assigned_role: 'staff',
          assigned_tenant_id: scope.tenant,
          assigned_branch_id: branch.id,
        },
      },
      {
        changes: {
          assigned_kind: 'team',
          assigned_actor_id: null,
          assigned_role: null,
          assigned_team_id: randomUUID(),
        },
      },
    ];
  },
  async engagement_email_sends({ parent, row }) {
    return [
      {
        changes: { subscription_id: (await parent('subscriptions', { user_id: row.user_id })).id },
      },
    ];
  },
  async member_leads({ parent }) {
    return [{ changes: { converted_user_id: (await parent('user', { role: 'member' })).id } }];
  },
  async sponsor_roster_entries({ parent }): Promise<Update[]> {
    const intent = await parent('sponsor_handover_intents');
    return [
      { changes: { user_id: intent.user_id } },
      { changes: { handover_intent_id: intent.id } },
    ];
  },
  async subscriptions({ parent }) {
    return [
      {
        changes: {
          agent_id: (await parent('user', { role: 'agent' })).id,
          branch_id: (await parent('branches')).id,
          provider_subscription_id: randomUUID(),
        },
      },
    ];
  },
  support_handoffs: ({ scope }) => [{ changes: { staff_id: scope.actor.id } }],
  async user({ parent, scope }) {
    const agent = (await parent('user', { role: 'agent' })).id;
    return [
      {
        changes: {
          role: 'member',
          branch_id: (await parent('branches')).id,
          agentId: agent,
          assisted_by_agent_id: agent,
          created_by: scope.actor.id,
          referral_code: randomUUID().slice(0, 8),
        },
      },
    ];
  },
};

const workflowUpdates: Record<string, (context: UpdateContext) => Promise<Update[]> | Update[]> = {
  claim_transition_evidence: () => [
    { changes: { evidence_status: 'revoked', updated_at: STAMP }, serverTimestamp: 'updated_at' },
  ],
  agent_clients: () => [{ changes: { status: 'inactive' } }],
  agent_commissions: () => [{ changes: { status: 'approved' } }],
  claim_authorities: ({ scope }) => [
    {
      changes: { revoked_at: STAMP, revoked_by_user_id: scope.actor.id },
      serverTimestamp: 'revoked_at',
    },
  ],
  claim_information_request_evidence: ({ scope }) => [
    {
      changes: { acknowledged_at: STAMP, acknowledged_by_staff_id: scope.actor.id },
    },
  ],
  async claim_information_requests({ parent, row, scope }) {
    const evidence = await parent('claim_information_request_evidence', {
      request_id: row.id,
      claim_id: row.claim_id,
    });
    return [
      {
        changes: {
          status: 'fulfilled',
          fulfilled_at: STAMP,
          fulfilled_by_staff_id: scope.actor.id,
          fulfilled_document_id: evidence.document_id,
        },
      },
    ];
  },
  claim_response_requests: ({ scope }) => [
    {
      changes: { answered_at: STAMP, answered_by: scope.actor.id, answer_kind: 'public_response' },
    },
  ],
  documents: ({ scope }) => [{ changes: { deleted_at: STAMP, deleted_by: scope.actor.id } }],
  membership_plan_versions: ({ scope }) => [
    { changes: { withdrawn_at: STAMP, withdrawn_by: scope.actor.id } },
  ],
  notifications: () => [{ changes: { is_read: true } }],
  notification_deliveries: () => [
    { changes: { state: 'claimed', lease_until: STAMP, attempts: 1 } },
  ],
  policies: () => [{ changes: { policy_number: randomUUID() } }],
  sponsor_handover_cancel_attempts: () => [
    {
      changes: { outcome: 'scheduled', evidence_ref: 'matrix-cancel-evidence', resolved_at: STAMP },
    },
  ],
  sponsor_handover_charges: () => [{ changes: { staff_task_id: randomUUID() } }],
  sponsor_mail_outbox: () => [{ changes: { attempts: 1 } }],
  sponsor_terms: ({ scope }) => [
    {
      changes: {
        terminated_effective_at: STAMP,
        terminated_at: STAMP,
        terminated_by: scope.actor.id,
      },
    },
  ],
  user_locale_preferences: () => [{ changes: { locale: 'mk' } }],
};

export async function changesFor(
  tx: postgres.TransactionSql,
  relation: Relation,
  row: Data,
  scope: Scope,
  granted: string[],
  factory: ReturnType<typeof createRowFactory>
): Promise<Update[]> {
  const override = identityUpdates[relation.name] ?? workflowUpdates[relation.name];
  if (override) {
    return override({
      tx,
      row,
      scope,
      async parent(name, values) {
        const plan = await factory.prepare(tx, name, scope, values);
        await writeFixture(tx, plan);
        const [result] = await locate(tx, name, fixtureIdentity(plan));
        if (!result) throw new FixtureUnavailable(`missing UPDATE parent: ${name}`);
        return result;
      },
    });
  }
  const column =
    relation.columns.find(
      item => granted.includes(item.name) && ['updated_at', 'updatedAt'].includes(item.name)
    ) ??
    relation.columns.find(item => granted.includes(item.name) && item.type.startsWith('timestamp'));
  if (column) return [{ changes: { [column.name]: STAMP } }];
  throw new FixtureUnavailable(`no valid UPDATE fixture for ${granted.join(', ')}`);
}
