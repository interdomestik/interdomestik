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
import { OpsAmountRows } from './OpsAmountRows';
import { OpsTableCards } from './OpsTableCards';
import { OpsEmptyState } from './OpsEmptyState';
import { OpsLoadingState } from './OpsLoadingState';
import { OPS_TEST_IDS } from './testids';

export type OpsTableColumn = {
  key: string;
  header: ReactNode;
  className?: string;
  desktopOnly?: boolean;
};

export type OpsTableRow = {
  id: string;
  cells: ReactNode[];
  mobileSummary?: ReactNode;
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

export function OpsTable(props: Readonly<OpsTableProps>) {
  const { columns, rows, loading, error, emptyLabel, emptySubtitle, rowTestId, mobileCards } =
    props;
  const amountLayout = props.rowLayout === 'amount-actions';
  const isMobile = useIsMobile(amountLayout ? 900 : undefined);
  const showMobile = isMobile && !loading && !error;
  const containerClasses = [
    amountLayout ? amountStyles.list : 'rounded-md border bg-card/50 backdrop-blur-sm',
    props.containerClassName,
  ]
    .filter(Boolean)
    .join(' ');

  if (mobileCards && showMobile) {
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

  if (amountLayout && showMobile && rows.length > 0) {
    return (
      <OpsAmountRows
        columns={columns}
        rows={rows}
        rowTestId={rowTestId}
        className={containerClasses}
      />
    );
  }

  return (
    <OpsDesktopTable {...props} amountLayout={amountLayout} containerClasses={containerClasses} />
  );
}

function OpsDesktopTable({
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
  scrollLabel,
  amountLayout,
  containerClasses,
}: Readonly<OpsTableProps & { amountLayout: boolean; containerClasses: string }>) {
  const colCount = columns.length + (actionsHeader ? 1 : 0);
  const ScrollContainer = scrollLabel ? 'section' : 'div';
  const scrollClasses = scrollLabel
    ? 'max-w-full overflow-x-auto [&>div]:overflow-visible'
    : 'overflow-x-auto';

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
        <Table className={amountLayout ? undefined : 'min-w-max'}>
          <TableHeader>
            <TableRow className="hover:bg-transparent border-b border-white/5">
              {columns.map(column => (
                <TableHead
                  key={column.key}

                  data-office-cell={column.key}
                  className={column.className}
                >
                  {column.header}
                </TableHead>
              ))}
              {actionsHeader && (
                <TableHead data-office-cell="actions" className="text-right">
                  {actionsHeader}
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={colCount} className="p-0 border-none">
                  <OpsLoadingState label={loadingLabel} testId={OPS_TEST_IDS.TABLE.LOADING} />
                </TableCell>
              </TableRow>
            ) : error ? (
              <TableRow>
                <TableCell colSpan={colCount} className="h-64 text-center border-none">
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
              <TableRow>
                <TableCell colSpan={colCount} className="p-0 border-none">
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

function isInteractiveChild(target: EventTarget, row: HTMLElement) {
  if (!(target instanceof Element)) return false;
  const control = target.closest(
    'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], ' +
      '[role="checkbox"], [role="switch"], [role="combobox"], [role="menuitem"], [role="radio"], ' +
      '[role="tab"], [role="option"], [role="slider"], [contenteditable]:not([contenteditable="false"])'
  );
  return control !== row && row.contains(control);
}

function OpsDataRow({
  row,
  columns,
  showActions,
  rowTestId,
}: Readonly<{
  row: OpsTableRow;
  columns: OpsTableColumn[];
  showActions: boolean;
  rowTestId?: string;
}>) {
  const handleClick = row.onClick;
  const rowClasses = [
    'group transition-colors outline-none focus-within:bg-muted/40 focus-within:ring-1 focus-within:ring-primary/20',
    handleClick ? 'cursor-pointer hover:bg-muted/30' : 'hover:bg-muted/30',
    row.className,
  ]
    .filter(Boolean)
    .join(' ');

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.target === e.currentTarget && handleClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      handleClick();
    }
  };

  return (
    <TableRow
      className={rowClasses}
      onClick={event => {
        if (!handleClick) return;
        // Keyboard activation of a child can also bubble as a click.
        if (event.detail === 0 && isInteractiveChild(event.target, event.currentTarget)) return;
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

          data-office-cell={columns[index]?.key}
          className="h-14 sm:h-12 py-2"
        >
          {cell}
        </TableCell>
      ))}
      {showActions && (
        <TableCell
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
