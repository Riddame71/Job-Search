'use client';
/**
 * Floating layers for U1 (autocomplete lists, filter panels, chip menus).
 *
 * Panels are portalled to <body> and positioned with `position: fixed` next to
 * their anchor, so they are never clipped by `overflow` containers (the
 * horizontally scrolling filter row, the app shell's panels). Positioning is
 * written straight to the DOM in a layout effect — no extra renders, no flash.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';

const FLOATING_ATTR = 'data-floating-layer';

/** True when the event target is inside any floating layer (used to ignore "outside" clicks on nested layers). */
export function isInFloatingLayer(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${FLOATING_ATTR}]`) !== null;
}

export interface FloatingOptions {
  /** 'anchor' = match the anchor's width (at least `minWidth`); a number = fixed width in px. */
  width: 'anchor' | number;
  minWidth?: number;
  align?: 'start' | 'end';
  /** Gap between anchor and panel. */
  offset?: number;
  maxHeight?: number;
}

const VIEWPORT_MARGIN = 8;

/**
 * Keeps `panel` (position: fixed) attached below — or above, when there is no
 * room — `anchor` while `open`. Re-positions on resize, any scroll and anchor
 * size changes (chips wrapping onto a new line).
 */
export function useFloatingPosition(
  anchor: HTMLElement | null,
  panelRef: RefObject<HTMLElement | null>,
  open: boolean,
  opts: FloatingOptions,
) {
  const { width, minWidth = 0, align = 'start', offset = 6, maxHeight = 420 } = opts;
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !anchor || !panel) return;
    const update = () => {
      const r = anchor.getBoundingClientRect();
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = window.innerHeight;
      const w = Math.min(width === 'anchor' ? Math.max(r.width, minWidth) : width, vw - VIEWPORT_MARGIN * 2);
      let left = align === 'end' ? r.right - w : r.left;
      left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - w - VIEWPORT_MARGIN));
      const spaceBelow = vh - r.bottom - offset - VIEWPORT_MARGIN;
      const spaceAbove = r.top - offset - VIEWPORT_MARGIN;
      const natural = Math.min(panel.scrollHeight, maxHeight);
      const placeAbove = spaceBelow < Math.min(natural, 240) && spaceAbove > spaceBelow;
      const avail = Math.max(120, Math.min(maxHeight, placeAbove ? spaceAbove : spaceBelow));
      const s = panel.style;
      s.width = `${w}px`;
      s.left = `${left}px`;
      s.maxHeight = `${avail}px`;
      if (placeAbove) {
        s.top = 'auto';
        s.bottom = `${vh - r.top + offset}px`;
      } else {
        s.bottom = 'auto';
        s.top = `${r.bottom + offset}px`;
      }
      s.visibility = 'visible';
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(anchor);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, anchor, panelRef, width, minWidth, align, offset, maxHeight]);
}

const LAYER_STYLE: CSSProperties = { position: 'fixed', top: 0, left: 0, visibility: 'hidden', zIndex: 70 };

/** Portalled container for a floating panel. Renders nothing while closed (and never on the server). */
export const FloatingLayer = forwardRef<HTMLDivElement, { open: boolean; children: ReactNode } & HTMLAttributes<HTMLDivElement>>(
  function FloatingLayer({ open, children, className, ...rest }, ref) {
    if (!open || typeof document === 'undefined') return null;
    return createPortal(
      <div ref={ref} data-floating-layer="" {...rest} style={LAYER_STYLE} className={className}>
        {children}
      </div>,
      document.body,
    );
  },
);

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface FloatingTriggerProps {
  open: boolean;
  /** Callback ref — attach to the trigger button. */
  ref: (el: HTMLButtonElement | null) => void;
  props: ButtonHTMLAttributes<HTMLButtonElement> & { 'aria-expanded': boolean };
}

/**
 * Non-modal popover dialog anchored to a trigger button. Closes on outside
 * click, Escape and via the `close` callback; focus moves into the panel on
 * open, is kept inside while open (Tab cycles) and returns to the trigger.
 */
export function FloatingPopover({
  renderTrigger,
  children,
  label,
  width = 320,
  align = 'start',
  maxHeight = 520,
  panelClassName,
}: {
  renderTrigger: (p: FloatingTriggerProps) => ReactNode;
  children: (close: (refocus?: boolean) => void) => ReactNode;
  /** Accessible name of the dialog. */
  label: string;
  width?: number;
  align?: 'start' | 'end';
  maxHeight?: number;
  panelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useFloatingPosition(triggerEl, panelRef, open, { width, align, maxHeight });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!t || triggerEl?.contains(t) || panelRef.current?.contains(t) || isInFloatingLayer(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, triggerEl]);

  useEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true });
  }, [open]);

  const close = useCallback(
    (refocus = true) => {
      setOpen(false);
      if (refocus) triggerEl?.focus();
    },
    [triggerEl],
  );

  const onPanelKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      close(true);
      return;
    }
    const panelEl = panelRef.current;
    if (e.key !== 'Tab' || !panelEl) return;
    const items = Array.from(panelEl.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const activeEl = document.activeElement;
    if (e.shiftKey && (activeEl === first || activeEl === panelEl)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && activeEl === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      {renderTrigger({
        open,
        ref: setTriggerEl,
        props: {
          type: 'button',
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          'aria-controls': open ? panelId : undefined,
          onClick: () => setOpen((o) => !o),
          onKeyDown: (e) => {
            if (e.key === 'Escape' && open) {
              e.preventDefault();
              setOpen(false);
            } else if (e.key === 'ArrowDown' && !open) {
              e.preventDefault();
              setOpen(true);
            }
          },
        },
      })}
      <FloatingLayer
        open={open}
        ref={panelRef}
        id={panelId}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onPanelKeyDown}
        className={clsx('flex flex-col rounded-lg border border-line bg-surface text-ink shadow-pop outline-none!', panelClassName)}
      >
        {children(close)}
      </FloatingLayer>
    </>
  );
}
