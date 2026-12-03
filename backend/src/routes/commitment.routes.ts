import { Router } from 'express';
import * as controller from '../controllers/dashboard.controller';
import { authenticate } from '../middleware/auth';
import { exportRateLimiter } from '../middleware/rateLimit';
import { noStore } from '../middleware/security';
import { validateQuery } from '../middleware/validate';
import { exportOpenCommitmentsQuerySchema } from '../schemas/analytics.schema';

export const commitmentRouter = Router();

commitmentRouter.use(noStore, authenticate);

// Authenticate -> rate limit (per user) -> validate -> stream. Visibility is applied inside the service.
commitmentRouter.get('/open/export', exportRateLimiter, validateQuery(exportOpenCommitmentsQuerySchema), controller.exportOpenCommitments);
