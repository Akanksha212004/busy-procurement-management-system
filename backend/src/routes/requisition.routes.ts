import { Router } from 'express';
import * as alertController from '../controllers/alert.controller';
import * as approvalController from '../controllers/approval.controller';
import * as receivingController from '../controllers/receiving.controller';
import * as requisitionController from '../controllers/requisition.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { noStore } from '../middleware/security';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import {
  approveRequisitionSchema,
  assignApproverSchema,
  bulkApproveSchema,
  rejectRequisitionSchema,
} from '../schemas/approval.schema';
import { changeDeliveryDatesSchema } from '../schemas/alert.schema';
import { orderRequisitionSchema, receiveRequisitionSchema } from '../schemas/receiving.schema';
import {
  createRequisitionSchema,
  listRequisitionsQuerySchema,
  requisitionIdParamsSchema,
  updateRequisitionSchema,
} from '../schemas/requisition.schema';

export const requisitionRouter = Router();

// Requisitions are per-user data: authenticated, never cached. Ownership and state rules
// live in the service (they depend on the stored record, not just the caller's role).
requisitionRouter.use(noStore, authenticate);

requisitionRouter.get('/', validateQuery(listRequisitionsQuerySchema), requisitionController.list);
// Only REQUESTERs raise requisitions; an APPROVER gets 403 (checked before body validation).
requisitionRouter.post('/', requireRole('REQUESTER'), validateBody(createRequisitionSchema), requisitionController.create);

requisitionRouter.get('/:id', validateParams(requisitionIdParamsSchema), requisitionController.get);
// PUT and PATCH are the same operation: only the fields present are changed.
requisitionRouter.put('/:id', validateParams(requisitionIdParamsSchema), validateBody(updateRequisitionSchema), requisitionController.update);
requisitionRouter.patch('/:id', validateParams(requisitionIdParamsSchema), validateBody(updateRequisitionSchema), requisitionController.update);

requisitionRouter.post('/:id/submit', validateParams(requisitionIdParamsSchema), requisitionController.submit);
requisitionRouter.post('/:id/archive', validateParams(requisitionIdParamsSchema), requisitionController.archive);
requisitionRouter.post('/:id/restore', validateParams(requisitionIdParamsSchema), requisitionController.restore);

// ---- Module 3: approver assignment, approval workflow, audit history ----
// Bulk approve is APPROVER-only and registered with a fixed path (no :id), so it can never be
// mistaken for an id route.
requisitionRouter.post('/bulk-approve', requireRole('APPROVER'), validateBody(bulkApproveSchema), approvalController.bulkApprove);

// Assignment: any signed-in user reaches the service, which allows only the owner or the current approver.
requisitionRouter.get('/:id/eligible-approvers', validateParams(requisitionIdParamsSchema), approvalController.eligibleApprovers);
requisitionRouter.post('/:id/assign-approver', validateParams(requisitionIdParamsSchema), validateBody(assignApproverSchema), approvalController.assign);

// Decisions: APPROVER role is required first; the service then enforces assignment, status and limit.
requisitionRouter.post('/:id/approve', requireRole('APPROVER'), validateParams(requisitionIdParamsSchema), validateBody(approveRequisitionSchema), approvalController.approve);
requisitionRouter.post('/:id/reject', requireRole('APPROVER'), validateParams(requisitionIdParamsSchema), validateBody(rejectRequisitionSchema), approvalController.reject);

requisitionRouter.get('/:id/history', validateParams(requisitionIdParamsSchema), approvalController.history);

// ---- Module 4: ordering and receiving ----
// Ordering is APPROVER-only (checked before body validation); the service then enforces status.
requisitionRouter.post('/:id/order', requireRole('APPROVER'), validateParams(requisitionIdParamsSchema), validateBody(orderRequisitionSchema), receivingController.order);
// Receiving: the service allows the owning requester or the approver who placed the order.
requisitionRouter.post('/:id/receive', validateParams(requisitionIdParamsSchema), validateBody(receiveRequisitionSchema), receivingController.receive);
requisitionRouter.get('/:id/receiving-history', validateParams(requisitionIdParamsSchema), receivingController.receivingHistory);

// ---- Module 6: delivery dates on an ordered requisition ----
// Any signed-in user reaches the service, which decides per field: neededBy -> owning requester,
// expectedDeliveryDate -> the approver who placed the order.
requisitionRouter.patch('/:id/delivery-dates', validateParams(requisitionIdParamsSchema), validateBody(changeDeliveryDatesSchema), alertController.changeDeliveryDates);
