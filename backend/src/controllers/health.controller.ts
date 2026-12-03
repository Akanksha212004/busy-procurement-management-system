import type { RequestHandler } from 'express';
import { prisma } from '../lib/prisma';
import { sendSuccess } from '../utils/response';

/** Liveness: the process is up. Deliberately does not touch the database. */
export const health: RequestHandler = (req, res) => {
  sendSuccess(req, res, {
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
};

/** Readiness: the database answers a trivial query. */
export const ready: RequestHandler = async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    sendSuccess(req, res, { status: 'ok', database: 'up' });
  } catch {
    res.status(503).json({
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database is not reachable.',
      status: 503,
      requestId: String(req.id),
    });
  }
};
