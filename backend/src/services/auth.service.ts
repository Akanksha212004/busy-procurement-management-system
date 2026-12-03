// import { Prisma, type UserRole } from '../generated/prisma/client';
// import { env } from '../config/env';
// import { prisma } from '../lib/prisma';
// import { AppError } from '../utils/errors';
// import type { LoginInput, RegisterInput } from '../schemas/auth.schema';
// import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.service';
// import { signSessionToken } from './token.service';
// import { safeUserSelect, type AuthenticatedUser } from './user.service';

// export interface Session {
//   user: AuthenticatedUser;
//   token: string;
//   expiresAt: Date;
//   /** Undefined => session cookie (no Max-Age). */
//   cookieMaxAgeMs: number | undefined;
// }

// function issueSession(user: AuthenticatedUser, rememberMe: boolean): Session {
//   const ttlSeconds = rememberMe
//     ? Math.round(env.REMEMBER_ME_TTL_DAYS * 24 * 3600)
//     : Math.round(env.SESSION_TTL_HOURS * 3600);
//   const { token, expiresAt } = signSessionToken(user.id, ttlSeconds);
//   return { user, token, expiresAt, cookieMaxAgeMs: rememberMe ? ttlSeconds * 1000 : undefined };
// }

// function isUniqueViolation(error: unknown): boolean {
//   return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
// }

// export interface NewUserInput {
//   name: string;
//   email: string;
//   password: string;
//   role: UserRole;
//   /** Defaults to '' when omitted. */
//   department?: string | undefined;
//   /** Decimal string, e.g. "25000.00". Required for APPROVER, forbidden for REQUESTER. */
//   approvalLimit?: string | undefined;
// }

// /**
//  * Internal account creation used by self-registration (REQUESTER only) and the
//  * provisioning script (either role). It is intentionally NOT reachable from an
//  * HTTP route with a caller-chosen role.
//  */
// export async function createUser(input: NewUserInput): Promise<AuthenticatedUser> {
//   // Defense in depth: the database CHECK constraint enforces the same rule.
//   if (input.role === 'APPROVER' && input.approvalLimit === undefined) {
//     throw new Error('An APPROVER must be created with an approval limit.');
//   }
//   if (input.role === 'REQUESTER' && input.approvalLimit !== undefined) {
//     throw new Error('A REQUESTER cannot have an approval limit.');
//   }

//   const passwordHash = await hashPassword(input.password);
//   try {
//     return await prisma.user.create({
//       data: {
//         name: input.name,
//         email: input.email,
//         passwordHash,
//         role: input.role,
//         department: input.department ?? '',
//         approvalLimit: input.approvalLimit === undefined ? null : new Prisma.Decimal(input.approvalLimit),
//       },
//       select: safeUserSelect,
//     });
//   } catch (error) {
//     // Relying on the unique index (not a pre-check) keeps this race-free.
//     if (isUniqueViolation(error)) {
//       throw AppError.conflict('EMAIL_ALREADY_REGISTERED', 'An account with this email already exists.');
//     }
//     throw error;
//   }
// }

// export async function registerRequester(input: RegisterInput): Promise<Session> {
//   if (!env.ALLOW_PUBLIC_REGISTRATION) {
//     throw AppError.forbidden('REGISTRATION_DISABLED', 'Self-registration is disabled. Contact an administrator.');
//   }
//   // Role is fixed here, never read from the request.
//   const user = await createUser({ ...input, role: 'REQUESTER' });
//   return issueSession(user, false);
// }

// export async function login(input: LoginInput): Promise<Session> {
//   const record = await prisma.user.findUnique({
//     where: { email: input.email },
//     select: { ...safeUserSelect, passwordHash: true },
//   });

//   if (!record) {
//     await verifyAgainstDummy(input.password);
//     throw AppError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password.');
//   }

//   const { passwordHash, ...user } = record;
//   if (!(await verifyPassword(input.password, passwordHash))) {
//     throw AppError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password.');
//   }
//   return issueSession(user, input.rememberMe);
// }




import { Prisma, type UserRole } from '../generated/prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/errors';
import type { LoginInput, RegisterInput } from '../schemas/auth.schema';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.service';
import { signSessionToken } from './token.service';
import { safeUserSelect, type AuthenticatedUser } from './user.service';

const DEFAULT_APPROVER_LIMIT = '100000.00';

export interface Session {
  user: AuthenticatedUser;
  token: string;
  expiresAt: Date;
  /** Undefined => session cookie (no Max-Age). */
  cookieMaxAgeMs: number | undefined;
}

function issueSession(user: AuthenticatedUser, rememberMe: boolean): Session {
  const ttlSeconds = rememberMe
    ? Math.round(env.REMEMBER_ME_TTL_DAYS * 24 * 3600)
    : Math.round(env.SESSION_TTL_HOURS * 3600);
  const { token, expiresAt } = signSessionToken(user.id, ttlSeconds);
  return { user, token, expiresAt, cookieMaxAgeMs: rememberMe ? ttlSeconds * 1000 : undefined };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export interface NewUserInput {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  /** Defaults to '' when omitted. */
  department?: string | undefined;
  /** Decimal string, e.g. "25000.00". Required for APPROVER, forbidden for REQUESTER. */
  approvalLimit?: string | undefined;
}

/**
 * Creates a user with role-aware approvalLimit handling.
 */
export async function createUser(input: NewUserInput): Promise<AuthenticatedUser> {
  // Defense in depth: the database CHECK constraint enforces the same rule.
  if (input.role === 'APPROVER' && input.approvalLimit === undefined) {
    throw new Error('An APPROVER must be created with an approval limit.');
  }
  if (input.role === 'REQUESTER' && input.approvalLimit !== undefined) {
    throw new Error('A REQUESTER cannot have an approval limit.');
  }

  const passwordHash = await hashPassword(input.password);
  try {
    return await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        role: input.role,
        department: input.department ?? '',
        approvalLimit: input.approvalLimit === undefined ? null : new Prisma.Decimal(input.approvalLimit),
      },
      select: safeUserSelect,
    });
  } catch (error) {
    // Relying on the unique index (not a pre-check) keeps this race-free.
    if (isUniqueViolation(error)) {
      throw AppError.conflict('EMAIL_ALREADY_REGISTERED', 'An account with this email already exists.');
    }
    throw error;
  }
}

export async function registerRequester(input: RegisterInput): Promise<Session> {
  if (!env.ALLOW_PUBLIC_REGISTRATION) {
    throw AppError.forbidden('REGISTRATION_DISABLED', 'Self-registration is disabled. Contact an administrator.');
  }

  const role: UserRole = input.role === 'APPROVER' ? 'APPROVER' : 'REQUESTER';
  const approvalLimit =
    role === 'APPROVER' ? (input.approvalLimit ?? DEFAULT_APPROVER_LIMIT) : undefined;

  const user = await createUser({
    name: input.name,
    email: input.email,
    password: input.password,
    department: input.department,
    role,
    approvalLimit,
  });

  return issueSession(user, false);
}

export async function login(input: LoginInput): Promise<Session> {
  const record = await prisma.user.findUnique({
    where: { email: input.email },
    select: { ...safeUserSelect, passwordHash: true },
  });

  if (!record) {
    await verifyAgainstDummy(input.password);
    throw AppError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const { passwordHash, ...user } = record;
  if (!(await verifyPassword(input.password, passwordHash))) {
    throw AppError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password.');
  }
  return issueSession(user, input.rememberMe);
}