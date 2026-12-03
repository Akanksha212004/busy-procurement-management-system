import type { Request, RequestHandler } from 'express';
import * as requisitionService from '../services/requisition.service';
import type {
  CreateRequisitionInput,
  ListRequisitionsQuery,
  UpdateRequisitionInput,
} from '../schemas/requisition.schema';
import { AppError } from '../utils/errors';
import { sendSuccess } from '../utils/response';

function currentUser(req: Request) {
  if (!req.user) throw AppError.unauthorized('UNAUTHENTICATED', 'Authentication required.');
  return req.user;
}

// `req.params.id` has already been validated as a UUID by validateParams.
const idOf = (req: Request): string => String(req.params['id']);

export const create: RequestHandler = async (req, res) => {
  const requisition = await requisitionService.createRequisition(currentUser(req), req.body as CreateRequisitionInput);
  sendSuccess(req, res, requisition, { status: 201, message: 'Requisition saved as draft.' });
};

export const list: RequestHandler = async (req, res) => {
  const page = await requisitionService.listRequisitions(currentUser(req), req.query as unknown as ListRequisitionsQuery);
  sendSuccess(req, res, page);
};

export const get: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await requisitionService.getRequisition(currentUser(req), idOf(req)));
};

export const update: RequestHandler = async (req, res) => {
  const requisition = await requisitionService.updateDraft(currentUser(req), idOf(req), req.body as UpdateRequisitionInput);
  sendSuccess(req, res, requisition, { message: 'Draft saved.' });
};

export const submit: RequestHandler = async (req, res) => {
  const requisition = await requisitionService.submitRequisition(currentUser(req), idOf(req));
  sendSuccess(req, res, requisition, { message: 'Requisition submitted for approval.' });
};

export const archive: RequestHandler = async (req, res) => {
  const requisition = await requisitionService.archiveRequisition(currentUser(req), idOf(req));
  sendSuccess(req, res, requisition, { message: 'Requisition archived.' });
};

export const restore: RequestHandler = async (req, res) => {
  const requisition = await requisitionService.restoreRequisition(currentUser(req), idOf(req));
  sendSuccess(req, res, requisition, { message: 'Requisition restored.' });
};
