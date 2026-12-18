'use client';
/**
 * Applies Settings.theme to <html class="dark"> (following the OS while
 * 'system') and Settings.density to <html data-density>. Waits for the store
 * to hydrate so the pre-paint theme script in layout.tsx is not overridden by
 * default settings.
 */
import { useEffect } from 'react';
import type { Settings } from '@/lib/types';

export function useThemeSync(theme: Settings['theme'], density: Settings['density'], enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => root.classList.toggle('dark', theme === 'dark' || (theme === 'system' && mq.matches));
    apply();
    if (theme !== 'system') return;
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme, enabled]);

  useEffect(() => {
    if (!enabled) return;
    document.documentElement.dataset.density = density;
  }, [density, enabled]);
}
