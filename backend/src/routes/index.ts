import { Router } from 'express';
import { alertRouter } from './alert.routes';
import { analyticsRouter } from './analytics.routes';
import { authRouter } from './auth.routes';
import { commitmentRouter } from './commitment.routes';
import { dashboardRouter } from './dashboard.routes';
import { healthRouter } from './health.routes';
import { requisitionRouter } from './requisition.routes';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/requisitions', requisitionRouter);

// ---- Module 5: dashboards, analytics, CSV export ----
apiRouter.use('/dashboard', dashboardRouter);
apiRouter.use('/analytics', analyticsRouter);
apiRouter.use('/commitments', commitmentRouter);

// ---- Module 6: overdue-delivery alerts ----
apiRouter.use('/alerts', alertRouter);
