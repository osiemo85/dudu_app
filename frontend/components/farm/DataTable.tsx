"use client";

import type { ReactNode } from "react";
import { useLanguage } from "../LanguageProvider";

export type Column<Row> = {
  key: string;
  label: string;
  /** Server-side sort key; omit for columns that cannot be sorted. */
  sort?: string;
  numeric?: boolean;
  render: (row: Row) => ReactNode;
};

export type SortState = { sort: string; order: "asc" | "desc" };

/** Accessible table with header-click sorting. Scrolls horizontally on small screens. */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  sort,
  onSort,
  empty,
}: {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string | number;
  sort?: SortState;
  onSort?: (next: SortState) => void;
  empty: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="data-table-wrap" tabIndex={0} role="region" aria-label={t(caption)}>
      <table className="data-table">
        <caption className="sr-only">{t(caption)}</caption>
        <thead>
          <tr>
            {columns.map((column) => {
              const active = sort && column.sort === sort.sort;
              return (
                <th
                  key={column.key}
                  scope="col"
                  className={column.numeric ? "numeric" : undefined}
                  aria-sort={active ? (sort.order === "asc" ? "ascending" : "descending") : undefined}
                >
                  {column.sort && onSort ? (
                    <button
                      type="button"
                      className="sort-button"
                      onClick={() =>
                        onSort({
                          sort: column.sort!,
                          order: active && sort.order === "desc" ? "asc" : "desc",
                        })
                      }
                    >
                      {t(column.label)}
                      <span aria-hidden="true" className="sort-indicator">
                        {active ? (sort.order === "asc" ? "▲" : "▼") : "↕"}
                      </span>
                    </button>
                  ) : (
                    t(column.label)
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="data-table-empty">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td key={column.key} className={column.numeric ? "numeric" : undefined}>
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
