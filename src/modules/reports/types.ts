// What a report looks like. The screen, the PDF, the Excel file and the emails all read this.

export type ReportValue = string | number | null | undefined;
export type ReportColumn = {
  key: string;
  label: string;
  /** Numbers stand on the right. money = with the numbers after the dot of the pharmacy. */
  type?: "money" | "number" | "percent";
  /** A day like 2026-12-24. Only these are shown as a date: a batch number can look like one too ("2026-12"). */
  day?: true;
};
export type ReportRow = Record<string, ReportValue | boolean> & { _total?: boolean };

export type Report = {
  type: string;
  title: string;
  /** One line that says what the numbers mean. */
  note: string;
  warning?: string;
  from: string; // days like 2026-12-24
  to: string;
  today: string;
  /** For "Made on" under the PDF. */
  timeZone?: string;
  /** Not about days: how it is now (stock, debts). */
  noDates?: boolean;
  branchName: string;
  /** Numbers after the dot in money. */
  decimals: number;
  currency: string;
  columns: ReportColumn[];
  rows: ReportRow[];
};
