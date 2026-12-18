'use client';
/**
 * Non-blocking toasts (no browser alerts). Call `toast('Copied link')` from
 * anywhere on the client; render <Toaster /> once in the app shell.
 */
import { create } from 'zustand';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect } from 'react';

type ToastTone = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  action?: { label: string; onClick: () => void };
}

const useToasts = create<{ items: ToastItem[]; push: (t: Omit<ToastItem, 'id'>) => void; dismiss: (id: number) => void }>((set) => ({
  items: [],
  push: (t) => set((s) => ({ items: [...s.items.slice(-3), { ...t, id: Date.now() + Math.random() }] })),
  dismiss: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}));

export function toast(message: string, opts: { tone?: ToastTone; action?: { label: string; onClick: () => void } } = {}) {
  useToasts.getState().push({ message, tone: opts.tone ?? 'success', action: opts.action });
}

function ToastView({ item }: { item: ToastItem }) {
  const dismiss = useToasts((s) => s.dismiss);
  useEffect(() => {
    const t = setTimeout(() => dismiss(item.id), item.action ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [item, dismiss]);
  const Icon = item.tone === 'success' ? CheckCircle2 : item.tone === 'error' ? AlertTriangle : Info;
  return (
    <div
      role="status"
      className="pointer-events-auto flex min-w-[260px] max-w-sm items-center gap-2.5 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm text-ink shadow-pop"
    >
      <Icon className={clsx('h-4 w-4 flex-none', item.tone === 'success' ? 'text-success' : item.tone === 'error' ? 'text-danger' : 'text-brand')} aria-hidden />
      <span className="flex-1">{item.message}</span>
      {item.action && (
        <button
          type="button"
          className="font-semibold text-brand hover:underline"
          onClick={() => {
            item.action!.onClick();
            dismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      )}
      <button type="button" aria-label="Dismiss" onClick={() => dismiss(item.id)} className="text-ink-faint hover:text-ink">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function Toaster() {
  const items = useToasts((s) => s.items);
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 left-1/2 z-[200] flex -translate-x-1/2 flex-col items-center gap-2">
      {items.map((i) => (
        <ToastView key={i.id} item={i} />
      ))}
    </div>
  );
}
