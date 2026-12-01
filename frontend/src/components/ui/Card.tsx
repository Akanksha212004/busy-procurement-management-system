import type { ReactNode } from 'react';
import { Icon } from './Icon';

export interface CardProps {
  children: ReactNode;
  className?: string;
  padding?: 'none' | 'md' | 'lg' | 'xl';
  radius?: 'xl' | 'card';
}

const PADDING_MAP: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  md: 'p-space-md',
  lg: 'p-space-lg',
  xl: 'p-space-xl',
};

export function Card({
  children,
  className = '',
  padding = 'lg',
  radius = 'xl',
}: CardProps) {
  return (
    <div
      className={`bg-surface-container-lowest ${radius === 'card' ? 'rounded-card' : 'rounded-xl'} shadow-sm ${PADDING_MAP[padding]} ${className}`.trim()}
    >
      {children}
    </div>
  );
}

export interface KpiCardProps {
  label: string;
  value: string | number;
  icon?: string;
  iconFilled?: boolean;
  iconTone?: 'primary' | 'secondary' | 'tertiary' | 'neutral' | 'error';
  badge?: ReactNode;
  subtext?: string;
  valueClassName?: string;
  rightSlot?: ReactNode;
  decorativeGlowTone?: 'primary' | 'secondary' | 'error';
  radius?: 'xl' | 'card';
  variant?: 'default' | 'compact' | 'analytics';
}

const ICON_TONE_CLASSES: Record<NonNullable<KpiCardProps['iconTone']>, string> = {
  primary: 'bg-primary-fixed text-primary',
  secondary: 'bg-secondary-container text-on-secondary-fixed-variant',
  tertiary: 'bg-tertiary-fixed text-tertiary',
  neutral: 'bg-surface-container-high text-on-surface-variant',
  error: 'bg-error-container text-on-error-container',
};

const GLOW_CLASSES: Record<
  NonNullable<KpiCardProps['decorativeGlowTone']>,
  string
> = {
  primary: 'bg-primary/5',
  secondary: 'bg-secondary/5',
  error: 'bg-error/5',
};

export function KpiCard({
  label,
  value,
  icon,
  iconFilled = false,
  iconTone = 'primary',
  badge,
  subtext,
  valueClassName = 'text-on-surface',
  rightSlot,
  decorativeGlowTone,
  radius = 'xl',
  variant = 'default',
}: KpiCardProps) {
  if (variant === 'compact') {
    return (
      <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex items-center justify-between gap-space-sm">
        <div className="flex flex-col gap-space-xs min-w-0">
          <span className="text-label-md text-on-surface-variant">{label}</span>
          <span className={`text-headline-md tabular-nums ${valueClassName}`}>
            {value}
          </span>
          {subtext && (
            <span className="text-label-sm text-on-surface-variant">{subtext}</span>
          )}
        </div>
        {rightSlot ? (
          rightSlot
        ) : icon ? (
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${ICON_TONE_CLASSES[iconTone]}`}
          >
            <Icon name={icon} filled={iconFilled} />
          </div>
        ) : null}
      </div>
    );
  }

  if (variant === 'analytics') {
    return (
      <div
        className={`bg-surface-container-lowest ${radius === 'card' ? 'rounded-card' : 'rounded-xl'} p-space-lg shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between relative overflow-hidden`}
      >
        {decorativeGlowTone && (
          <div
            className={`absolute -right-6 -top-6 w-24 h-24 rounded-full pointer-events-none ${GLOW_CLASSES[decorativeGlowTone]}`}
            aria-hidden="true"
          />
        )}
        <div className="flex items-center justify-between mb-space-md">
          <span className="text-label-md text-on-surface-variant">{label}</span>
          {icon && (
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${ICON_TONE_CLASSES[iconTone]}`}
            >
              <Icon name={icon} filled={iconFilled} className="text-xl" />
            </span>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-space-sm">
          <span className={`text-headline-lg tabular-nums ${valueClassName}`}>
            {value}
          </span>
          {badge}
        </div>
        {subtext && (
          <p className="text-body-sm text-on-surface-variant mt-space-sm">
            {subtext}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col justify-between relative overflow-hidden hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between gap-space-sm mb-space-md">
        <div>
          <span className="text-label-md text-on-surface-variant block mb-space-xs">
            {label}
          </span>
          <span className={`text-headline-lg tabular-nums ${valueClassName}`}>
            {value}
          </span>
        </div>
        {icon && (
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${ICON_TONE_CLASSES[iconTone]}`}
          >
            <Icon name={icon} filled={iconFilled} />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-space-sm">
        {badge}
        {subtext && (
          <span className="text-body-sm text-on-surface-variant whitespace-nowrap">
            {subtext}
          </span>
        )}
      </div>
    </div>
  );
}
