'use client';
/** Shared UI primitives. Use these instead of re-styling controls ad hoc. */
import { clsx } from 'clsx';
import { X, Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type InputHTMLAttributes } from 'react';

export { clsx as cx };

/* ---------------- Button ---------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline-brand' | 'success';
type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-brand-fg hover:bg-brand-hover border border-transparent',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  ghost: 'bg-transparent text-ink-muted hover:bg-surface-3 hover:text-ink border border-transparent',
  danger: 'bg-danger text-white hover:opacity-90 border border-transparent',
  'outline-brand': 'bg-transparent text-brand border border-brand hover:bg-brand-soft',
  success: 'bg-applied text-white dark:text-[#06210f] hover:opacity-90 border border-transparent',
};
const SIZES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-xs gap-1',
  sm: 'h-8 px-3 text-sm gap-1.5',
  md: 'h-9 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-base gap-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Fully rounded pill shape (LinkedIn-style). */
  pill?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, pill = true, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex select-none items-center justify-center whitespace-nowrap font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        pill ? 'rounded-full' : 'rounded-md',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: 'sm' | 'md' }>(
  function IconButton({ label, size = 'md', className, children, type = 'button', ...rest }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={label}
        className={clsx(
          'inline-flex items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink disabled:opacity-40',
          size === 'sm' ? 'h-7 w-7' : 'h-9 w-9',
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    );
  },
);

/* ---------------- Badge ---------------- */

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'applied' | 'muted';
const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-3 text-ink',
  brand: 'bg-brand-soft text-brand',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  applied: 'bg-applied-soft text-applied',
  muted: 'bg-transparent text-ink-muted border border-line',
};

export function Badge({ tone = 'neutral', className, children, title }: { tone?: BadgeTone; className?: string; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={clsx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-4', TONES[tone], className)}
    >
      {children}
    </span>
  );
}

/* ---------------- Chip (removable) ---------------- */

export function Chip({
  children,
  onRemove,
  tone = 'brand',
  title,
  removeLabel,
}: {
  children: ReactNode;
  onRemove?: () => void;
  tone?: 'brand' | 'danger' | 'neutral';
  title?: string;
  removeLabel?: string;
}) {
  const toneCls =
    tone === 'brand' ? 'bg-brand-soft text-brand' : tone === 'danger' ? 'bg-danger-soft text-danger line-through decoration-1' : 'bg-surface-3 text-ink';
  return (
    <span title={title} className={clsx('inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 text-xs font-semibold', onRemove ? 'pr-1' : 'pr-2.5', toneCls)}>
      <span className="truncate">{children}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? 'Remove'}
          className="inline-flex h-4 w-4 flex-none items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/15"
        >
          <X className="h-3 w-3" aria-hidden />
        </button>
      )}
    </span>
  );
}

/* ---------------- Checkbox / Radio / Switch ---------------- */

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  disabled,
  count,
  className,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  /** Facet count shown at the end. */
  count?: number;
  className?: string;
}) {
  return (
    <label className={clsx('flex cursor-pointer items-start gap-2.5 py-1 text-sm', disabled && 'cursor-not-allowed opacity-50', className)}>
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 flex-none cursor-pointer rounded border-line-strong accent-[var(--brand)]"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0 flex-1">
        <span className="text-ink">{label}</span>
        {description && <span className="block text-xs text-ink-muted">{description}</span>}
      </span>
      {count !== undefined && <span className="flex-none text-xs tabular-nums text-ink-faint">{count}</span>}
    </label>
  );
}

export function Radio({
  checked,
  onChange,
  label,
  name,
  disabled,
  count,
}: {
  checked: boolean;
  onChange: () => void;
  label: ReactNode;
  name: string;
  disabled?: boolean;
  count?: number;
}) {
  return (
    <label className={clsx('flex cursor-pointer items-center gap-2.5 py-1 text-sm', disabled && 'cursor-not-allowed opacity-50')}>
      <input type="radio" name={name} className="h-4 w-4 flex-none cursor-pointer accent-[var(--brand)]" checked={checked} disabled={disabled} onChange={onChange} />
      <span className="min-w-0 flex-1 text-ink">{label}</span>
      {count !== undefined && <span className="flex-none text-xs tabular-nums text-ink-faint">{count}</span>}
    </label>
  );
}

export function Switch({ checked, onChange, label, disabled, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; id?: string }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        'relative inline-flex h-5 w-9 flex-none items-center rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-brand' : 'bg-line-strong',
      )}
    >
      <span className={clsx('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

/* ---------------- Inputs ---------------- */

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput({ className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={clsx(
        'h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none',
        className,
      )}
      {...rest}
    />
  );
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={clsx('h-9 rounded-md border border-line-strong bg-surface px-2.5 text-sm text-ink focus:border-brand focus:outline-none', className)}
      {...rest}
    >
      {children}
    </select>
  );
}

/* ---------------- Segmented control ---------------- */

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  size = 'sm',
}: {
  value: T;
  options: { value: T; label: ReactNode; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
  size?: 'xs' | 'sm';
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-full border border-line-strong bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={clsx(
            'rounded-full font-semibold transition-colors disabled:opacity-40',
            size === 'xs' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm',
            o.value === value ? 'bg-brand text-brand-fg' : 'text-ink-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Misc ---------------- */

export function Spinner({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return <Loader2 className={clsx('h-4 w-4 animate-spin text-ink-muted', className)} aria-label={label} />;
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 text-ink-faint">{icon}</div>}
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {children && <div className="mt-1.5 max-w-md text-sm text-ink-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line-strong bg-surface-2 px-1 font-mono text-[10px] text-ink-muted">{children}</kbd>;
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx('rounded-lg border border-line bg-surface shadow-card', className)}>{children}</div>;
}

export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h3 className={clsx('text-sm font-semibold text-ink', className)}>{children}</h3>;
}
