import type { Request, RequestHandler } from 'express';
import * as approvalService from '../services/approval.service';
import type {
  ApproveRequisitionInput,
  AssignApproverInput,
  BulkApproveInput,
  RejectRequisitionInput,
} from '../schemas/approval.schema';
import { AppError } from '../utils/errors';
import { sendSuccess } from '../utils/response';

function currentUser(req: Request) {
  if (!req.user) throw AppError.unauthorized('UNAUTHENTICATED', 'Authentication required.');
  return req.user;
}

// `req.params.id` has already been validated as a UUID by validateParams.
const idOf = (req: Request): string => String(req.params['id']);

export const assign: RequestHandler = async (req, res) => {
  const requisition = await approvalService.assignApprover(currentUser(req), idOf(req), req.body as AssignApproverInput);
  sendSuccess(req, res, requisition, { message: 'Approver assigned.' });
};

export const eligibleApprovers: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await approvalService.listEligibleApprovers(currentUser(req), idOf(req)));
};

export const approve: RequestHandler = async (req, res) => {
  const requisition = await approvalService.approveRequisition(currentUser(req), idOf(req), req.body as ApproveRequisitionInput);
  sendSuccess(req, res, requisition, { message: 'Requisition approved.' });
};

export const reject: RequestHandler = async (req, res) => {
  const requisition = await approvalService.rejectRequisition(currentUser(req), idOf(req), req.body as RejectRequisitionInput);
  sendSuccess(req, res, requisition, { message: 'Requisition rejected.' });
};

export const bulkApprove: RequestHandler = async (req, res) => {
  const result = await approvalService.bulkApprove(currentUser(req), req.body as BulkApproveInput);
  // 200 even with failures: the request itself was processed; per-item outcomes are in `results`.
  sendSuccess(req, res, result, { message: `${result.succeeded} of ${result.total} requisitions approved.` });
};

export const history: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await approvalService.getHistory(currentUser(req), idOf(req)));
};
