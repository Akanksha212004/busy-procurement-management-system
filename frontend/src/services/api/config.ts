export const API_BASE_URL: string = (process.env.NEXT_PUBLIC_API_BASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '');

const parsedTimeout = Number(process.env.NEXT_PUBLIC_API_TIMEOUT_MS);
export const API_TIMEOUT_MS: number =
  Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 15000;

export const isBackendConfigured = (): boolean => API_BASE_URL.length > 0;

export const API_ENDPOINTS = {
  auth: {
    register: '/auth/register',
    login: '/auth/login',
    logout: '/auth/logout',
    me: '/auth/me',
  },
  requisitions: {
    list: '/requisitions',
    detail: (id: string) => `/requisitions/${encodeURIComponent(id)}`,
    submit: (id: string) => `/requisitions/${encodeURIComponent(id)}/submit`,
    archive: (id: string) => `/requisitions/${encodeURIComponent(id)}/archive`,
    restore: (id: string) => `/requisitions/${encodeURIComponent(id)}/restore`,
    eligibleApprovers: (id: string) =>
      `/requisitions/${encodeURIComponent(id)}/eligible-approvers`,
    assignApprover: (id: string) =>
      `/requisitions/${encodeURIComponent(id)}/assign-approver`,
    approve: (id: string) => `/requisitions/${encodeURIComponent(id)}/approve`,
    reject: (id: string) => `/requisitions/${encodeURIComponent(id)}/reject`,
    bulkApprove: '/requisitions/bulk-approve',
    history: (id: string) => `/requisitions/${encodeURIComponent(id)}/history`,
    order: (id: string) => `/requisitions/${encodeURIComponent(id)}/order`,
    receive: (id: string) => `/requisitions/${encodeURIComponent(id)}/receive`,
    receivingHistory: (id: string) =>
      `/requisitions/${encodeURIComponent(id)}/receiving-history`,
    deliveryDates: (id: string) =>
      `/requisitions/${encodeURIComponent(id)}/delivery-dates`,
  },
  dashboard: {
    requester: '/dashboard/requester',
    approver: '/dashboard/approver',
  },
  analytics: {
    trends: '/analytics/trends',
    statusDistribution: '/analytics/status-distribution',
    spend: '/analytics/spend',
    overdueCommitments: '/analytics/overdue-commitments',
  },
  commitments: {
    exportOpen: '/commitments/open/export',
  },
  alerts: {
    list: '/alerts/overdue-deliveries',
    dismiss: (id: string) =>
      `/alerts/overdue-deliveries/${encodeURIComponent(id)}/dismiss`,
  },
} as const;
