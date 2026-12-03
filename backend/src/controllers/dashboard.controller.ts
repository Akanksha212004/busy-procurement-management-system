import type { Request, RequestHandler } from 'express';
import * as analyticsService from '../services/analytics.service';
import * as commitmentService from '../services/commitment.service';
import * as dashboardService from '../services/dashboard.service';
import type {
  ExportOpenCommitmentsQuery,
  OverdueQuery,
  SpendQuery,
  StatusDistributionQuery,
  TrendsQuery,
} from '../schemas/analytics.schema';
import { logger } from '../lib/logger';
import { AppError } from '../utils/errors';
import { sendSuccess } from '../utils/response';

function currentUser(req: Request) {
  if (!req.user) throw AppError.unauthorized('UNAUTHENTICATED', 'Authentication required.');
  return req.user;
}

// `req.query` has already been validated and defaulted by validateQuery.
const queryOf = <T>(req: Request): T => req.query as unknown as T;

export const requesterDashboard: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await dashboardService.getRequesterDashboard(currentUser(req)));
};

export const approverDashboard: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await dashboardService.getApproverDashboard(currentUser(req)));
};

export const trends: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await analyticsService.getTrends(currentUser(req), queryOf<TrendsQuery>(req)));
};

export const statusDistribution: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await analyticsService.getStatusDistribution(currentUser(req), queryOf<StatusDistributionQuery>(req)));
};

export const spend: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await analyticsService.getSpend(currentUser(req), queryOf<SpendQuery>(req)));
};

export const overdueCommitments: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await commitmentService.listOverdueCommitments(currentUser(req), queryOf<OverdueQuery>(req)));
};

export const exportOpenCommitments: RequestHandler = async (req, res) => {
  const user = currentUser(req);
  const result = await commitmentService.exportOpenCommitments(user, queryOf<ExportOpenCommitmentsQuery>(req), res);
  // Audit-style log line (no cell contents, no PII): who exported how much.
  logger.info({ userId: user.id, role: user.role, ...result }, 'Open commitments CSV exported');
};
