// import { z } from 'zod';

// /** bcrypt silently ignores everything after 72 bytes, so reject longer passwords outright. */
// const BCRYPT_MAX_BYTES = 72;

// const emailField = z
//   .string({ error: 'Email is required.' })
//   .trim()
//   .toLowerCase()
//   .min(1, 'Email is required.')
//   .max(254, 'Email must be 254 characters or fewer.')
//   .pipe(z.email('Enter a valid email address.'));

// const maxBytes = (value: string) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES;

// /** Same complexity rules as the frontend's `changePasswordSchema`. */
// export const newPasswordSchema = z
//   .string({ error: 'Password is required.' })
//   .min(8, 'Password must be at least 8 characters.')
//   .refine(maxBytes, `Password must be at most ${BCRYPT_MAX_BYTES} bytes.`)
//   .regex(/[A-Z]/, 'Include at least one uppercase letter.')
//   .regex(/[a-z]/, 'Include at least one lowercase letter.')
//   .regex(/[0-9]/, 'Include at least one number.');

// const nameField = z
//   .string({ error: 'Name is required.' })
//   .trim()
//   .min(2, 'Full name must be at least 2 characters.')
//   .max(100, 'Full name must be 100 characters or fewer.');

// /** Optional free-text department; stored as '' when omitted. */
// const departmentField = z
//   .string({ error: 'Department must be text.' })
//   .trim()
//   .max(100, 'Department must be 100 characters or fewer.')
//   .optional()
//   .default('');

// /**
//  * Public self-registration. `strictObject` means any extra key — notably
//  * `role` or `approvalLimit` — is rejected with a 400 rather than silently
//  * ignored, so a client can never believe it provisioned an approver.
//  */
// export const registerSchema = z.strictObject({
//   name: nameField,
//   email: emailField,
//   password: newPasswordSchema,
//   department: departmentField,
// });

// /** Login does not re-apply the complexity policy: existing passwords must keep working. */
// export const loginSchema = z.object({
//   email: emailField,
//   password: z
//     .string({ error: 'Password is required.' })
//     .min(1, 'Password is required.')
//     .refine(maxBytes, `Password must be at most ${BCRYPT_MAX_BYTES} bytes.`),
//   rememberMe: z.boolean().optional().default(false),
// });

// /** Decimal string with at most 12 integer digits and 2 fraction digits (matches DECIMAL(14,2)). */
// export const approvalLimitSchema = z
//   .string({ error: 'Approval limit is required for approvers.' })
//   .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Approval limit must be a non-negative amount with at most 2 decimals.');

// /** Used only by the operator provisioning script — never exposed over HTTP. */
// export const provisionUserSchema = z
//   .object({
//     name: nameField,
//     email: emailField,
//     password: newPasswordSchema,
//     role: z.enum(['REQUESTER', 'APPROVER']),
//     department: departmentField,
//     approvalLimit: approvalLimitSchema.optional(),
//   })
//   .superRefine((value, ctx) => {
//     if (value.role === 'APPROVER' && value.approvalLimit === undefined) {
//       ctx.addIssue({ code: 'custom', path: ['approvalLimit'], message: 'Approvers require an approval limit.' });
//     }
//     if (value.role === 'REQUESTER' && value.approvalLimit !== undefined) {
//       ctx.addIssue({ code: 'custom', path: ['approvalLimit'], message: 'Requesters cannot have an approval limit.' });
//     }
//   });

// export type RegisterInput = z.infer<typeof registerSchema>;
// export type LoginInput = z.infer<typeof loginSchema>;
// export type ProvisionUserInput = z.infer<typeof provisionUserSchema>;




import { z } from 'zod';

/** bcrypt silently ignores everything after 72 bytes, so reject longer passwords outright. */
const BCRYPT_MAX_BYTES = 72;

const emailField = z
  .string({ error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .min(1, 'Email is required.')
  .max(254, 'Email must be 254 characters or fewer.')
  .pipe(z.email('Enter a valid email address.'));

const maxBytes = (value: string) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES;

/** Same complexity rules as the frontend's `changePasswordSchema`. */
export const newPasswordSchema = z
  .string({ error: 'Password is required.' })
  .min(8, 'Password must be at least 8 characters.')
  .refine(maxBytes, `Password must be at most ${BCRYPT_MAX_BYTES} bytes.`)
  .regex(/[A-Z]/, 'Include at least one uppercase letter.')
  .regex(/[a-z]/, 'Include at least one lowercase letter.')
  .regex(/[0-9]/, 'Include at least one number.');

const nameField = z
  .string({ error: 'Name is required.' })
  .trim()
  .min(2, 'Full name must be at least 2 characters.')
  .max(100, 'Full name must be 100 characters or fewer.');

/** Optional free-text department; stored as '' when omitted. */
const departmentField = z
  .string({ error: 'Department must be text.' })
  .trim()
  .max(100, 'Department must be 100 characters or fewer.')
  .optional()
  .default('');

/** Decimal string with at most 12 integer digits and 2 fraction digits (matches DECIMAL(14,2)). */
export const approvalLimitSchema = z
  .string({ error: 'Approval limit is required for approvers.' })
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Approval limit must be a non-negative amount with at most 2 decimals.');

/**
 * Self-registration schema supporting both Requester and Approver roles.
 */
export const registerSchema = z.strictObject({
  name: nameField,
  email: emailField,
  password: newPasswordSchema,
  department: departmentField,
  role: z.enum(['REQUESTER', 'APPROVER']).optional().default('REQUESTER'),
  approvalLimit: approvalLimitSchema.optional(),
});

/** Login does not re-apply the complexity policy: existing passwords must keep working. */
export const loginSchema = z.object({
  email: emailField,
  password: z
    .string({ error: 'Password is required.' })
    .min(1, 'Password is required.')
    .refine(maxBytes, `Password must be at most ${BCRYPT_MAX_BYTES} bytes.`),
  rememberMe: z.boolean().optional().default(false),
});

/** Used only by the operator provisioning script — never exposed over HTTP. */
export const provisionUserSchema = z
  .object({
    name: nameField,
    email: emailField,
    password: newPasswordSchema,
    role: z.enum(['REQUESTER', 'APPROVER']),
    department: departmentField,
    approvalLimit: approvalLimitSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.role === 'APPROVER' && value.approvalLimit === undefined) {
      ctx.addIssue({ code: 'custom', path: ['approvalLimit'], message: 'Approvers require an approval limit.' });
    }
    if (value.role === 'REQUESTER' && value.approvalLimit !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['approvalLimit'], message: 'Requesters cannot have an approval limit.' });
    }
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProvisionUserInput = z.infer<typeof provisionUserSchema>;