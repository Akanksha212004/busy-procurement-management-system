import type { HTMLAttributes } from 'react';

export interface IconProps extends HTMLAttributes<HTMLSpanElement> {
  name: string;
  filled?: boolean;
}

export function Icon({
  name,
  filled = false,
  className = '',
  ...rest
}: IconProps) {
  return (
    <span
      aria-hidden="true"
      className={`material-symbols-outlined ${filled ? 'filled' : ''} ${className}`.trim()}
      {...rest}
    >
      {name}
    </span>
  );
}
