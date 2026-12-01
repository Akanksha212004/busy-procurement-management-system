'use client';

import { useEffect, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  approvalDecisionReasonSchema,
  type ApprovalDecisionReasonValues,
} from '@/src/schemas';
import { Icon } from './Icon';
import { Button, TextareaInput } from './FormControls';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  maxWidthClassName?: string;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidthClassName = 'max-w-lg',
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-space-md bg-inverse-surface/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidthClassName} bg-surface-container-lowest rounded-card shadow-xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-space-lg py-space-md bg-surface-container-low flex items-start justify-between gap-space-md">
          <div>
            <h2 id="modal-title" className="text-headline-sm text-on-surface">
              {title}
            </h2>
            {subtitle && (
              <p className="text-body-sm text-on-surface-variant mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer"
          >
            <Icon name="close" className="text-lg" />
          </button>
        </div>

        <div className="p-space-lg">{children}</div>

        {footer && (
          <div className="px-space-lg py-space-md bg-surface-container-low flex items-center justify-end gap-space-sm">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export interface ActionReasonModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  label: string;
  placeholder: string;
  confirmLabel: string;
  confirmVariant?: 'primary' | 'danger' | 'primary-container';
  submitting?: boolean;
  onConfirm: (reason: string) => void;
}

export function ActionReasonModal({
  open,
  onClose,
  title,
  subtitle,
  label,
  placeholder,
  confirmLabel,
  confirmVariant = 'danger',
  submitting = false,
  onConfirm,
}: ActionReasonModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ApprovalDecisionReasonValues>({
    resolver: zodResolver(approvalDecisionReasonSchema),
    defaultValues: { reason: '' },
  });

  useEffect(() => {
    if (open) reset({ reason: '' });
  }, [open, reset]);

  const submitReason = handleSubmit((data) => {
    onConfirm(data.reason.trim());
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      footer={
        <>
          <Button variant="subtle" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant={confirmVariant}
            disabled={submitting}
            onClick={() => void submitReason()}
          >
            {submitting ? 'Submitting...' : confirmLabel}
          </Button>
        </>
      }
    >
      <form onSubmit={submitReason} className="flex flex-col gap-space-xs">
        <label
          htmlFor="action-reason-input"
          className="text-label-md text-on-surface"
        >
          {label} <span className="text-error">*</span>
        </label>
        <TextareaInput
          id="action-reason-input"
          rows={3}
          placeholder={placeholder}
          hasError={Boolean(errors.reason)}
          {...register('reason')}
        />
        {errors.reason && (
          <p className="text-label-sm text-error" role="alert">
            {errors.reason.message}
          </p>
        )}
      </form>
    </Modal>
  );
}
