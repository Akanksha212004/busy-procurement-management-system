import type { Request, Response } from 'express';

/** Matches the frontend's `ApiResponse<T>` envelope: `{ data, message?, meta? }`. */
export interface ApiSuccessBody<T> {
  data: T;
  message?: string;
  meta: { timestamp: string; requestId?: string };
}

export function sendSuccess<T>(
  req: Request,
  res: Response,
  data: T,
  options: { status?: number; message?: string } = {},
): Response {
  const body: ApiSuccessBody<T> = {
    data,
    ...(options.message ? { message: options.message } : {}),
    meta: { timestamp: new Date().toISOString(), requestId: String(req.id) },
  };
  return res.status(options.status ?? 200).json(body);
}
