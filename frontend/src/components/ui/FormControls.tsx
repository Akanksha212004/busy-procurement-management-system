import {
  forwardRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Icon } from './Icon';

export interface FormFieldProps {
  label: string;
  htmlFor: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}

export function FormField({
  label,
  htmlFor,
  required,
  error,
  hint,
  children,
  className = '',
}: FormFieldProps) {
  return (
    <div className={`flex flex-col gap-space-xs ${className}`.trim()}>
      <label htmlFor={htmlFor} className="text-label-md text-on-surface">
        {label}
        {required && <span className="ml-0.5 text-error">*</span>}
      </label>
      {children}
      {error && (
        <p className="text-label-sm text-error" role="alert">
          {error}
        </p>
      )}
      {!error && hint && (
        <p className="text-label-sm text-on-surface-variant">{hint}</p>
      )}
    </div>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  leadingIcon?: string;
  trailingSlot?: ReactNode;
  hasError?: boolean;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  function TextInput(
    { leadingIcon, trailingSlot, hasError = false, className = '', ...props },
    ref
  ) {
    return (
      <div className="relative flex items-center">
        {leadingIcon && (
          <Icon
            name={leadingIcon}
            className="text-on-surface-variant absolute left-3 text-[18px] pointer-events-none"
          />
        )}
        <input
          ref={ref}
          aria-invalid={hasError || undefined}
          className={`w-full h-10 ${leadingIcon ? 'pl-10' : 'px-space-md'} ${
            trailingSlot ? 'pr-10' : 'pr-space-md'
          } rounded-xl bg-surface-container-low text-on-surface text-body-md placeholder:text-outline focus:outline-none focus:bg-surface-container-lowest focus:ring-2 ${
            hasError
              ? 'ring-2 ring-error/40 focus:ring-error/50'
              : 'focus:ring-primary/20'
          } focus:shadow-sm transition-all disabled:opacity-60 disabled:cursor-not-allowed ${className}`.trim()}
          {...props}
        />
        {trailingSlot && (
          <div className="absolute right-2.5 flex items-center">
            {trailingSlot}
          </div>
        )}
      </div>
    );
  }
);

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectInputProps
  extends SelectHTMLAttributes<HTMLSelectElement> {
  options: SelectOption[];
  placeholderOption?: string;
  hasError?: boolean;
}

export const SelectInput = forwardRef<HTMLSelectElement, SelectInputProps>(
  function SelectInput(
    { options, placeholderOption, hasError = false, className = '', ...props },
    ref
  ) {
    return (
      <div className="relative">
        <select
          ref={ref}
          aria-invalid={hasError || undefined}
          className={`w-full h-10 px-space-md pr-10 rounded-xl bg-surface-container-low text-on-surface text-body-md appearance-none focus:outline-none focus:bg-surface-container-lowest focus:ring-2 ${
            hasError
              ? 'ring-2 ring-error/40 focus:ring-error/50'
              : 'focus:ring-primary/20'
          } focus:shadow-sm transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${className}`.trim()}
          {...props}
        >
          {placeholderOption && <option value="">{placeholderOption}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <Icon
          name="expand_more"
          className="text-on-surface-variant absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-lg"
        />
      </div>
    );
  }
);

export interface TextareaInputProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const TextareaInput = forwardRef<
  HTMLTextAreaElement,
  TextareaInputProps
>(function TextareaInput({ hasError = false, className = '', ...props }, ref) {
  return (
    <textarea
      ref={ref}
      aria-invalid={hasError || undefined}
      className={`w-full p-space-md rounded-xl bg-surface-container-low text-on-surface text-body-md placeholder:text-outline focus:outline-none focus:bg-surface-container-lowest focus:ring-2 ${
        hasError
          ? 'ring-2 ring-error/40 focus:ring-error/50'
          : 'focus:ring-primary/20'
      } focus:shadow-sm transition-all resize-none disabled:opacity-60 disabled:cursor-not-allowed ${className}`.trim()}
      {...props}
    />
  );
});

export type ButtonVariant =
  | 'primary'
  | 'primary-container'
  | 'secondary'
  | 'surface'
  | 'subtle'
  | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  icon?: string;
  iconPosition?: 'left' | 'right';
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-container shadow-sm',
  'primary-container':
    'bg-primary-container text-on-primary hover:bg-primary shadow-sm',
  secondary:
    'bg-secondary-container text-on-secondary-fixed hover:bg-primary-fixed',
  surface:
    'bg-surface-container-lowest text-on-surface shadow-sm hover:bg-surface-container-low',
  subtle:
    'bg-surface-container-low text-on-surface hover:bg-surface-container-high',
  danger:
    'bg-error-container text-on-error-container hover:bg-error hover:text-on-error',
};

const BUTTON_SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'px-space-sm py-1.5 text-label-md rounded-lg',
  md: 'px-space-md py-space-sm text-label-lg rounded-xl',
};

export function Button({
  variant = 'primary-container',
  size = 'md',
  icon,
  iconPosition = 'left',
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-space-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`.trim()}
      {...props}
    >
      {icon && iconPosition === 'left' && (
        <Icon name={icon} className="text-lg" />
      )}
      {children}
      {icon && iconPosition === 'right' && (
        <Icon name={icon} className="text-lg" />
      )}
    </button>
  );
}
