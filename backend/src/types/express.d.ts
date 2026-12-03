import type { AuthenticatedUser } from '../services/user.service';

declare global {
  namespace Express {
    interface Request {
      /** Set by the `authenticate` middleware. Never contains passwordHash. */
      user?: AuthenticatedUser;
    }
  }
}

export {};
