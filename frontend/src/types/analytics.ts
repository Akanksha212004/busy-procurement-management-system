export type AnalyticsDateRange =
  | 'LAST_30_DAYS'
  | 'LAST_90_DAYS'
  | 'YEAR_TO_DATE'
  | 'LAST_12_MONTHS';

export const ANALYTICS_DATE_RANGE_LABELS: Record<AnalyticsDateRange, string> = {
  LAST_30_DAYS: 'Last 30 Days',
  LAST_90_DAYS: 'Last 90 Days',
  YEAR_TO_DATE: 'Year to Date',
  LAST_12_MONTHS: 'Last 12 Months',
};

export type AlertSeverity = 'CRITICAL' | 'HIGH' | 'WARNING';

export interface AnalyticsKpiSummary {
  totalSpend: number;
  totalSpendDelta: string;
  priorSpendComparison: string;
  avgCycleTimeDays: number;
  cycleTimeDelta: string;
  targetSlaDays: number;
  onTimeDeliveryPct: number;
  onTimeDeliveryDelta: string;
  onScheduleSummary: string;
  overdueApprovalsCount: number;
  oldestPendingLabel: string;
}

export interface MonthlySpendPoint {
  month: string;
  actualSpend: number;
  budgetCap: number;
}

export interface CategorySpendItem {
  name: string;
  amount: number;
  percentage: number;
  colorHex: string;
}

export interface AnalyticsAlertPreview {
  id: string;
  severity: AlertSeverity;
  referenceId: string;
  referenceNumber: string;
  referenceType: 'REQUISITION' | 'PURCHASE_ORDER';
  title: string;
  subtitle: string;
}

export interface AnalyticsDashboardData {
  dateRange: AnalyticsDateRange;
  updatedAt: string;
  kpis: AnalyticsKpiSummary;
  monthlySpend: MonthlySpendPoint[];
  categorySpend: CategorySpendItem[];
  alerts: AnalyticsAlertPreview[];
}
