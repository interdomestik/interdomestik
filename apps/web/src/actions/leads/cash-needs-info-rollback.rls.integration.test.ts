import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { auditLog, memberLeads, notifications } from '@interdomestik/database/schema';
import { hooks, useCashSetup } from './cash-needs-info.test-support';
import {
  effects,
  intent,
  submit,
  terminateCashBackend,
  withRestrictionFault,
} from './cash-needs-info.fixture';
import { cleanupPilotSalesTenants } from '../__tests__/pilot-sales.contract-test-support';
import { paymentAttemptState } from './__tests__/pilot-lead-sales.test-support';

describe.runIf(process.env.S8_STAFF_DETAIL_DB_PROOF === '1')(
  'cash information requests on restricted PostgreSQL',
  () => {
    const setup = useCashSetup();

    it.each(['audit', 'inbox', 'restriction', 'commit'])(
      'rolls back %s failure and admits the identical retry',
      fault =>
        setup(async (owner, f, target, other) => {
          const a = intent(target.attemptId);
          const digest = (ns: string) =>
            createHash('sha256')
              .update(JSON.stringify(['cash/v1', ns, f.tenantId, target.attemptId, a.key]))
              .digest('hex');
          const id = digest('inbox');
          const before = await paymentAttemptState(owner, f.tenantId, target);
          // A foreign primary key is invisible to the scoped receipt lookup. The INSERT must fail.
          if (fault === 'audit')
            await owner.insert(auditLog).values({
              tenantId: other.tenantId,
              id: digest('receipt'),
              action: 'fixture',
              entityType: 'fixture',
            });
          if (fault === 'inbox')
            await owner.insert(notifications).values({
              tenantId: other.tenantId,
              userId: other.agentId,
              id,
              title: 'collision',
              content: 'fixture',
              type: 'system',
            });
          let disconnected = Promise.resolve(false);
          if (fault === 'commit')
            hooks.beforeCommit = async tx => {
              const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
              hooks.beforeCommit = undefined;
              // The driver can reject on socket close before the owner receives confirmation.
              disconnected = terminateCashBackend(owner, row.pid);
              await disconnected;
            };
          const result =
            fault === 'restriction'
              ? await withRestrictionFault(id, () => submit(a))
              : await submit(a);
          expect(result).toMatchObject({ success: false });
          if (fault === 'restriction')
            expect(hooks.failed.mock.lastCall?.[0]).toMatchObject({
              cause: {
                code: '23503',
                constraint_name: 'notification_preview_restrictions_notification_fk',
              },
            });
          expect(await disconnected).toBe(fault === 'commit');
          expect(await paymentAttemptState(owner, f.tenantId, target)).toEqual(before);
          await effects(owner, f, 0);
          expect(hooks.schedule).not.toHaveBeenCalled();
          await cleanupPilotSalesTenants(owner, [other.tenantId]);
          expect(await submit(a)).toMatchObject({ success: true, data: { replay: false } });
          await effects(owner, f, 1);
          expect(hooks.schedule).toHaveBeenCalledTimes(1);
          await owner
            .update(memberLeads)
            .set({ agentId: f.staffId })
            .where(eq(memberLeads.id, target.leadId));
          await hooks.schedule.mock.calls[0][0]();
          expect(hooks.send).not.toHaveBeenCalled();
        })
    );
  }
);
