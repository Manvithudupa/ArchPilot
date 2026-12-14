import { toCsv } from "../lib/csv-export";

export interface WeeklyReport {
  week: string;
  activeUsers: number;
  totalPayments: number;
}

export async function buildWeeklyReport(week: string): Promise<WeeklyReport> {
  return { week, activeUsers: 0, totalPayments: 0 };
}

export async function buildWeeklyCsv(week: string): Promise<string> {
  const report = await buildWeeklyReport(week);
  return toCsv([{ ...report }]);
}
