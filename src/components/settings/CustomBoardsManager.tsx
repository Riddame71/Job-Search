'use client';
/** Settings → custom company career boards (searched by the matching ATS source). */
import { useId, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AtsKind, CustomBoard } from '@/lib/types';
import { Badge, Button, IconButton, Select, TextInput } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';
import { ATS_INFO, ATS_ORDER, parseBoardInput } from './boards';

const MAX_BOARDS = 200;

export function CustomBoardsManager({ boards, onChange, disabled }: { boards: CustomBoard[]; onChange: (boards: CustomBoard[]) => void; disabled?: boolean }) {
  const [ats, setAts] = useState<AtsKind>('greenhouse');
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const atsId = useId();
  const slugId = useId();
  const nameId = useId();
  const errorId = useId();
  const info = ATS_INFO[ats];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseBoardInput(ats, slug);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (boards.length >= MAX_BOARDS) {
      setError(`You can add up to ${MAX_BOARDS} custom boards.`);
      return;
    }
    const dup = boards.some((b) => b.ats === parsed.ats && b.slug.toLowerCase() === parsed.slug.toLowerCase());
    if (dup) {
      setError(`${ATS_INFO[parsed.ats].label} board “${parsed.slug}” is already in your list.`);
      return;
    }
    const board: CustomBoard = { ats: parsed.ats, slug: parsed.slug, ...(name.trim() ? { name: name.trim() } : {}) };
    onChange([...boards, board]);
    if (parsed.ats !== ats) setAts(parsed.ats);
    setSlug('');
    setName('');
    setError(null);
    toast(
      `Added ${board.name ?? parsed.slug} (${ATS_INFO[parsed.ats].label})${parsed.detectedFromUrl ? ' — slug read from the URL' : ''}. It is searched with your next search.`,
    );
  };

  const remove = (b: CustomBoard) => onChange(boards.filter((x) => !(x.ats === b.ats && x.slug === b.slug)));

  return (
    <div>
      {boards.length > 0 ? (
        <ul className="mb-4 divide-y divide-line rounded-md border border-line">
          {boards.map((b) => {
            const url = ATS_INFO[b.ats]?.boardUrl(b.slug) ?? null;
            return (
              <li key={`${b.ats}:${b.slug}`} className="flex items-center gap-3 px-3 py-2">
                <Badge tone="muted">{ATS_INFO[b.ats]?.label ?? b.ats}</Badge>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{b.name || b.slug}</div>
                  <div className="truncate font-mono text-xs text-ink-muted">
                    {url ? (
                      <a href={url} target="_blank" rel="noopener noreferrer" className="hover:text-brand hover:underline">
                        {b.slug}
                        <span className="sr-only"> (opens the board in a new tab)</span>
                      </a>
                    ) : (
                      b.slug
                    )}
                  </div>
                </div>
                <IconButton label={`Remove ${b.name || b.slug}`} size="sm" onClick={() => remove(b)} disabled={disabled}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </IconButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mb-4 rounded-md border border-dashed border-line-strong px-3 py-3 text-sm text-ink-muted">
          No custom boards yet. Add companies whose careers pages run on a supported applicant tracking system to search them directly.
        </p>
      )}

      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,12rem)_auto] sm:items-end">
        <div>
          <label htmlFor={atsId} className="mb-1 block text-xs font-semibold text-ink-muted">
            ATS
          </label>
          <Select
            id={atsId}
            value={ats}
            onChange={(e) => {
              setAts(e.target.value as AtsKind);
              setError(null);
            }}
            disabled={disabled}
            className="w-full"
          >
            {ATS_ORDER.map((k) => (
              <option key={k} value={k}>
                {ATS_INFO[k].label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor={slugId} className="mb-1 block text-xs font-semibold text-ink-muted">
            Board slug or careers URL
          </label>
          <TextInput
            id={slugId}
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setError(null);
            }}
            placeholder={info.placeholder}
            disabled={disabled}
            aria-invalid={!!error}
            aria-describedby={error ? errorId : `${slugId}-help`}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div>
          <label htmlFor={nameId} className="mb-1 block text-xs font-semibold text-ink-muted">
            Display name <span className="font-normal text-ink-faint">(optional)</span>
          </label>
          <TextInput id={nameId} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Stripe" disabled={disabled} maxLength={80} />
        </div>
        <Button type="submit" variant="primary" disabled={disabled}>
          <Plus className="h-4 w-4" aria-hidden /> Add board
        </Button>
      </form>
      {error ? (
        <p id={errorId} role="alert" className="mt-2 text-xs font-semibold text-danger">
          {error}
        </p>
      ) : (
        <p id={`${slugId}-help`} className="mt-2 text-xs text-ink-muted">
          <span className="font-semibold text-ink">{info.label}:</span> {info.where} <span className="text-ink-faint">Example: {info.example}</span>
        </p>
      )}
    </div>
  );
}
