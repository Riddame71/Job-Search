'use client';
/** Collapsible advanced search options (PRD §7) + remote handling (§5.1) + excluded locations (§5). */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { Button, Checkbox, Chip, Segmented, Switch, TextInput, cx } from '@/components/ui/primitives';
import { useAppStore } from '@/store/app-store';
import { DEFAULT_ADVANCED } from '@/lib/defaults';
import { SEARCH_FIELDS, type SearchField } from '@/lib/types';
import { parseBooleanQuery } from '@/lib/search/boolean';
import { expandTitles } from '@/lib/search/titles';
import { KeywordInput } from './KeywordInput';

const FIELD_LABELS: Record<SearchField, string> = {
  title: 'Job title',
  description: 'Description',
  company: 'Company name',
  skills: 'Skills',
};

const BOOLEAN_COMMIT_DELAY_MS = 300;

function Section({ title, htmlFor, description, children, className }: { title: string; htmlFor?: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx('min-w-0', className)}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm font-semibold text-ink">
          {title}
        </label>
      ) : (
        <p className="text-sm font-semibold text-ink">{title}</p>
      )}
      {description && <p className="mb-1.5 text-xs text-ink-muted">{description}</p>}
      <div className={description ? '' : 'mt-1.5'}>{children}</div>
    </div>
  );
}

function ToggleRow({ label, description, checked, onChange }: { label: string; description: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <label htmlFor={id} className="cursor-pointer text-sm font-semibold text-ink">
          {label}
        </label>
        <p className="text-xs text-ink-muted">{description}</p>
      </div>
      <Switch id={id} checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

/** Boolean query input: local draft, live validation, debounced commit to the store. */
function BooleanQueryField() {
  const stored = useAppStore((s) => s.query.advanced.booleanQuery);
  const setAdvanced = useAppStore((s) => s.setAdvanced);
  const [draft, setDraft] = useState(stored);
  const [synced, setSynced] = useState(stored);
  // Store changed elsewhere (reset, restored search): adopt it.
  if (stored !== synced) {
    setSynced(stored);
    setDraft(stored);
  }

  useEffect(() => {
    if (draft === stored) return;
    const t = setTimeout(() => setAdvanced({ booleanQuery: draft }), BOOLEAN_COMMIT_DELAY_MS);
    return () => clearTimeout(t);
  }, [draft, stored, setAdvanced]);

  // Never drop a pending edit if the field unmounts during the debounce.
  const pendingRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    pendingRef.current = draft !== stored ? () => setAdvanced({ booleanQuery: draft }) : null;
  });
  useEffect(() => () => pendingRef.current?.(), []);

  const parsed = useMemo(() => parseBooleanQuery(draft), [draft]);
  const id = useId();
  const msgId = `${id}-msg`;
  const empty = draft.trim() === '';
  const commitNow = () => {
    if (draft !== stored) setAdvanced({ booleanQuery: draft });
  };

  return (
    <Section title="Boolean search" htmlFor={id} description="Combine terms with AND, OR, NOT, quotes for exact phrases and parentheses.">
      <TextInput
        id={id}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitNow}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitNow();
          }
        }}
        placeholder={'"Product Manager" AND SaaS NOT Internship'}
        aria-invalid={!empty && !parsed.ok}
        aria-describedby={msgId}
        spellCheck={false}
        autoComplete="off"
        className={cx('font-mono text-[13px]', !empty && !parsed.ok && 'border-danger focus:border-danger')}
      />
      <p id={msgId} aria-live="polite" className="mt-1 flex items-start gap-1 text-xs">
        {empty ? (
          <span className="text-ink-muted">
            Example: <code className="font-mono">&quot;Product Manager&quot; AND SaaS NOT Internship</code>. Matched against the &ldquo;Search in&rdquo; fields.
          </span>
        ) : parsed.ok ? (
          <span className="inline-flex items-center gap-1 text-success">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Valid query
          </span>
        ) : (
          <span className="inline-flex items-start gap-1 text-danger">
            <AlertCircle className="mt-px h-3.5 w-3.5 flex-none" aria-hidden /> {parsed.error}
          </span>
        )}
      </p>
    </Section>
  );
}

export function AdvancedSearch() {
  const advanced = useAppStore((s) => s.query.advanced);
  const setAdvanced = useAppStore((s) => s.setAdvanced);
  const includeRemote = useAppStore((s) => s.query.includeRemote);
  const setIncludeRemote = useAppStore((s) => s.setIncludeRemote);
  const excluded = useAppStore((s) => s.query.excludedLocations);
  const removeExcludedLocation = useAppStore((s) => s.removeExcludedLocation);
  const titles = useAppStore((s) => s.query.titles);
  const relatedDefault = useAppStore((s) => s.settings.relatedTitlesDefault);

  const relatedPreview = useMemo(() => {
    if (!advanced.relatedTitles || !titles.length) return [];
    const own = new Set(titles.map((t) => t.toLowerCase()));
    return expandTitles(titles, true).filter((t) => !own.has(t.toLowerCase()));
  }, [advanced.relatedTitles, titles]);

  const fields = advanced.searchIn;
  const allFields = SEARCH_FIELDS.every((f) => fields.includes(f));
  const toggleField = (f: SearchField, on: boolean) => {
    const next = on ? SEARCH_FIELDS.filter((x) => x === f || fields.includes(x)) : fields.filter((x) => x !== f);
    if (next.length) setAdvanced({ searchIn: next });
  };

  const includeId = useId();
  const excludeId = useId();

  return (
    <div className="rounded-lg border border-line bg-surface p-4" role="region" aria-label="Advanced search">
      <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
        <Section title="Include keywords" description="Jobs must contain these words in the selected fields.">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <KeywordInput
                label="Include keywords"
                values={advanced.includeKeywords}
                onChange={(includeKeywords) => setAdvanced({ includeKeywords })}
                placeholder="e.g. SaaS, AI, Stakeholder management"
                describedBy={includeId}
              />
            </div>
            <Segmented
              label="Keyword match mode"
              size="xs"
              value={advanced.includeMode}
              onChange={(includeMode) => setAdvanced({ includeMode })}
              options={[
                { value: 'any', label: 'Any' },
                { value: 'all', label: 'All' },
              ]}
            />
          </div>
          <p id={includeId} className="mt-1 text-xs text-ink-faint">
            {advanced.includeMode === 'all' ? 'Every keyword must appear.' : 'At least one keyword must appear.'} Press Enter or comma to add.
          </p>
        </Section>

        <Section title="Exclude keywords" description="Hide jobs containing any of these words.">
          <KeywordInput
            label="Exclude keywords"
            tone="danger"
            values={advanced.excludeKeywords}
            onChange={(excludeKeywords) => setAdvanced({ excludeKeywords })}
            placeholder="e.g. Commission only, Unpaid, Volunteer"
            describedBy={excludeId}
          />
          <p id={excludeId} className="mt-1 text-xs text-ink-faint">
            Press Enter or comma to add.
          </p>
        </Section>

        <Section title="Search in" description="Fields that keywords and the Boolean query are matched against.">
          <div className="flex flex-wrap gap-x-4" role="group" aria-label="Search in fields">
            {SEARCH_FIELDS.map((f) => (
              <Checkbox
                key={f}
                checked={fields.includes(f)}
                onChange={(v) => toggleField(f, v)}
                label={FIELD_LABELS[f]}
                disabled={fields.length === 1 && fields.includes(f)}
              />
            ))}
            <Checkbox
              checked={allFields}
              onChange={(v) => setAdvanced({ searchIn: v ? [...SEARCH_FIELDS] : ['title'] })}
              label="All"
            />
          </div>
        </Section>

        <BooleanQueryField />

        <div className="flex flex-col gap-3">
          <ToggleRow
            label="Exact title matching"
            description="Prioritise jobs whose title matches one of your titles exactly."
            checked={advanced.exactTitle}
            onChange={(exactTitle) => setAdvanced({ exactTitle })}
          />
          <ToggleRow
            label="Related titles & synonyms"
            description={
              <>
                Also find closely related titles — e.g. &ldquo;Product Lead&rdquo; for &ldquo;Product Manager&rdquo;.
                {relatedPreview.length > 0 && (
                  <span className="mt-0.5 block text-ink-faint">
                    Also searching: {relatedPreview.slice(0, 6).join(', ')}
                    {relatedPreview.length > 6 ? ` and ${relatedPreview.length - 6} more` : ''}
                  </span>
                )}
              </>
            }
            checked={advanced.relatedTitles}
            onChange={(relatedTitles) => setAdvanced({ relatedTitles })}
          />
          <ToggleRow
            label="Include remote roles"
            description="Keep remote roles open to your selected locations (or worldwide), even when the employer is based elsewhere."
            checked={includeRemote}
            onChange={setIncludeRemote}
          />
        </div>

        <Section title="Excluded locations" description="Jobs located only in these places are hidden.">
          {excluded.length ? (
            <div className="flex flex-wrap gap-1.5">
              {excluded.map((l) => (
                <Chip key={l.id} tone="danger" onRemove={() => removeExcludedLocation(l.id)} removeLabel={`Stop excluding ${l.label}`} title={l.label}>
                  {l.label}
                </Chip>
              ))}
            </div>
          ) : (
            <p className="text-xs text-ink-faint">None. Open the menu on a location chip and choose &ldquo;Exclude this location&rdquo;.</p>
          )}
        </Section>
      </div>
      <div className="mt-4 flex justify-end border-t border-line pt-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAdvanced({ ...DEFAULT_ADVANCED, relatedTitles: relatedDefault });
            setIncludeRemote(true);
          }}
        >
          Reset advanced options
        </Button>
      </div>
    </div>
  );
}

/** Number of advanced options that differ from defaults (for the toggle badge). */
export function useAdvancedActiveCount(): number {
  const advanced = useAppStore((s) => s.query.advanced);
  const includeRemote = useAppStore((s) => s.query.includeRemote);
  const excludedCount = useAppStore((s) => s.query.excludedLocations.length);
  const relatedDefault = useAppStore((s) => s.settings.relatedTitlesDefault);
  return (
    (advanced.includeKeywords.length ? 1 : 0) +
    (advanced.excludeKeywords.length ? 1 : 0) +
    (advanced.booleanQuery.trim() ? 1 : 0) +
    (advanced.exactTitle ? 1 : 0) +
    (advanced.relatedTitles !== relatedDefault ? 1 : 0) +
    (SEARCH_FIELDS.every((f) => advanced.searchIn.includes(f)) ? 0 : 1) +
    (includeRemote ? 0 : 1) +
    (excludedCount ? 1 : 0)
  );
}
