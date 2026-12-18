'use client';
/** Browser-only helpers (call from event handlers / effects, never during render). */

/** Local calendar date as YYYY-MM-DD (used in export file names). */
export function localDateStamp(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Trigger a file download of in-memory text. */
export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser time to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Copy text to the clipboard. Falls back to a hidden textarea when the async API is unavailable. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Focus the search title input. Lookup order: `[data-title-input]`,
 * `#title-search-input`, then the first input of the search form
 * (`form[role="search"]`, where SearchBar renders the title field first).
 */
export function focusTitleInput(): boolean {
  const el =
    document.querySelector<HTMLElement>('[data-title-input]') ??
    document.getElementById('title-search-input') ??
    document.querySelector<HTMLElement>('form[role="search"] input');
  if (!el || el.offsetParent === null) return false;
  el.focus();
  return true;
}
