import * as React from 'react';
import { cn } from '@/lib/utils';

/** The quiet look for list pages: plain headings, thin lines, less space between columns. Being tried on the Demo list first. */
const CLEAN = "[&_th]:h-10 [&_th]:px-3 [&_th]:text-xs [&_th]:font-medium [&_th]:normal-case [&_th]:tracking-normal [&_th]:whitespace-nowrap [&_td]:px-3 [&_td]:py-3 [&_td]:align-top [&_thead]:bg-white [&_tbody]:divide-slate-100 [&_tbody_tr]:border-slate-100";

/** The small button used inside a table row, for a button or a link. */
export const ROW_BUTTON = "inline-flex h-7 items-center rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

/** Stays at the right edge when the table is wider than its box, so the row's action is never cut off. */
const PINNED = "sticky right-0 bg-white w-px text-right group-hover:bg-slate-50";

export const Table = React.forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement> & { look?: 'clean' }>(
  ({ className, look, ...props }, ref) => (
    <div className="w-full overflow-auto">
      <table ref={ref} className={cn("w-full caption-bottom text-sm", look === 'clean' && CLEAN, className)} {...props} />
    </div>
  )
);
Table.displayName = "Table";

export const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <thead ref={ref} className={cn("[&_tr]:border-b [&_tr]:border-slate-200 dark:[&_tr]:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50", className)} {...props} />
  )
);
TableHeader.displayName = "TableHeader";

export const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn("[&_tr:last-child]:border-0 divide-y divide-slate-200 dark:divide-slate-800", className)} {...props} />
  )
);
TableBody.displayName = "TableBody";

export const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr ref={ref} className={cn("group border-b border-slate-200 dark:border-slate-800 transition-colors hover:bg-slate-50/75 dark:hover:bg-slate-800/50", className)} {...props} />
  )
);
TableRow.displayName = "TableRow";

export const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement> & { pinned?: boolean }>(
  ({ className, pinned, ...props }, ref) => (
    <th ref={ref} className={cn("h-11 px-4 text-left align-middle text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300", pinned && PINNED, className)} {...props} />
  )
);
TableHead.displayName = "TableHead";

export const TableCell = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement> & { pinned?: boolean }>(
  ({ className, pinned, ...props }, ref) => (
    <td ref={ref} className={cn("p-4 align-middle text-slate-800 dark:text-slate-200", pinned && PINNED, className)} {...props} />
  )
);
TableCell.displayName = "TableCell";
