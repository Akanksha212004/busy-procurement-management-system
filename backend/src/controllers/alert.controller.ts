import type { Request, RequestHandler } from 'express';
import * as alertService from '../services/alert.service';
import * as deliveryDateService from '../services/delivery-date.service';
import type { ChangeDeliveryDatesInput, DismissOverdueAlertInput, ListOverdueAlertsQuery } from '../schemas/alert.schema';
import { AppError } from '../utils/errors';
import { sendSuccess } from '../utils/response';

function currentUser(req: Request) {
  if (!req.user) throw AppError.unauthorized('UNAUTHENTICATED', 'Authentication required.');
  return req.user;
}

// `req.params.id` has already been validated as a UUID by validateParams.
const idOf = (req: Request): string => String(req.params['id']);

export const listOverdue: RequestHandler = async (req, res) => {
  sendSuccess(req, res, await alertService.listOverdueAlerts(currentUser(req), req.query as unknown as ListOverdueAlertsQuery));
};

export const dismissOverdue: RequestHandler = async (req, res) => {
  const alert = await alertService.dismissOverdueAlert(currentUser(req), idOf(req), req.body as DismissOverdueAlertInput);
  sendSuccess(req, res, alert, { message: 'Alert dismissed.' });
};

export const changeDeliveryDates: RequestHandler = async (req, res) => {
  const requisition = await deliveryDateService.changeDeliveryDates(currentUser(req), idOf(req), req.body as ChangeDeliveryDatesInput);
  sendSuccess(req, res, requisition, { message: 'Delivery dates updated.' });
};
