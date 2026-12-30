import { auditLog, dbAdmin } from '@interdomestik/database';
import { and, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

type AuditPaymentRows = Readonly<{
  day: string;
  action: string;
  otherEntity: string;
  cursorId: string;
}>;

export async function withAuditPaymentRows(
  tenantId: string,
  paymentId: string,
  width: number,
  run: (fixture: AuditPaymentRows) => Promise<void>
) {
  const prefix = 'e2e-audit-locale-' + randomUUID();
  const day = width === 390 ? '2090-01-02' : '2090-01-03';
  const action = 'PAYMENT_REJECT';
  const otherEntity = prefix + '-other';
  const row = (index: number, hour: string, entityType: string, entityId: string) => ({
    id: prefix + '-' + String(index).padStart(2, '0'),
    tenantId,
    action,
    entityType,
    entityId,
    createdAt: new Date(day + 'T' + hour + ':00:00Z'),
  });
  const leading = Array.from({ length: 50 }, (_, index) =>
    row(index, '12', 'claim', prefix + '-before-' + index)
  );
  const rows = [
    ...leading,
    row(50, '11', 'payment_attempt', paymentId),
    row(51, '10', 'claim', otherEntity),
  ];

  await dbAdmin.insert(auditLog).values(rows);
  try {
    await run({ day, action, otherEntity, cursorId: leading[0]!.id });
  } finally {
    await dbAdmin.delete(auditLog).where(
      and(
        eq(auditLog.tenantId, tenantId),
        inArray(
          auditLog.id,
          rows.map(item => item.id)
        )
      )
    );
  }
}
