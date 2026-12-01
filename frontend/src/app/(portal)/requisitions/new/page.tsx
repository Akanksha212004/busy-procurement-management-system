'use client';

import { RouteGuard } from '@/src/components/layout';
import { RequisitionForm } from '@/src/components/requisitions/RequisitionForm';

export default function CreateRequisitionPage() {
  return (
    <RouteGuard allowedRoles={['REQUESTER']}>
      <RequisitionForm mode="create" />
    </RouteGuard>
  );
}
