'use client';
/**
 * Popover anchored below a trigger. Closes on outside click and Escape.
 * Usage:
 *   <Popover trigger={(p) => <button {...p.triggerProps}>Date</button>}>{(close) => <div>…</div>}</Popover>
 */
import { useEffect, useId, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { clsx } from 'clsx';

export interface PopoverTriggerProps {
  open: boolean;
  triggerProps: ButtonHTMLAttributes<HTMLButtonElement> & { 'aria-expanded': boolean; 'aria-controls': string };
}

export function Popover({
  trigger,
  children,
  align = 'start',
  className,
  panelClassName,
  open: controlledOpen,
  onOpenChange,
  width = 320,
}: {
  trigger: (p: PopoverTriggerProps) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'start' | 'end';
  className?: string;
  panelClassName?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Panel width in px (max-width is the viewport). */
  width?: number;
}) {
  const [uncontrolled, setUncontrolled] = useState(false);
  const open = controlledOpen ?? uncontrolled;
  const setOpen = (v: boolean) => {
    if (controlledOpen === undefined) setUncontrolled(v);
    onOpenChange?.(v);
  };
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div ref={ref} className={clsx('relative inline-block', className)}>
      {trigger({
        open,
        triggerProps: {
          type: 'button',
          'aria-expanded': open,
          'aria-controls': id,
          'aria-haspopup': 'dialog',
          onClick: () => setOpen(!open),
        },
      })}
      {open && (
        <div
          id={id}
          role="dialog"
          style={{ width, maxWidth: 'calc(100vw - 24px)' }}
          className={clsx(
            'absolute top-[calc(100%+6px)] z-50 rounded-lg border border-line bg-surface p-3 shadow-pop',
            align === 'end' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}
