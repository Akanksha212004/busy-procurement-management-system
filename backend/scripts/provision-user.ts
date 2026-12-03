/**
 * Operator-only account provisioning. This is the ONLY way to create an APPROVER
 * (or to set an approval limit): it needs shell access to the deployment and its
 * DATABASE_URL, and is not reachable over HTTP.
 *
 *   PROVISION_PASSWORD='S3cretPass' npm run provision:user -- \
 *     --name "Dana Approver" --email dana@company.com --role APPROVER --limit 25000.00
 *
 * If PROVISION_PASSWORD is not set you are prompted (input hidden).
 * The password is never accepted as a CLI argument (shell history / `ps`).
 */
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { prisma } from '../src/lib/prisma';
import { provisionUserSchema } from '../src/schemas/auth.schema';
import { createUser } from '../src/services/auth.service';
import { AppError } from '../src/utils/errors';
import { zodIssuesToDetails } from '../src/utils/zod';

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    let muted = false;
    const output = new Writable({
      write(chunk, _enc, cb) {
        if (!muted) process.stdout.write(chunk);
        cb();
      },
    });
    const rl = createInterface({ input: process.stdin, output, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      email: { type: 'string' },
      role: { type: 'string', default: 'REQUESTER' },
      limit: { type: 'string' },
      department: { type: 'string' },
    },
  });

  const password = process.env.PROVISION_PASSWORD ?? (await promptHidden('Password: '));

  const parsed = provisionUserSchema.safeParse({
    name: values.name,
    email: values.email,
    password,
    role: values.role?.toUpperCase(),
    approvalLimit: values.limit,
    department: values.department,
  });
  if (!parsed.success) {
    console.error('Invalid input:');
    for (const [field, messages] of Object.entries(zodIssuesToDetails(parsed.error))) {
      console.error(`  ${field}: ${messages.join(' ')}`);
    }
    process.exitCode = 1;
    return;
  }

  const user = await createUser(parsed.data);
  console.log(
    `Created ${user.role} ${user.email} (id ${user.id})` +
      (user.approvalLimit ? ` with approval limit ${user.approvalLimit.toFixed(2)}` : ''),
  );
}

main()
  .catch((error: unknown) => {
    if (error instanceof AppError) {
      console.error(`${error.code}: ${error.message}`);
    } else {
      console.error('Provisioning failed:', error instanceof Error ? error.message : error);
    }
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
