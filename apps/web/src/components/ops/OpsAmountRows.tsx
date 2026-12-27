'use client';

import amountStyles from '@/components/office/amount-action-row.module.css';
import type { OpsTableColumn, OpsTableRow } from './OpsTable';
import { OPS_TEST_IDS } from './testids';

/**
 * The phone form of a list with an amount and several actions: the facts of a row and its buttons
 * under them. No table and no press on the row; each button does its own work.
 */
export function OpsAmountRows({
  columns,
  rows,
  rowTestId,
  className,
}: Readonly<{
  columns: readonly OpsTableColumn[];
  rows: readonly OpsTableRow[];
  rowTestId?: string;
  className: string;
}>) {
  return (
    <div className={className} data-testid={OPS_TEST_IDS.TABLE.ROOT} data-office-list="">
      <ul>
        {rows.map(row => (
          <li
            key={row.id}
            className={amountStyles.row}
            data-testid={row.testId ?? rowTestId ?? OPS_TEST_IDS.TABLE.ROW}
          >
            {columns.map((column, index) =>
              column.desktopOnly ? null : (
                <div key={column.key} data-office-cell={column.key}>
                  {row.cells[index]}
                </div>
              )
            )}
            {row.actions && (
              <div data-office-cell="actions" data-testid={OPS_TEST_IDS.TABLE.ACTIONS}>
                {row.actions}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
