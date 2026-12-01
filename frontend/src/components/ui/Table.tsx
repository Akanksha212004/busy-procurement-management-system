import type { ReactNode } from 'react';
import { Icon } from './Icon';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  headerClassName?: string;
  cellClassName?: string;
  render: (row: T, index: number) => ReactNode;
}

export interface DataTableProps<T> {
  data: T[];
  columns: TableColumn<T>[];
  getRowId: (row: T) => string;
  selectable?: boolean;
  selectedIds?: string[];
  onToggleRow?: (id: string) => void;
  onToggleAll?: () => void;
  onRowClick?: (row: T) => void;
  striped?: boolean;
  emptyState?: ReactNode;
  minWidthClassName?: string;
}

export function DataTable<T>({
  data,
  columns,
  getRowId,
  selectable = false,
  selectedIds = [],
  onToggleRow,
  onToggleAll,
  onRowClick,
  striped = false,
  emptyState,
  minWidthClassName = '',
}: DataTableProps<T>) {
  const allSelected =
    data.length > 0 &&
    data.every((row) => selectedIds.includes(getRowId(row)));

  const alignClass = (align?: 'left' | 'right' | 'center') => {
    if (align === 'right') return 'text-right';
    if (align === 'center') return 'text-center';
    return 'text-left';
  };

  if (data.length === 0 && emptyState) {
    return <div className="p-space-xl">{emptyState}</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table
        className={`w-full text-left border-collapse ${minWidthClassName}`.trim()}
      >
        <thead>
          <tr className="bg-surface-container-low">
            {selectable && (
              <th className="py-3 pl-space-md pr-2 w-10">
                <input
                  type="checkbox"
                  aria-label="Select all rows"
                  checked={allSelected}
                  onChange={() => onToggleAll?.()}
                  className="w-4 h-4 rounded accent-primary-container cursor-pointer"
                />
              </th>
            )}
            {columns.map((col) => (
              <th
                key={col.key}
                className={`py-3 px-space-sm text-label-sm uppercase text-on-surface-variant whitespace-nowrap ${alignClass(col.align)} ${col.headerClassName ?? ''}`.trim()}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, idx) => {
            const rowId = getRowId(row);
            const isSelected = selectedIds.includes(rowId);
            const stripeBg =
              striped && idx % 2 === 1 ? 'bg-surface-container-low/30' : '';

            return (
              <tr
                key={rowId}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`${stripeBg} ${
                  isSelected ? 'bg-primary-fixed/25' : ''
                } hover:bg-surface-container-low/70 transition-colors ${
                  onRowClick ? 'cursor-pointer' : ''
                }`.trim()}
              >
                {selectable && (
                  <td
                    className="py-3.5 pl-space-md pr-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select row ${rowId}`}
                      checked={isSelected}
                      onChange={() => onToggleRow?.(rowId)}
                      className="w-4 h-4 rounded accent-primary-container cursor-pointer"
                    />
                  </td>
                )}
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`py-3.5 px-space-sm ${alignClass(col.align)} ${col.cellClassName ?? ''}`.trim()}
                  >
                    {col.render(row, idx)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export interface TablePaginationProps {
  page: number;
  totalPages: number;
  showingFrom: number;
  showingTo: number;
  totalResults: number;
  onPageChange: (page: number) => void;
}

export function TablePagination({
  page,
  totalPages,
  showingFrom,
  showingTo,
  totalResults,
  onPageChange,
}: TablePaginationProps) {
  const pagesToShow = Array.from(
    new Set([1, 2, 3, totalPages].filter((p) => p >= 1 && p <= totalPages))
  ).sort((a, b) => a - b);

  return (
    <div className="bg-surface-container-low px-space-md py-3 flex flex-wrap items-center justify-between gap-space-md">
      <span className="text-body-sm text-on-surface-variant tabular-nums">
        Showing{' '}
        <strong className="text-title-md text-on-surface">
          {showingFrom}–{showingTo}
        </strong>{' '}
        of{' '}
        <strong className="text-title-md text-on-surface">
          {totalResults}
        </strong>{' '}
        results
      </span>
      <div className="flex items-center gap-space-xs">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container-lowest text-on-surface-variant text-label-md hover:bg-surface-container-high transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
        >
          <Icon name="chevron_left" className="text-base" />
          Previous
        </button>

        {pagesToShow.map((p, i) => {
          const prev = pagesToShow[i - 1];
          const needsEllipsis = prev !== undefined && p - prev > 1;
          return (
            <span key={p} className="inline-flex items-center gap-space-xs">
              {needsEllipsis && (
                <span className="px-2 text-on-surface-variant text-label-md">
                  …
                </span>
              )}
              <button
                type="button"
                onClick={() => onPageChange(p)}
                className={`w-8 h-8 rounded-lg text-label-md tabular-nums transition-colors cursor-pointer ${
                  page === p
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-surface-container-lowest text-on-surface hover:bg-surface-container-high'
                }`}
              >
                {p}
              </button>
            </span>
          );
        })}

        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container-lowest text-on-surface text-label-md hover:bg-surface-container-high transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
        >
          Next
          <Icon name="chevron_right" className="text-base" />
        </button>
      </div>
    </div>
  );
}
