import { Router } from 'express';
import * as controller from '../controllers/dashboard.controller';
import { authenticate } from '../middleware/auth';
import { noStore } from '../middleware/security';
import { validateQuery } from '../middleware/validate';
import { overdueQuerySchema, spendQuerySchema, statusDistributionQuerySchema, trendsQuerySchema } from '../schemas/analytics.schema';

export const analyticsRouter = Router();

// Both roles may read analytics; the services limit every figure to what the caller may see
// (requesters: their own requisitions; approvers: everything non-draft plus their own).
analyticsRouter.use(noStore, authenticate);

analyticsRouter.get('/trends', validateQuery(trendsQuerySchema), controller.trends);
analyticsRouter.get('/status-distribution', validateQuery(statusDistributionQuerySchema), controller.statusDistribution);
analyticsRouter.get('/spend', validateQuery(spendQuerySchema), controller.spend);
analyticsRouter.get('/overdue-commitments', validateQuery(overdueQuerySchema), controller.overdueCommitments);
