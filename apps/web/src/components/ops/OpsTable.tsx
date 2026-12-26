'use client';

import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import { RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { useIsMobile } from '@interdomestik/ui/hooks/use-mobile';
import amountStyles from '@/components/office/amount-action-row.module.css';
import { OpsTableCards } from './OpsTableCards';
import { OpsEmptyState } from './OpsEmptyState';
import { OpsLoadingState } from './OpsLoadingState';
import { OPS_TEST_IDS } from './testids';

export type OpsTableColumn = {
  key: string;
  header: ReactNode;
  className?: string;
};

export type OpsTableRow = {
  id: string;
  cells: ReactNode[];
  actions?: ReactNode;
  onClick?: () => void;
  className?: string;
  testId?: string;
};

export interface OpsTableProps {
  columns: OpsTableColumn[];
  rows: OpsTableRow[];
  emptyLabel: string;
  emptySubtitle?: string;
  loading?: boolean;
  loadingLabel?: string;
  error?: boolean;
  onRetry?: () => void;
  actionsHeader?: ReactNode;
  rowTestId?: string;
  containerClassName?: string;
  /** `actions`: a card is opened by a button of its own, so its cells may hold links. */
  mobileCards?: boolean | 'actions';
  scrollLabel?: string;
  rowLayout?: 'amount-actions';
}

export function OpsTable({
  columns,
  rows,
  emptyLabel,
  emptySubtitle,
  loading,
  loadingLabel,
  error,
  onRetry,
  actionsHeader,
  rowTestId,
  containerClassName,
  mobileCards = false,
  scrollLabel,
  rowLayout,
}: Readonly<OpsTableProps>) {
  const amountLayout = rowLayout === 'amount-actions';
  const isMobile = useIsMobile(amountLayout ? 900 : undefined);
  const clickable = !amountLayout || !isMobile;
  const colCount = columns.length + (actionsHeader ? 1 : 0);
  const ScrollContainer = scrollLabel ? 'section' : 'div';
  // Only a labelled region takes over scrolling from the table's own wrapper.
  const scrollClasses = scrollLabel
    ? 'max-w-full overflow-x-auto [&>div]:overflow-visible'
    : 'overflow-x-auto';
  const containerClasses = [
    amountLayout ? amountStyles.list : 'rounded-md border bg-card/50 backdrop-blur-sm',
    containerClassName,
  ]
    .filter(Boolean)
    .join(' ');

  if (mobileCards && isMobile && !loading && !error) {
    if (rows.length === 0) {
      return (
        <div className={containerClasses} data-testid={OPS_TEST_IDS.TABLE.ROOT}>
          <OpsEmptyState
            title={emptyLabel}
            subtitle={emptySubtitle}
            testId={OPS_TEST_IDS.TABLE.EMPTY}
          />
        </div>
      );
    }
    return (
      <div className="min-w-0" data-testid={OPS_TEST_IDS.TABLE.ROOT}>
        <OpsTableCards
          columns={columns}
          rows={rows}
          rowTestId={rowTestId}
          openByAction={mobileCards === 'actions'}
        />
      </div>
    );
  }

  return (
    <div
      className={containerClasses}
      data-testid={OPS_TEST_IDS.TABLE.ROOT}
      data-office-list={amountLayout ? '' : undefined}
    >
      <ScrollContainer
        className={scrollClasses}
        aria-label={scrollLabel}
        tabIndex={scrollLabel ? 0 : undefined}
      >
        <Table className={amountLayout ? undefined : 'min-w-max'} role="table">
          <TableHeader role="rowgroup">
            <TableRow role="row" className="hover:bg-transparent border-b border-white/5">
              {columns.map(column => (
                <TableHead
                  key={column.key}
                  role="columnheader"
                  data-office-cell={column.key}
                  className={column.className}
                >
                  {column.header}
                </TableHead>
              ))}
              {actionsHeader && (
                <TableHead role="columnheader" data-office-cell="actions" className="text-right">
                  {actionsHeader}
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody role="rowgroup">
            {loading ? (
              <TableRow role="row">
                <TableCell role="cell" colSpan={colCount} className="p-0 border-none">
                  <OpsLoadingState label={loadingLabel} testId={OPS_TEST_IDS.TABLE.LOADING} />
                </TableCell>
              </TableRow>
            ) : error ? (
              <TableRow role="row">
                <TableCell role="cell" colSpan={colCount} className="h-64 text-center border-none">
                  <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
                    <span>Failed to load data</span>
                    {onRetry && (
                      <Button variant="outline" size="sm" onClick={onRetry} className="mt-2">
                        <RefreshCw className="mr-2 h-4 w-4" /> Try Again
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow role="row">
                <TableCell role="cell" colSpan={colCount} className="p-0 border-none">
                  <OpsEmptyState
                    title={emptyLabel}
                    subtitle={emptySubtitle}
                    testId={OPS_TEST_IDS.TABLE.EMPTY}
                  />
                </TableCell>
              </TableRow>
            ) : (
              rows.map(row => (
                <OpsDataRow
                  key={row.id}
                  row={row}
                  columns={columns}
                  clickable={clickable}
                  showActions={Boolean(actionsHeader)}
                  rowTestId={rowTestId}
                />
              ))
            )}
          </TableBody>
        </Table>
      </ScrollContainer>
    </div>
  );
}

function OpsDataRow({
  row,
  columns,
  clickable,
  showActions,
  rowTestId,
}: Readonly<{
  row: OpsTableRow;
  columns: OpsTableColumn[];
  clickable: boolean;
  showActions: boolean;
  rowTestId?: string;
}>) {
  const handleClick = clickable ? row.onClick : undefined;
  const rowClasses = [
    'group transition-colors outline-none focus-within:bg-muted/40 focus-within:ring-1 focus-within:ring-primary/20',
    handleClick ? 'cursor-pointer hover:bg-muted/30' : 'hover:bg-muted/30',
    row.className,
  ]
    .filter(Boolean)
    .join(' ');

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (handleClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      handleClick();
    }
  };

  return (
    <TableRow
      role="row"
      className={rowClasses}
      onClick={event => {
        if (!handleClick) return;
        event.currentTarget.focus();
        handleClick();
      }}
      onKeyDown={handleKeyDown}
      tabIndex={handleClick ? 0 : undefined}
      data-testid={row.testId ?? rowTestId ?? OPS_TEST_IDS.TABLE.ROW}
    >
      {row.cells.map((cell, index) => (
        <TableCell
          key={`${row.id}-${index}`}
          role="cell"
          data-office-cell={columns[index]?.key}
          className="h-14 sm:h-12 py-2"
        >
          {cell}
        </TableCell>
      ))}
      {showActions && (
        <TableCell
          role="cell"
          data-office-cell="actions"
          className="text-right h-14 sm:h-12 py-2"
          data-testid={OPS_TEST_IDS.TABLE.ACTIONS}
          onClick={event => event.stopPropagation()}
        >
          {row.actions}
        </TableCell>
      )}
    </TableRow>
  );
}
