export const API_BASE_URL: string = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? ''
)
  .trim()
  .replace(/\/+$/, '');

const parsedTimeout = Number(process.env.NEXT_PUBLIC_API_TIMEOUT_MS);
export const API_TIMEOUT_MS: number =
  Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 15000;

export const isBackendConfigured = (): boolean => API_BASE_URL.length > 0;

export const API_ENDPOINTS = {
  auth: {
    login: '/auth/login',
    sso: '/auth/sso',
    logout: '/auth/logout',
    me: '/auth/me',
    forgotPassword: '/auth/forgot-password',
    profile: '/auth/profile',
    changePassword: '/auth/change-password',
  },
  reference: {
    vendors: '/vendors',
    departments: '/departments',
  },
  requisitions: {
    list: '/requisitions',
    detail: (id: string) => `/requisitions/${encodeURIComponent(id)}`,
    create: '/requisitions',
    update: (id: string) => `/requisitions/${encodeURIComponent(id)}`,
    saveDraft: '/requisitions/drafts',
    submit: (id: string) => `/requisitions/${encodeURIComponent(id)}/submit`,
    cancel: (id: string) => `/requisitions/${encodeURIComponent(id)}/cancel`,
    approve: (id: string) => `/requisitions/${encodeURIComponent(id)}/approve`,
    reject: (id: string) => `/requisitions/${encodeURIComponent(id)}/reject`,
    requestChanges: (id: string) =>
      `/requisitions/${encodeURIComponent(id)}/request-changes`,
    batchApprove: '/requisitions/batch-approve',
    comments: (id: string) =>
      `/requisitions/${encodeURIComponent(id)}/comments`,
    exportCsv: '/requisitions/export',
    requesterSummary: '/dashboard/requester/summary',
    approverSummary: '/dashboard/approver/summary',
    approverQueue: '/dashboard/approver/queue',
    approvalStats: '/dashboard/approver/statistics',
    approvalPolicy: '/settings/approval-policy',
  },
  receiving: {
    listPurchaseOrders: '/receiving/purchase-orders',
    activePurchaseOrder: '/receiving/purchase-orders/active',
    purchaseOrderById: (id: string) =>
      `/receiving/purchase-orders/${encodeURIComponent(id)}`,
    recordReceipt: (poId: string) =>
      `/receiving/purchase-orders/${encodeURIComponent(poId)}/receipts`,
    exportLog: '/receiving/export',
  },
  analytics: {
    overview: '/analytics/overview',
    downloadReport: '/analytics/reports/download',
  },
  alerts: {
    list: '/alerts',
    summary: '/alerts/summary',
    acknowledge: (id: string) => `/alerts/${encodeURIComponent(id)}/acknowledge`,
    remind: (id: string) => `/alerts/${encodeURIComponent(id)}/remind`,
    exportCsv: '/alerts/export',
  },
  audit: {
    list: '/audit-logs',
    summary: '/audit-logs/summary',
    exportCsv: '/audit-logs/export',
  },
} as const;
