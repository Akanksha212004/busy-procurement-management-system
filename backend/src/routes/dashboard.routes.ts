import { Router } from 'express';
import * as controller from '../controllers/dashboard.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { noStore } from '../middleware/security';

export const dashboardRouter = Router();

// Dashboards are per-user, role-specific data: authenticated, never cached.
dashboardRouter.use(noStore, authenticate);

// Each dashboard is for one role only (403 otherwise, checked before any database work).
dashboardRouter.get('/requester', requireRole('REQUESTER'), controller.requesterDashboard);
dashboardRouter.get('/approver', requireRole('APPROVER'), controller.approverDashboard);
