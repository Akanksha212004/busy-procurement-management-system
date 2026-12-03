import type { Request, RequestHandler } from 'express';
import * as orderService from '../services/order.service';
import * as receivingService from '../services/receiving.service';
import type { OrderRequisitionInput, ReceiveRequisitionInput } from '../schemas/receiving.schema';
import { AppError } from '../utils/errors';
import { sendSuccess } from '../utils/response';

function currentUser(req: Request) {
  if (!req.user) throw AppError.unauthorized('UNAUTHENTICATED', 'Authentication required.');
  return req.user;
}

// `req.params.id` has already been validated as a UUID by validateParams.
const idOf = (req: Request): string => String(req.params['id']);

export const order: RequestHandler = async (req, res) => {
  const requisition = await orderService.orderRequisition(currentUser(req), idOf(req), req.body as OrderRequisitionInput);
  sendSuccess(req, res, requisition, { message: 'Requisition marked as ordered.' });
};

export const receive: RequestHandler = async (req, res) => {
  const result = await receivingService.receiveRequisition(currentUser(req), idOf(req), req.body as ReceiveRequisitionInput);
  const message = result.requisition.status === 'RECEIVED' ? 'Delivery recorded. Requisition fully received.' : 'Delivery recorded.';
  sendSuccess(req, res, result, { status: 201, message });
};

export const receivingHistory: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await receivingService.getReceivingHistory(currentUser(req), idOf(req)));
};
