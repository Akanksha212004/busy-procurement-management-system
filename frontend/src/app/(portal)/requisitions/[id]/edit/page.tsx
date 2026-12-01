'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { RouteGuard } from '@/src/components/layout';
import { RequisitionForm } from '@/src/components/requisitions/RequisitionForm';
import {
  ErrorState,
  Icon,
  LoadingTableSkeleton,
} from '@/src/components/ui';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import { canEditRequisition } from '@/src/lib/requisitionStatus';
import type { Requisition } from '@/src/types';

function EditRequisitionContent() {
  const { id } = useParams<{ id: string }>();
  const [requisition, setRequisition] = useState<Requisition | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRequisition = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const response = await requisitionsService.getById(id);
      setRequisition(response.data);
    } catch (err) {
      setRequisition(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadRequisition();
  }, [loadRequisition]);

  if (loading) {
    return (
      <div className="bg-surface-container-lowest rounded-xl shadow-sm">
        <LoadingTableSkeleton rows={6} />
      </div>
    );
  }

  if (error || !requisition) {
    return (
      <ErrorState
        title="Unable to load requisition for editing"
        message={error ?? 'Requisition not found.'}
        endpoint={id ? `GET /requisitions/${id}` : undefined}
        onRetry={() => void loadRequisition()}
      />
    );
  }

  if (!canEditRequisition(requisition.status)) {
    return (
      <div className="bg-surface-container-lowest rounded-xl p-space-xl shadow-sm flex flex-col items-center text-center gap-space-sm max-w-xl mx-auto">
        <div className="w-12 h-12 rounded-xl bg-tertiary-fixed text-tertiary flex items-center justify-center">
          <Icon name="lock" className="text-2xl" />
        </div>
        <h2 className="text-headline-sm text-on-surface">
          Requisition Cannot Be Edited
        </h2>
        <p className="text-body-md text-on-surface-variant">
          Only requisitions in <strong>Draft</strong> or{' '}
          <strong>Changes Requested</strong> status can be edited.
        </p>
        <Link
          href={`/requisitions/${encodeURIComponent(requisition.id)}`}
          className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors mt-space-xs"
        >
          <Icon name="arrow_back" className="text-lg" />
          Back to Requisition Details
        </Link>
      </div>
    );
  }

  return <RequisitionForm mode="edit" existingRequisition={requisition} />;
}

export default function EditRequisitionPage() {
  return (
    <RouteGuard allowedRoles={['REQUESTER']}>
      <EditRequisitionContent />
    </RouteGuard>
  );
}
