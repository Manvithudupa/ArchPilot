export interface WeeklyReport {
  week: string;
  activeUsers: number;
  totalPayments: number;
}

export async function buildWeeklyReport(week: string): Promise<WeeklyReport> {
  return { week, activeUsers: 0, totalPayments: 0 };
}
