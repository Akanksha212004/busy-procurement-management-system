import { useState } from 'react';

interface UserAvatarProps {
  src?: string;
  name: string;
  initials: string;
  size?: 'sm' | 'md';
  tone?: 'primary' | 'secondary' | 'tertiary' | 'error';
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<UserAvatarProps['tone']>, string> = {
  primary: 'bg-primary-fixed text-on-primary-fixed-variant',
  secondary: 'bg-secondary-container text-on-secondary-fixed-variant',
  tertiary: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
  error: 'bg-error-container text-on-error-container',
};

export function UserAvatar({
  src,
  name,
  initials,
  size = 'md',
  tone = 'primary',
  className = '',
}: UserAvatarProps) {
  const [failed, setFailed] = useState(false);
  const sizeClass = size === 'sm' ? 'w-7 h-7 text-label-sm' : 'w-8 h-8 text-label-sm';

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 ${className}`.trim()}
      />
    );
  }

  return (
    <span
      aria-label={name}
      className={`${sizeClass} rounded-full font-semibold inline-flex items-center justify-center shrink-0 ${TONE_CLASSES[tone]} ${className}`.trim()}
    >
      {initials}
    </span>
  );
}
