'use client';
/**
 * Top-level client app: header, view tabs, two-panel layout, mobile panes.
 * OWNER: UI agent U2.  TEMPORARY STUB.
 */
import { useEffect } from 'react';
import { useAppStore } from '@/store/app-store';
import { Toaster } from '@/components/ui/toast';

export function AppShell() {
  const init = useAppStore((s) => s.init);
  useEffect(() => {
    void init();
  }, [init]);
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line bg-surface px-4 py-3 font-semibold">Global Job Search</header>
      <main className="flex-1" />
      <Toaster />
    </div>
  );
}
