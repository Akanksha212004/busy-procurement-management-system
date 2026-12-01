'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  LINE_ITEM_CATEGORIES,
  requisitionFormSchema,
  type RequisitionFormValues,
} from '@/src/schemas';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type {
  CreateRequisitionPayload,
  Department,
  Requisition,
  Vendor,
} from '@/src/types';
import {
  BackendConnectionBanner,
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

const ESTIMATED_TAX_RATE = 0.0825;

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

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [submitAction, setSubmitAction] = useState<'DRAFT' | 'SUBMIT' | null>(
    null
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadCatalogs = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const [vendorsRes, deptsRes] = await Promise.all([
        requisitionsService.listVendors(),
        requisitionsService.listDepartments(),
      ]);
      setVendors(vendorsRes.data);
      setDepartments(deptsRes.data);
    } catch (err) {
      setVendors([]);
      setDepartments([]);
      setCatalogError(getErrorMessage(err));
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalogs();
  }, [loadCatalogs]);

  const defaultValues = useMemo<RequisitionFormValues>(() => {
    if (mode === 'edit' && existingRequisition) {
      return {
        title: existingRequisition.title,
        vendorId: existingRequisition.vendorId,
        neededByDate: toDateInputValue(existingRequisition.neededByDate),
        departmentId: existingRequisition.departmentId,
        justification: existingRequisition.justification,
        lineItems:
          existingRequisition.lineItems.length > 0
            ? existingRequisition.lineItems.map((item) => ({
                sku: item.sku,
                name: item.name,
                description: item.description ?? '',
                category: item.category,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
              }))
            : [
                {
                  sku: '',
                  name: '',
                  description: '',
                  category: 'IT Hardware',
                  quantity: 1,
                  unitPrice: 0,
                },
              ],
      };
    }
    return {
      title: '',
      vendorId: '',
      neededByDate: '',
      departmentId: '',
      justification: '',
      lineItems: [
        {
          sku: '',
          name: '',
          description: '',
          category: 'IT Hardware',
          quantity: 1,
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
  const watchedDeptId = useWatch({ control, name: 'departmentId' });

  const selectedDepartment = useMemo(
    () => departments.find((d) => d.id === watchedDeptId) ?? null,
    [departments, watchedDeptId]
  );

  const totals = useMemo(() => {
    const subtotal = (watchedLineItems ?? []).reduce((sum, item) => {
      const qty = Number(item?.quantity) || 0;
      const price = Number(item?.unitPrice) || 0;
      return sum + qty * price;
    }, 0);
    const estimatedTax = subtotal * ESTIMATED_TAX_RATE;
    const grandTotal = subtotal + estimatedTax;
    return { subtotal, estimatedTax, grandTotal };
  }, [watchedLineItems]);

  const submitWithStatus = (targetStatus: 'DRAFT' | 'PENDING_APPROVAL') =>
    handleSubmit(async (values) => {
      setSubmitError(null);
      setSubmitAction(targetStatus === 'DRAFT' ? 'DRAFT' : 'SUBMIT');

      const payload: CreateRequisitionPayload = {
        title: values.title,
        vendorId: values.vendorId,
        neededByDate: values.neededByDate,
        departmentId: values.departmentId,
        justification: values.justification,
        status: targetStatus,
        lineItems: values.lineItems.map((item) => ({
          sku: item.sku,
          name: item.name,
          description: item.description,
          category: item.category,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
        })),
        subtotal: Number(totals.subtotal.toFixed(2)),
        estimatedTax: Number(totals.estimatedTax.toFixed(2)),
        grandTotal: Number(totals.grandTotal.toFixed(2)),
      };

      try {
        let saved: Requisition;
        if (mode === 'edit' && existingRequisition) {
          const updated = await requisitionsService.update(
            existingRequisition.id,
            payload
          );
          saved = updated.data;
          if (
            targetStatus === 'PENDING_APPROVAL' &&
            saved.status !== 'PENDING_APPROVAL'
          ) {
            const submitted = await requisitionsService.submitDraft(saved.id);
            saved = submitted.data;
          }
        } else {
          const res =
            targetStatus === 'DRAFT'
              ? await requisitionsService.saveDraft(payload)
              : await requisitionsService.create(payload);
          saved = res.data;
        }

        showToast({
          message:
            targetStatus === 'DRAFT'
              ? `Requisition ${saved.requisitionNumber} saved as draft.`
              : `Requisition ${saved.requisitionNumber} submitted for approval.`,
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
            onClick={() => void submitWithStatus('DRAFT')()}
          >
            {submitAction === 'DRAFT' ? 'Saving...' : 'Save as Draft'}
          </Button>
          <Button
            variant="primary-container"
            icon="send"
            disabled={submitAction !== null}
            onClick={() => void submitWithStatus('PENDING_APPROVAL')()}
          >
            {submitAction === 'SUBMIT'
              ? 'Submitting...'
              : 'Submit for Approval'}
          </Button>
        </div>
      </div>

      {catalogError && (
        <BackendConnectionBanner
          message={`Vendor and department catalogs could not be loaded: ${catalogError}`}
          onRetry={() => void loadCatalogs()}
          retrying={catalogLoading}
        />
      )}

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
            label="Preferred Vendor"
            htmlFor="req-vendor"
            required
            error={errors.vendorId?.message}
            hint={
              vendors.length === 0 && !catalogLoading
                ? 'Vendor catalog unavailable; enter a vendor ID or retry loading.'
                : undefined
            }
            className="md:col-span-6"
          >
            {vendors.length > 0 ? (
              <SelectInput
                id="req-vendor"
                placeholderOption="Select preferred vendor..."
                hasError={Boolean(errors.vendorId)}
                options={vendors.map((v) => ({
                  value: v.id,
                  label: `${v.name} (${v.code})`,
                }))}
                {...register('vendorId')}
              />
            ) : (
              <TextInput
                id="req-vendor"
                placeholder={
                  catalogLoading
                    ? 'Loading vendors from backend...'
                    : 'Enter vendor code or ID (e.g., VND-1042)'
                }
                disabled={catalogLoading}
                hasError={Boolean(errors.vendorId)}
                {...register('vendorId')}
              />
            )}
          </FormField>

          <FormField
            label="Needed-By Date"
            htmlFor="req-date"
            required
            error={errors.neededByDate?.message}
            className="md:col-span-4"
          >
            <TextInput
              id="req-date"
              type="date"
              hasError={Boolean(errors.neededByDate)}
              {...register('neededByDate')}
            />
          </FormField>

          <FormField
            label="Department / Cost Center"
            htmlFor="req-dept"
            required
            error={errors.departmentId?.message}
            className="md:col-span-4"
          >
            {departments.length > 0 ? (
              <SelectInput
                id="req-dept"
                placeholderOption="Select department / cost center..."
                hasError={Boolean(errors.departmentId)}
                options={departments.map((d) => ({
                  value: d.id,
                  label: `${d.name} (${d.code})`,
                }))}
                {...register('departmentId')}
              />
            ) : (
              <TextInput
                id="req-dept"
                placeholder={
                  catalogLoading
                    ? 'Loading departments...'
                    : 'Enter department / cost center ID'
                }
                disabled={catalogLoading}
                hasError={Boolean(errors.departmentId)}
                {...register('departmentId')}
              />
            )}
          </FormField>

          {/* Budget Utilization Indicator */}
          <div className="md:col-span-4 flex flex-col justify-end">
            <div className="h-10 px-space-md rounded-xl bg-surface-container-low flex items-center justify-between gap-space-sm">
              <span className="text-label-sm text-on-surface-variant uppercase truncate">
                {selectedDepartment
                  ? `${selectedDepartment.code} ${selectedDepartment.fiscalQuarter} Budget`
                  : 'Cost Center Budget'}
              </span>
              {selectedDepartment ? (
                <div className="flex items-center gap-space-sm shrink-0">
                  <div className="w-20 h-1.5 rounded-full bg-surface-container-high overflow-hidden">
                    <div
                      className="h-full bg-primary-container rounded-full"
                      style={{
                        width: `${Math.min(100, selectedDepartment.budgetUtilizationPct)}%`,
                      }}
                    />
                  </div>
                  <span className="text-label-md text-on-surface tabular-nums">
                    {selectedDepartment.budgetUtilizationPct}%
                  </span>
                </div>
              ) : (
                <span className="text-label-sm text-outline whitespace-nowrap">
                  Select cost center
                </span>
              )}
            </div>
          </div>

          <FormField
            label="Description / Business Justification"
            htmlFor="req-desc"
            required
            error={errors.justification?.message}
            className="md:col-span-12"
          >
            <TextareaInput
              id="req-desc"
              rows={3}
              placeholder="Provide context on business need, project alignment, or urgency..."
              hasError={Boolean(errors.justification)}
              {...register('justification')}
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
                sku: '',
                name: '',
                description: '',
                category: 'IT Hardware',
                quantity: 1,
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
                  Item Name &amp; SKU *
                </th>
                <th className="py-space-sm px-space-md text-label-sm text-on-surface-variant uppercase w-44">
                  Category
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
                          {...register(`lineItems.${index}.name`)}
                        />
                        {rowErrors?.name && (
                          <span className="text-label-sm text-error">
                            {rowErrors.name.message}
                          </span>
                        )}
                        <input
                          type="text"
                          placeholder="SKU (e.g. DL-U2723QE)"
                          aria-label={`Line item ${index + 1} SKU`}
                          className="text-label-sm text-on-surface-variant bg-transparent focus:outline-none focus:bg-surface-container-low rounded-lg px-space-sm py-1"
                          {...register(`lineItems.${index}.sku`)}
                        />
                        {rowErrors?.sku && (
                          <span className="text-label-sm text-error">
                            {rowErrors.sku.message}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-space-sm px-space-md">
                      <select
                        aria-label={`Line item ${index + 1} category`}
                        className="w-full h-9 px-space-sm rounded-xl bg-surface-container-low text-on-surface text-body-sm focus:outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer"
                        {...register(`lineItems.${index}.category`)}
                      >
                        {LINE_ITEM_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-space-sm px-space-md">
                      <input
                        type="number"
                        min={1}
                        step={1}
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
              Approval routing and threshold limits are enforced by your
              organization&apos;s procurement policy upon submission.
            </span>
          </div>
          <div className="w-full md:w-80 bg-surface-container-low rounded-xl p-space-md flex flex-col gap-space-sm">
            <div className="flex items-center justify-between">
              <span className="text-body-md text-on-surface-variant">
                Subtotal
              </span>
              <span className="text-title-md text-on-surface tabular-nums">
                {formatCurrency(totals.subtotal)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-body-md text-on-surface-variant">
                Estimated Tax (8.25%)
              </span>
              <span className="text-title-md text-on-surface tabular-nums">
                {formatCurrency(totals.estimatedTax)}
              </span>
            </div>
            <div className="h-px bg-surface-container-high my-space-xs" />
            <div className="flex items-center justify-between">
              <span className="text-title-lg text-on-surface">Grand Total</span>
              <span className="text-headline-md text-primary tabular-nums">
                {formatCurrency(totals.grandTotal)}
              </span>
            </div>
          </div>
        </div>
      </section>
    </form>
  );
}
