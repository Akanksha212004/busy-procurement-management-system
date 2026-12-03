'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  requisitionFormSchema,
  type RequisitionFormValues,
} from '@/src/schemas';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type {
  Requisition,
  RequisitionPriority,
  RequisitionWritePayload,
} from '@/src/types';
import {
  Button,
  FormField,
  Icon,
  SelectInput,
  StatusBadge,
  TextareaInput,
  TextInput,
  useToast,
} from '@/src/components/ui';
import { formatCurrency } from '@/src/lib/format';
import { toDateInputValue } from '@/src/lib/dates';

const PRIORITY_OPTIONS: Array<{ value: RequisitionPriority; label: string }> = [
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' },
  { value: 'URGENT', label: 'Urgent' },
];

export interface RequisitionFormProps {
  mode: 'create' | 'edit';
  existingRequisition?: Requisition | null;
}

export function RequisitionForm({
  mode,
  existingRequisition,
}: RequisitionFormProps) {
  const router = useRouter();
  const { showToast } = useToast();

  const [submitAction, setSubmitAction] = useState<'DRAFT' | 'SUBMIT' | null>(
    null
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const defaultValues = useMemo<RequisitionFormValues>(() => {
    if (mode === 'edit' && existingRequisition) {
      const existingLines = existingRequisition.lineItems ?? [];
      return {
        title: existingRequisition.title,
        description: existingRequisition.description ?? '',
        vendorName: existingRequisition.vendorName ?? '',
        department: existingRequisition.department ?? '',
        priority: existingRequisition.priority ?? 'MEDIUM',
        neededBy: existingRequisition.neededBy
          ? toDateInputValue(existingRequisition.neededBy)
          : '',
        lineItems:
          existingLines.length > 0
            ? existingLines.map((item) => ({
                serverId: item.id,
                itemName: item.itemName,
                description: item.description ?? '',
                quantity: item.quantity,
                unit: item.unit || 'EA',
                unitPrice: item.unitPrice,
              }))
            : [
                {
                  itemName: '',
                  description: '',
                  quantity: 1,
                  unit: 'EA',
                  unitPrice: 0,
                },
              ],
      };
    }
    return {
      title: '',
      description: '',
      vendorName: '',
      department: '',
      priority: 'MEDIUM',
      neededBy: '',
      lineItems: [
        {
          itemName: '',
          description: '',
          quantity: 1,
          unit: 'EA',
          unitPrice: 0,
        },
      ],
    };
  }, [mode, existingRequisition]);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RequisitionFormValues>({
    resolver: zodResolver(requisitionFormSchema),
    defaultValues,
  });

  useEffect(() => {
    reset(defaultValues);
  }, [defaultValues, reset]);

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'lineItems',
  });

  const watchedLineItems = useWatch({ control, name: 'lineItems' });

  const totalAmount = useMemo(() => {
    return (watchedLineItems ?? []).reduce((sum, item) => {
      const qty = Number(item?.quantity) || 0;
      const price = Number(item?.unitPrice) || 0;
      return sum + qty * price;
    }, 0);
  }, [watchedLineItems]);

  const submitForm = (shouldSubmit: boolean) =>
    handleSubmit(async (values) => {
      setSubmitError(null);
      setSubmitAction(shouldSubmit ? 'SUBMIT' : 'DRAFT');

      const payload: RequisitionWritePayload = {
        title: values.title,
        description: values.description || undefined,
        vendorName: values.vendorName || undefined,
        department: values.department || undefined,
        priority: values.priority,
        neededBy: values.neededBy ? values.neededBy : null,
        lineItems: values.lineItems.map((item) => ({
          ...(item.serverId ? { id: item.serverId } : {}),
          itemName: item.itemName,
          description: item.description || undefined,
          quantity: Number(item.quantity),
          unit: item.unit || 'EA',
          unitPrice: Number(item.unitPrice),
        })),
      };

      try {
        let saved: Requisition;
        if (mode === 'edit' && existingRequisition) {
          const updated = await requisitionsService.update(
            existingRequisition.id,
            payload
          );
          saved = updated.data;
        } else {
          const created = await requisitionsService.create(payload);
          saved = created.data;
        }

        if (shouldSubmit && saved.status === 'DRAFT') {
          const submitted = await requisitionsService.submit(saved.id);
          saved = submitted.data;
        }

        showToast({
          message: shouldSubmit
            ? `Requisition ${saved.requisitionNumber} submitted for approval.`
            : `Requisition ${saved.requisitionNumber} saved as draft.`,
          tone: 'success',
        });
        router.push(`/requisitions/${encodeURIComponent(saved.id)}`);
      } catch (err) {
        const message = getErrorMessage(err);
        setSubmitError(message);
        showToast({ message, tone: 'error' });
      } finally {
        setSubmitAction(null);
      }
    });

  return (
    <form
      className="flex flex-col w-full gap-space-lg"
      onSubmit={(e) => e.preventDefault()}
      noValidate
    >
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs min-w-0">
          <div className="flex items-center gap-space-sm text-label-md text-on-surface-variant">
            <Link
              href="/requisitions"
              className="hover:text-primary transition-colors"
            >
              Requisitions
            </Link>
            <span className="text-outline">/</span>
            <span className="text-on-surface text-label-lg">
              {mode === 'edit' && existingRequisition
                ? `Edit ${existingRequisition.requisitionNumber}`
                : 'New Requisition'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-space-md">
            <h1 className="text-headline-lg text-on-surface tracking-tight">
              {mode === 'edit'
                ? 'Edit Purchase Requisition'
                : 'Create Purchase Requisition'}
            </h1>
            <StatusBadge
              status={existingRequisition?.status ?? 'DRAFT'}
              labelOverride={
                existingRequisition?.status ? undefined : 'Draft'
              }
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <Button
            variant="surface"
            icon="save"
            disabled={submitAction !== null}
            onClick={() => void submitForm(false)()}
          >
            {submitAction === 'DRAFT' ? 'Saving...' : 'Save as Draft'}
          </Button>
          <Button
            variant="primary-container"
            icon="send"
            disabled={submitAction !== null}
            onClick={() => void submitForm(true)()}
          >
            {submitAction === 'SUBMIT'
              ? 'Submitting...'
              : 'Submit for Approval'}
          </Button>
        </div>
      </div>

      {submitError && (
        <div
          role="alert"
          className="bg-error-container text-on-error-container px-space-md py-space-sm rounded-xl flex items-center justify-between gap-space-md"
        >
          <div className="flex items-center gap-space-sm">
            <Icon name="error_outline" className="text-lg shrink-0" />
            <span className="text-body-sm">{submitError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSubmitError(null)}
            aria-label="Dismiss error"
            className="p-1 rounded-lg hover:bg-error/10 cursor-pointer"
          >
            <Icon name="close" className="text-base" />
          </button>
        </div>
      )}

      {/* Section 01: General Information */}
      <section className="bg-surface-container-lowest rounded-card shadow-sm p-space-lg flex flex-col gap-space-lg">
        <div className="flex items-center justify-between gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="px-space-sm py-space-xs rounded-lg bg-primary-fixed text-on-primary-fixed text-label-sm">
              01
            </span>
            <h2 className="text-headline-sm text-on-surface">
              General Information
            </h2>
          </div>
          <span className="text-label-sm text-on-surface-variant uppercase">
            Required Fields *
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-space-lg">
          <FormField
            label="Requisition Title"
            htmlFor="req-title"
            required
            error={errors.title?.message}
            className="md:col-span-6"
          >
            <TextInput
              id="req-title"
              placeholder="e.g., Q3 Engineering Workstation Upgrade"
              hasError={Boolean(errors.title)}
              {...register('title')}
            />
          </FormField>

          <FormField
            label="Vendor Name"
            htmlFor="req-vendor"
            error={errors.vendorName?.message}
            className="md:col-span-6"
          >
            <TextInput
              id="req-vendor"
              placeholder="e.g., Acme Hardware Supply"
              hasError={Boolean(errors.vendorName)}
              {...register('vendorName')}
            />
          </FormField>

          <FormField
            label="Department"
            htmlFor="req-dept"
            error={errors.department?.message}
            className="md:col-span-4"
          >
            <TextInput
              id="req-dept"
              placeholder="e.g., Engineering"
              hasError={Boolean(errors.department)}
              {...register('department')}
            />
          </FormField>

          <FormField
            label="Priority"
            htmlFor="req-priority"
            required
            error={errors.priority?.message}
            className="md:col-span-4"
          >
            <SelectInput
              id="req-priority"
              hasError={Boolean(errors.priority)}
              options={PRIORITY_OPTIONS}
              {...register('priority')}
            />
          </FormField>

          <FormField
            label="Needed-By Date"
            htmlFor="req-date"
            error={errors.neededBy?.message}
            className="md:col-span-4"
          >
            <TextInput
              id="req-date"
              type="date"
              hasError={Boolean(errors.neededBy)}
              {...register('neededBy')}
            />
          </FormField>

          <FormField
            label="Description / Business Justification"
            htmlFor="req-desc"
            error={errors.description?.message}
            className="md:col-span-12"
          >
            <TextareaInput
              id="req-desc"
              rows={3}
              placeholder="Provide context on business need, project alignment, or urgency..."
              hasError={Boolean(errors.description)}
              {...register('description')}
            />
          </FormField>
        </div>
      </section>

      {/* Section 02: Line Items */}
      <section className="bg-surface-container-lowest rounded-card shadow-sm p-space-lg flex flex-col gap-space-lg">
        <div className="flex flex-wrap items-center justify-between gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="px-space-sm py-space-xs rounded-lg bg-primary-fixed text-on-primary-fixed text-label-sm">
              02
            </span>
            <h2 className="text-headline-sm text-on-surface">Line Items</h2>
            <span className="ml-space-xs px-space-sm py-space-xs rounded-full bg-surface-container text-on-surface-variant text-label-sm tabular-nums">
              {fields.length} {fields.length === 1 ? 'Item' : 'Items'}
            </span>
          </div>
          <Button
            variant="secondary"
            icon="add"
            onClick={() =>
              append({
                itemName: '',
                description: '',
                quantity: 1,
                unit: 'EA',
                unitPrice: 0,
              })
            }
          >
            Add Line Item
          </Button>
        </div>

        {errors.lineItems?.message && (
          <p className="text-label-sm text-error" role="alert">
            {errors.lineItems.message}
          </p>
        )}

        <div className="w-full overflow-x-auto rounded-xl bg-surface-container-low/50">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="bg-surface-container-low">
                <th className="py-space-sm px-space-md text-label-sm text-on-surface-variant uppercase">
                  Item Name &amp; Notes *
                </th>
                <th className="py-space-sm px-space-md text-label-sm text-on-surface-variant uppercase w-28">
                  Unit
                </th>
                <th className="py-space-sm px-space-md text-label-sm text-on-surface-variant uppercase w-28">
                  Quantity
                </th>
                <th className="py-space-sm px-space-md text-label-sm text-on-surface-variant uppercase w-36">
                  Unit Price ($)
                </th>
                <th className="py-space-sm px-space-md text-label-sm text-on-surface-variant uppercase text-right w-36">
                  Total
                </th>
                <th className="py-space-sm px-space-md text-label-sm text-on-surface-variant uppercase text-center w-16">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {fields.map((field, index) => {
                const rowItem = watchedLineItems?.[index];
                const rowTotal =
                  (Number(rowItem?.quantity) || 0) *
                  (Number(rowItem?.unitPrice) || 0);
                const rowErrors = errors.lineItems?.[index];

                return (
                  <tr
                    key={field.id}
                    className="bg-surface-container-lowest hover:bg-surface-container-low/60 transition-colors align-top border-t border-surface-container"
                  >
                    <td className="py-space-sm px-space-md">
                      <div className="flex flex-col gap-1">
                        <input
                          type="text"
                          placeholder="Enter item name..."
                          aria-label={`Line item ${index + 1} name`}
                          className="text-title-md text-on-surface bg-surface-container-low/60 focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 rounded-lg px-space-sm py-1.5"
                          {...register(`lineItems.${index}.itemName`)}
                        />
                        {rowErrors?.itemName && (
                          <span className="text-label-sm text-error">
                            {rowErrors.itemName.message}
                          </span>
                        )}
                        <input
                          type="text"
                          placeholder="Optional item notes / specs..."
                          aria-label={`Line item ${index + 1} description`}
                          className="text-label-sm text-on-surface-variant bg-transparent focus:outline-none focus:bg-surface-container-low rounded-lg px-space-sm py-1"
                          {...register(`lineItems.${index}.description`)}
                        />
                        {rowErrors?.description && (
                          <span className="text-label-sm text-error">
                            {rowErrors.description.message}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-space-sm px-space-md">
                      <input
                        type="text"
                        placeholder="EA"
                        aria-label={`Line item ${index + 1} unit`}
                        className="w-20 h-9 px-space-sm rounded-xl bg-surface-container-low text-on-surface text-body-sm focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20"
                        {...register(`lineItems.${index}.unit`)}
                      />
                      {rowErrors?.unit && (
                        <span className="block text-label-sm text-error mt-1">
                          {rowErrors.unit.message}
                        </span>
                      )}
                    </td>

                    <td className="py-space-sm px-space-md">
                      <input
                        type="number"
                        min={0.001}
                        step="any"
                        aria-label={`Line item ${index + 1} quantity`}
                        className="w-20 h-9 px-space-sm rounded-xl bg-surface-container-low text-on-surface text-body-md tabular-nums focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20"
                        {...register(`lineItems.${index}.quantity`, {
                          valueAsNumber: true,
                        })}
                      />
                      {rowErrors?.quantity && (
                        <span className="block text-label-sm text-error mt-1">
                          {rowErrors.quantity.message}
                        </span>
                      )}
                    </td>

                    <td className="py-space-sm px-space-md">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        aria-label={`Line item ${index + 1} unit price`}
                        className="w-28 h-9 px-space-sm rounded-xl bg-surface-container-low text-on-surface text-body-md tabular-nums focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20"
                        {...register(`lineItems.${index}.unitPrice`, {
                          valueAsNumber: true,
                        })}
                      />
                      {rowErrors?.unitPrice && (
                        <span className="block text-label-sm text-error mt-1">
                          {rowErrors.unitPrice.message}
                        </span>
                      )}
                    </td>

                    <td className="py-space-sm px-space-md text-right text-title-md text-on-surface tabular-nums pt-4">
                      {formatCurrency(rowTotal)}
                    </td>

                    <td className="py-space-sm px-space-md text-center pt-2.5">
                      <button
                        type="button"
                        disabled={fields.length <= 1}
                        onClick={() => remove(index)}
                        title="Remove line item"
                        aria-label={`Remove line item ${index + 1}`}
                        className="p-space-xs rounded-lg text-on-surface-variant hover:bg-error-container hover:text-on-error-container transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Icon name="delete" className="text-lg" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Bottom Summary Box */}
        <div className="flex flex-col md:flex-row items-start md:items-end justify-between gap-space-lg pt-space-sm">
          <div className="flex items-center gap-space-sm px-space-md py-space-sm rounded-xl bg-surface-container-low text-on-surface-variant text-body-sm">
            <Icon name="verified_user" className="text-lg text-primary" />
            <span>
              Line totals and approval thresholds are validated by the server
              upon submission.
            </span>
          </div>
          <div className="w-full md:w-80 bg-surface-container-low rounded-xl p-space-md flex items-center justify-between">
            <span className="text-title-lg text-on-surface">Total Amount</span>
            <span className="text-headline-md text-primary tabular-nums">
              {formatCurrency(totalAmount)}
            </span>
          </div>
        </div>
      </section>
    </form>
  );
}