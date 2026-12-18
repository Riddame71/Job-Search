'use client';
/** Personal settings (PRD §15), persisted locally via store.updateSettings. */
import { useId, useMemo, useState, type ReactNode } from 'react';
import { HardDrive, RotateCcw } from 'lucide-react';
import { SORT_OPTIONS, type DatePosted, type RemoteType, type Settings, type SortOption } from '@/lib/types';
import { SORT_LABELS, WORKPLACE_LABELS, datePostedLabel, formatDateTime } from '@/lib/format';
import { suggestTitles } from '@/lib/search/titles';
import { useAppStore } from '@/store/app-store';
import { Button, Card, Checkbox, Segmented, Select, Switch, cx } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/modal';
import { toast } from '@/components/ui/toast';
import { DataToolbar } from '@/components/tracker/DataToolbar';
import { isAppliedRecord } from '@/components/tracker/status';
import { CustomBoardsManager } from './CustomBoardsManager';
import { LocationPicker } from './LocationPicker';
import { TokenInput } from './TokenInput';

const DATE_OPTIONS: { value: string; label: string }[] = [
  ...Array.from({ length: 14 }, (_, i) => ({ value: String(i + 1), label: datePostedLabel(i + 1) })),
  { value: 'any', label: datePostedLabel('any') },
];

const WORKPLACE_OPTIONS: Exclude<RemoteType, 'unknown'>[] = ['remote', 'hybrid', 'onsite'];

const COMMON_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'JPY', 'CNY', 'HKD', 'SGD', 'INR', 'KRW',
  'AED', 'SAR', 'QAR', 'ILS', 'TRY', 'ZAR', 'NGN', 'KES', 'EGP', 'BRL', 'MXN', 'ARS', 'CLP', 'COP', 'PHP', 'IDR', 'MYR', 'THB', 'VND', 'PKR',
];

let currencyNames: Intl.DisplayNames | null | undefined;
function currencyName(code: string): string {
  if (currencyNames === undefined) {
    try {
      currencyNames = new Intl.DisplayNames(['en'], { type: 'currency' });
    } catch {
      currencyNames = null;
    }
  }
  try {
    return currencyNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

const SECTIONS = [
  { id: 'settings-search', label: 'Search defaults' },
  { id: 'settings-preferences', label: 'Preferences' },
  { id: 'settings-appearance', label: 'Appearance' },
  { id: 'settings-boards', label: 'Company boards' },
  { id: 'settings-data', label: 'Data' },
];

function SettingsSection({ id, title, description, action, children }: { id: string; title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4">
      <Card className="px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-base font-semibold text-ink">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-sm text-ink-muted">{description}</p>}
          </div>
          {action}
        </div>
        <div className="divide-y divide-line">{children}</div>
      </Card>
    </section>
  );
}

function Row({
  title,
  description,
  htmlFor,
  stacked,
  children,
}: {
  title: string;
  description?: ReactNode;
  htmlFor?: string;
  stacked?: boolean;
  children: ReactNode;
}) {
  const heading = htmlFor ? (
    <label htmlFor={htmlFor} className="text-sm font-semibold text-ink">
      {title}
    </label>
  ) : (
    <div className="text-sm font-semibold text-ink">{title}</div>
  );
  return (
    <div className={cx('flex flex-col gap-2 py-3.5', !stacked && 'sm:flex-row sm:items-center sm:justify-between sm:gap-6')}>
      <div className={cx('min-w-0', !stacked && 'sm:max-w-[60%]')}>
        {heading}
        {description && <div className="mt-0.5 text-xs leading-5 text-ink-muted">{description}</div>}
      </div>
      <div className={cx(stacked ? 'w-full' : 'sm:flex-none')}>{children}</div>
    </div>
  );
}

function SwitchRow({ title, description, checked, onChange, disabled }: { title: string; description: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <Row title={title} description={description} htmlFor={id}>
      <Switch id={id} checked={checked} onChange={onChange} label={title} disabled={disabled} />
    </Row>
  );
}

function parseDatePosted(v: string): DatePosted {
  if (v === 'any' || v === 'older_than_14') return v;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 14 ? n : 7;
}

export function SettingsView() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const resetSettings = useAppStore((s) => s.resetSettings);
  const hydrated = useAppStore((s) => s.hydrated);
  const rates = useAppStore((s) => s.rates);
  const titleHistory = useAppStore((s) => s.titleHistory);
  const tracker = useAppStore((s) => s.tracker);
  const [confirmReset, setConfirmReset] = useState(false);

  const ids = {
    date: useId(),
    sort: useId(),
    currency: useId(),
    titles: useId(),
    keywords: useId(),
    companies: useId(),
  };

  const update = (patch: Partial<Settings>) => updateSettings(patch);
  const disabled = !hydrated;

  const currencies = useMemo(() => {
    const available = rates ? new Set(Object.keys(rates.rates).map((c) => c.toUpperCase())) : null;
    available?.add('USD');
    const base = available ? COMMON_CURRENCIES.filter((c) => available.has(c)) : COMMON_CURRENCIES;
    const extra = available ? Array.from(available).filter((c) => !base.includes(c)).sort() : [];
    const list = [...base, ...extra];
    if (!list.includes(settings.defaultCurrency)) list.unshift(settings.defaultCurrency);
    return list;
  }, [rates, settings.defaultCurrency]);

  const trackerStats = useMemo(() => {
    const records = Object.values(tracker);
    return { total: records.length, applied: records.filter(isAppliedRecord).length };
  }, [tracker]);

  const suggestTitle = useMemo(() => (q: string) => suggestTitles(q, titleHistory, 8).map((s) => s.title), [titleHistory]);

  const toggleWorkplace = (w: Exclude<RemoteType, 'unknown'>, on: boolean) => {
    const set = new Set(settings.defaultWorkplace);
    if (on) set.add(w);
    else set.delete(w);
    update({ defaultWorkplace: WORKPLACE_OPTIONS.filter((x) => set.has(x)) });
  };

  const applyDefaultsNow = () => {
    const st = useAppStore.getState();
    st.setFilters({ datePosted: settings.defaultDatePosted, workplace: settings.defaultWorkplace, hideNotInterested: settings.hideNotInterested });
    st.setSort(settings.defaultSort);
    st.setAdvanced({ relatedTitles: settings.relatedTitlesDefault });
    toast('Search defaults applied to the current search');
  };

  const dateValue = String(settings.defaultDatePosted);
  const dateOptions = DATE_OPTIONS.some((o) => o.value === dateValue)
    ? DATE_OPTIONS
    : [...DATE_OPTIONS, { value: dateValue, label: datePostedLabel(settings.defaultDatePosted) }];

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[860px] px-3 py-4 sm:px-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-ink">Settings</h1>
            <p className="text-sm text-ink-muted">Saved automatically in this browser and restored on your next visit.</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setConfirmReset(true)} disabled={disabled}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Reset settings
          </Button>
        </div>

        <nav aria-label="Settings sections" className="mt-3 flex flex-wrap gap-1.5">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-ink-muted hover:border-line-strong hover:text-ink">
              {s.label}
            </a>
          ))}
        </nav>

        <div className="mt-4 space-y-4">
          <SettingsSection
            id="settings-search"
            title="Search defaults"
            description="Applied when the app opens."
            action={
              <Button size="sm" onClick={applyDefaultsNow} disabled={disabled}>
                Apply to current search
              </Button>
            }
          >
            <Row title="Date posted" description="Default publication window for new searches." htmlFor={ids.date}>
              <Select id={ids.date} value={dateValue} disabled={disabled} onChange={(e) => update({ defaultDatePosted: parseDatePosted(e.target.value) })} className="w-full sm:w-48">
                {dateOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Row>
            <Row title="Sort results by" htmlFor={ids.sort}>
              <Select id={ids.sort} value={settings.defaultSort} disabled={disabled} onChange={(e) => update({ defaultSort: e.target.value as SortOption })} className="w-full sm:w-48">
                {SORT_OPTIONS.map((o) => (
                  <option key={o} value={o}>
                    {SORT_LABELS[o]}
                  </option>
                ))}
              </Select>
            </Row>
            <Row title="Workplace" description="Leave all unchecked to include every workplace type.">
              <div className="flex flex-wrap gap-x-4">
                {WORKPLACE_OPTIONS.map((w) => (
                  <Checkbox key={w} label={WORKPLACE_LABELS[w]} checked={settings.defaultWorkplace.includes(w)} onChange={(v) => toggleWorkplace(w, v)} disabled={disabled} />
                ))}
              </div>
            </Row>
            <Row title="Results per page" description="Jobs rendered per batch in the results list.">
              <Segmented<number>
                label="Results per page"
                value={settings.resultsPerPage}
                onChange={(v) => update({ resultsPerPage: v })}
                options={[25, 50, 100].map((n) => ({ value: n, label: String(n), disabled }))}
              />
            </Row>
            <SwitchRow
              title="Include related job titles"
              description="Also search close variants, e.g. “Product Owner” when searching “Product Manager”."
              checked={settings.relatedTitlesDefault}
              onChange={(v) => update({ relatedTitlesDefault: v })}
              disabled={disabled}
            />
            <SwitchRow
              title="Hide jobs marked “Not interested”"
              description="They stay in your tracker and can be shown again from the filters."
              checked={settings.hideNotInterested}
              onChange={(v) => update({ hideNotInterested: v })}
              disabled={disabled}
            />
            <SwitchRow
              title="Search automatically when the app opens"
              description="Runs your preferred titles and locations on every visit."
              checked={settings.autoSearchOnLoad}
              onChange={(v) => update({ autoSearchOnLoad: v })}
              disabled={disabled}
            />
          </SettingsSection>

          <SettingsSection id="settings-preferences" title="Preferences" description="Personal defaults and exclusions.">
            <Row title="Preferred locations" description="Used as the default search locations." stacked>
              <LocationPicker values={settings.preferredLocations} onChange={(v) => update({ preferredLocations: v })} label="Add a preferred location" disabled={disabled} />
            </Row>
            <Row title="Preferred job titles" description="Used as the default search titles." htmlFor={ids.titles} stacked>
              <TokenInput
                id={ids.titles}
                values={settings.preferredTitles}
                onChange={(v) => update({ preferredTitles: v })}
                placeholder="e.g. Product Manager"
                label="Add a preferred job title"
                suggest={suggestTitle}
                disabled={disabled}
              />
            </Row>
            <Row title="Excluded keywords" description="Jobs containing any of these words are always hidden from results." htmlFor={ids.keywords} stacked>
              <TokenInput
                id={ids.keywords}
                values={settings.excludedKeywords}
                onChange={(v) => update({ excludedKeywords: v })}
                placeholder="e.g. unpaid"
                label="Add an excluded keyword"
                tone="danger"
                disabled={disabled}
              />
            </Row>
            <Row title="Excluded companies" description="Jobs from these companies are always hidden from results." htmlFor={ids.companies} stacked>
              <TokenInput
                id={ids.companies}
                values={settings.excludedCompanies}
                onChange={(v) => update({ excludedCompanies: v })}
                placeholder="Company name"
                label="Add an excluded company"
                tone="danger"
                disabled={disabled}
              />
            </Row>
            <Row
              title="Default currency"
              description={
                <>
                  Salaries are converted to this currency for sorting and salary filters; the original advertised amount is always shown.
                  {rates && (
                    <span className="block text-ink-faint">
                      Exchange rates: {rates.provider}, {formatDateTime(rates.fetchedAt)}.
                    </span>
                  )}
                </>
              }
              htmlFor={ids.currency}
            >
              <Select id={ids.currency} value={settings.defaultCurrency} disabled={disabled} onChange={(e) => update({ defaultCurrency: e.target.value })} className="w-full sm:w-64">
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c} — {currencyName(c)}
                  </option>
                ))}
              </Select>
            </Row>
          </SettingsSection>

          <SettingsSection id="settings-appearance" title="Appearance">
            <Row title="Theme">
              <Segmented<Settings['theme']>
                label="Theme"
                value={settings.theme}
                onChange={(v) => update({ theme: v })}
                options={[
                  { value: 'light', label: 'Light', disabled },
                  { value: 'dark', label: 'Dark', disabled },
                  { value: 'system', label: 'System', disabled },
                ]}
              />
            </Row>
            <Row title="Display density" description="Compact fits more jobs on screen.">
              <Segmented<Settings['density']>
                label="Display density"
                value={settings.density}
                onChange={(v) => update({ density: v })}
                options={[
                  { value: 'comfortable', label: 'Comfortable', disabled },
                  { value: 'compact', label: 'Compact', disabled },
                ]}
              />
            </Row>
          </SettingsSection>

          <SettingsSection
            id="settings-boards"
            title="Custom company career boards"
            description="Search specific companies directly through their applicant tracking system (ATS). Boards are queried by the matching ATS source."
          >
            <div className="py-3.5">
              <CustomBoardsManager boards={settings.customBoards} onChange={(v) => update({ customBoards: v })} disabled={disabled} />
            </div>
          </SettingsSection>

          <SettingsSection
            id="settings-data"
            title="Data"
            description="Your tracker lives only in this browser’s storage — there is no account and no cloud backup."
          >
            <div className="space-y-3 py-3.5">
              <p className="flex items-center gap-1.5 text-sm text-ink">
                <HardDrive className="h-4 w-4 text-ink-faint" aria-hidden />
                {hydrated
                  ? `${trackerStats.total} tracked ${trackerStats.total === 1 ? 'job' : 'jobs'} · ${trackerStats.applied} applied`
                  : 'Loading saved data…'}
              </p>
              <DataToolbar />
              <p className="text-xs text-ink-muted">
                Export a JSON backup regularly. Importing merges the file into your current tracker and reports what was added, updated or skipped.
                Clearing this site’s browser data also deletes the tracker.
              </p>
            </div>
          </SettingsSection>
        </div>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Reset all settings?"
        destructive
        confirmLabel="Reset settings"
        message="Search defaults, preferences, appearance, source choices and custom company boards return to their defaults. Your tracked jobs and notes are not affected."
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          resetSettings();
          toast('Settings were reset to their defaults', { tone: 'info' });
        }}
      />
    </div>
  );
}
