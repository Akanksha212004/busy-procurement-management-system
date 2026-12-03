import { Router } from 'express';
import * as controller from '../controllers/alert.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { noStore } from '../middleware/security';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import { dismissOverdueAlertSchema, listOverdueAlertsQuerySchema } from '../schemas/alert.schema';
import { requisitionIdParamsSchema } from '../schemas/requisition.schema';

export const alertRouter = Router();

// Alerts are per-user data: authenticated, never cached.
alertRouter.use(noStore, authenticate);

// Both roles can read (the service scopes by visibility); only approvers can dismiss (403 before validation).
alertRouter.get('/overdue-deliveries', validateQuery(listOverdueAlertsQuerySchema), controller.listOverdue);
alertRouter.post(
  '/overdue-deliveries/:id/dismiss',
  requireRole('APPROVER'),
  validateParams(requisitionIdParamsSchema),
  validateBody(dismissOverdueAlertSchema),
  controller.dismissOverdue,
);
