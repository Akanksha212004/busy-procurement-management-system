'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Icon } from './Icon';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastOptions {
  message: string;
  icon?: string;
  tone?: ToastTone;
  durationMs?: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const DEFAULT_ICONS: Record<ToastTone, string> = {
  info: 'info',
  success: 'check_circle',
  warning: 'cloud_off',
  error: 'error',
};

const ICON_COLOR: Record<ToastTone, string> = {
  info: 'text-inverse-primary',
  success: 'text-primary-fixed-dim',
  warning: 'text-tertiary-fixed-dim',
  error: 'text-error-container',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastOptions | null>(null);
  const timerRef = useRef<number | null>(null);

  const showToast = useCallback((options: ToastOptions) => {
    setToast(options);
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setToast(null);
    }, options.durationMs ?? 3800);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const tone = toast?.tone ?? 'info';

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-6 sm:right-6 z-50 sm:max-w-md flex items-center gap-space-sm px-space-md py-space-sm rounded-xl bg-inverse-surface text-inverse-on-surface shadow-xl"
        >
          <Icon
            name={toast.icon ?? DEFAULT_ICONS[tone]}
            className={`text-lg shrink-0 ${ICON_COLOR[tone]}`}
          />
          <span className="text-label-lg">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="ml-space-xs p-0.5 rounded-lg text-inverse-on-surface/70 hover:text-inverse-on-surface transition-colors cursor-pointer"
          >
            <Icon name="close" className="text-base" />
          </button>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
