import { Prisma } from '../../src/generated/prisma/client';
import { prisma } from '../../src/lib/prisma';
import { createUser } from '../../src/services/auth.service';

export const REQUESTER_PASSWORD = 'Requester1Pass';
export const APPROVER_PASSWORD = 'Approver1Pass';

export async function resetDatabase(): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`TRUNCATE TABLE "requisition_alert_dismissals", "requisition_receipt_lines", "requisition_receipts", "requisition_audit_events", "requisition_line_items", "requisitions", "users" RESTART IDENTITY CASCADE`);
}

export function makeRequester(email = 'rita.requester@example.com') {
  return createUser({ name: 'Rita Requester', email, password: REQUESTER_PASSWORD, role: 'REQUESTER' });
}

export function makeApprover(email = 'alan.approver@example.com', approvalLimit = '25000.50') {
  return createUser({ name: 'Alan Approver', email, password: APPROVER_PASSWORD, role: 'APPROVER', approvalLimit });
}
