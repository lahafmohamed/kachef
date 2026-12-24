import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePerms } from '../auth';
import { useFetch, useUrlField, useUrlFilters } from '../hooks';
import { useSection } from '../section';
import { branchName, fmtAmount, todayISO } from '../utils';
import { EVENT_KINDS, dayNumber, eventPhase, eventScopeLabels, fmtMonthShort, signed } from '../lib/events';
import { fmtScore } from '../lib/evaluations';
import EventFormDialog from '../components/EventForm';
import { readinessFacts } from '../components/CampSafety';
import FilterChips from '../components/FilterChips';
import FilterSelect from '../components/FilterSelect';
import SearchInput from '../components/SearchInput';
import {
  Button,
  ChipRow,
  cn,
  DayMark,
  Dialog,
  EmptyState,
  ErrorState,
  FilterButton,
  HeaderAction,
  IconPlus,
  IconShield,
  IconStar,
  IconTent,
  ITEM_LINE,
  Label,
  ListSkeleton,
  MetaParts,
  PageHeader,
  PageSheet,
  Sep,
  SheetTabs,
  useToast,
} from '../components/ui';

// Ongoing first, then what is coming (nearest first), then the archive (latest first)
const PHASES = ['ongoing', 'upcoming', 'past'];

// A scout year «2025-2026» runs September 1st to August 31st, as on the server
function scoutYearOf(iso) {
  const y = Number(iso.slice(0, 4));
  const start = Number(iso.slice(5, 7)) >= 9 ? y : y - 1;
  return `${start}-${start + 1}`;
}

// The year filter: next year (a camp gets planned ahead), this one, and five back
function yearOptions(today) {
  const start = Number(scoutYearOf(today).slice(0, 4)) + 1;
  return Array.from({ length: 7 }, (_, i) => `${start - i}-${start - i + 1}`);
}

const sum = (list, k) => list.reduce((n, e) => n + (e[k] || 0), 0);

/** The line that places it: whose it is, what kind, until when, where, and who runs it */
function whereParts(e, { t, lang, phase, branchList, bothSections }) {
  // A فرقة with its طلائع can outgrow a phone row: it wraps inside its own part
  const ink = (text) => <span className="font-medium whitespace-normal text-foreground">{text}</span>;
  const named = eventScopeLabels(e, branchList, lang);
  const days = dayNumber(e, e.end_date);
  const today = todayISO();
  // The head of the row gives the first day without its year: said here when it is not this one
  const year = [e.start_date, e.end_date].some((d) => d.slice(0, 4) !== today.slice(0, 4)) && e.end_date.slice(0, 4);
  const lastDay = [Number(e.end_date.slice(8, 10)), fmtMonthShort(e.end_date, lang), year].filter(Boolean).join(' ');
  return [
    ...(named.length ? named.map((b) => ink(b.label)) : [ink(t('event.wholeGroup'))]),
    // All أقسام in one list: a فرقة can share its name with another قسم's (البراعم, Baraem), so
    // whoever is not of الفتيان says which one it is, and so does a camp with no فرقة
    bothSections && (!named.length || e.section !== 'M') && t(`section.${e.section}`),
    t(`event.kind_${e.kind}`),
    phase === 'ongoing' ? (
      <span className="font-semibold text-success">
        {t('event.todayIsDay', { n: dayNumber(e, today), total: days })}
      </span>
    ) : (
      phase === 'upcoming' && (
        <span className="font-medium text-foreground">{t('event.startsIn', { count: 1 - dayNumber(e, today) })}</span>
      )
    ),
    days > 1 ? t('dashboard.agenda.until', { date: lastDay }) : year,
    phase !== 'ongoing' && days > 1 && t('event.dayCount', { count: days }),
    e.place?.trim(),
    e.leader_name,
  ];
}

// Whether money came in or went out for it: until then its row has no figures
const moneyMoved = (e) => e.collected > 0 || e.expenses > 0 || e.donations > 0 || !!e.funded;

/**
 * Who took part, over how many sessions, the قادة's mark («★ 4,3/5»), and «Gratuit» for whoever
 * sees the money. A zero is left out; that nobody is registered yet is said until the camp is
 * over. The mark stays out while the reader still owes his own, the server hides the others'
 * average from him until then.
 */
function peopleParts(e, { t, lang, over, canFees }) {
  const mark = !e.eval?.pending && e.eval?.count > 0 ? e.eval.average : null;
  return [
    e.participant_count > 0 ? (
      <span className="font-medium text-foreground">{t('event.participantCount', { count: e.participant_count })}</span>
    ) : (
      !over && t('event.noParticipants')
    ),
    e.session_count > 0 && t('event.sessionCount', { count: e.session_count }),
    mark !== null && mark !== undefined && (
      <span title={t('eval.listLabel', { count: e.eval.count })}>
        <IconStar className="me-1 inline size-3.5 -translate-y-px" />
        <span className="sr-only">{t('eval.listLabel', { count: e.eval.count })}</span>
        <span dir="ltr">
          <span className="font-medium text-foreground">{fmtScore(mark, lang)}</span>/5
        </span>
      </span>
    ),
    canFees && !e.fee && !e.expected && !moneyMoved(e) && t('event.free'),
  ].filter(Boolean);
}

/**
 * What is still to do, in one line: before the camp what is missing to leave (E1), then what
 * is left to collect and how many families to call (E2). «Prêt» once nothing is missing.
 */
function LeftToDo({ e, t, over, canFees }) {
  const ready = over ? null : readinessFacts(t, e);
  const left = [
    e.eval?.pending && t('eval.toDo'),
    ...(ready?.parts || []),
    canFees && e.outstanding > 0 && (
      <span>
        {t('campFile.unpaidLine', { amount: fmtAmount(e.outstanding), count: e.unpaid_families || e.unpaid_count || 0 })}
      </span>
    ),
  ].filter(Boolean);
  if (!ready?.ready && !left.length) return null;
  return (
    <p className="mt-1 text-[0.8125rem] leading-snug font-semibold tabular-nums text-warning first-letter:uppercase">
      {ready?.ready && (
        <span className="text-success">
          {t('safety.ready')}
          {left.length > 0 && <Sep />}
        </span>
      )}
      <MetaParts parts={left} />
    </p>
  );
}

/**
 * The money of one event at the end of its row: how much of it came in, then what is left
 * with the donations and what the caisses gave (less what went back), once the expenses are
 * paid. While nothing came in, the line in amber already says what is expected.
 */
function MoneyFigures({ e, t }) {
  if (!moneyMoved(e)) return null;
  const pct = e.collected > 0 && e.expected > 0 ? Math.min(100, Math.round((100 * e.collected) / e.expected)) : null;
  const balance = e.collected + e.donations + (e.funded || 0) - e.expenses;
  const spent = e.expenses > 0 || e.donations > 0 || !!e.funded;
  // A cut amount is a wrong one: the line wraps between the figures, each kept whole
  return (
    <div className="col-start-2 min-w-0 space-y-1.5 text-[0.8125rem] leading-snug text-muted-foreground sm:col-start-3">
      {pct !== null && (
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10">
            <span className="block h-full rounded-e-full bg-primary" style={{ width: `${pct}%` }} />
          </span>
          <span dir="ltr" className="shrink-0 text-sm leading-none font-semibold tabular-nums text-foreground">
            {pct}%
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 tabular-nums">
        {e.collected > 0 && (
          <p>
            {t('event.collected')}{' '}
            <span className="font-medium whitespace-nowrap text-foreground">
              {fmtAmount(e.collected, { unit: !(e.expected > 0) })}
            </span>
            {e.expected > 0 && <span className="whitespace-nowrap"> / {fmtAmount(e.expected)}</span>}
          </p>
        )}
        {spent && (
          <p className="whitespace-nowrap sm:ms-auto">
            {t('event.balance')}{' '}
            <span dir="ltr" className={cn('font-medium', balance < 0 ? 'text-destructive' : 'text-foreground')}>
              {signed(balance)}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

function EventRow({ e, phase, lang, t, branchList, showMoney, bothSections }) {
  const over = phase === 'past';
  const people = peopleParts(e, { t, lang, over, canFees: showMoney });
  return (
    <li className={ITEM_LINE}>
      <Link
        to={`/events/${e.id}`}
        className={cn(
          'focus-ring grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 py-3 transition-colors hover:bg-accent/40 sm:items-center sm:gap-x-4 sm:px-5',
          // 21rem: «Encaissé 1 020 000 / 1 215 000 F» and its balance hold on one line
          showMoney ? 'sm:grid-cols-[2.75rem_minmax(0,1fr)_19rem] xl:grid-cols-[2.75rem_minmax(0,1fr)_21rem]' : 'sm:grid-cols-[2.75rem_minmax(0,1fr)]'
        )}
      >
        <DayMark iso={e.start_date} sub="month" className="self-start pt-0.5" />
        <div className={cn('min-w-0 sm:self-start', showMoney && !moneyMoved(e) && 'sm:col-span-2')}>
          <p className="text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
            <bdi>{e.title}</bdi>
          </p>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts parts={whereParts(e, { t, lang, phase, branchList, bothSections })} />
          </p>
          {people.length > 0 && (
            <p className="mt-0.5 text-[0.8125rem] leading-snug tabular-nums text-muted-foreground">
              <MetaParts parts={people} />
            </p>
          )}
          <LeftToDo e={e} t={t} over={over} canFees={showMoney} />
        </div>
        {showMoney && <MoneyFigures e={e} t={t} />}
      </Link>
    </li>
  );
}

/**
 * المخيمات و الدورات: ما يجري الآن، ثم القادم، ثم الأرشيف. كل مخيم يقول أيامه و فرقه و
 * عدد مشاركيه و جلساته، و حسابه لمن يرى المبالغ.
 */
export default function Events() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const { has } = usePerms();
  const editable = has('events.manage');
  const canFees = has('events.read.fees');
  const { section } = useSection();

  const [sp, patch] = useUrlFilters();
  const [q, setQ] = useUrlField(sp, patch, 'q');
  const kind = EVENT_KINDS.includes(sp.get('kind')) ? sp.get('kind') : '';
  const years = yearOptions(todayISO());
  const year = years.includes(sp.get('year')) ? sp.get('year') : '';
  const branchId = /^\d+$/.test(sp.get('branch') || '') ? sp.get('branch') : '';
  // E2 : les camps où quelqu'un doit encore — pour qui voit les montants
  const unpaidOnly = canFees && sp.get('pay') === 'unpaid';
  const params = new URLSearchParams();
  if (sp.get('q')) params.set('q', sp.get('q'));
  if (kind) params.set('kind', kind);
  if (year) params.set('year', year);
  if (branchId) params.set('branch_id', branchId);

  const events = useFetch(`/events?${params}`);
  const branches = useFetch('/branches');
  const [creating, setCreating] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const refreshing = events.loading && !!events.data;

  const branchList = branches.data || [];
  // The فرق of the قسم on screen; both قسمان for an admin who sees both
  const branchOptions = branchList
    .filter((b) => !section || !b.section || b.section === section)
    .map((b) => ({ value: String(b.id), label: branchName(b, i18n.language) }));
  const all = events.data || [];
  const owing = all.filter((e) => e.unpaid_count > 0);
  const list = unpaidOnly ? owing : all;
  const filtering = !!(sp.get('q') || kind || year || branchId || unpaidOnly);
  const today = todayISO();
  const groups = PHASES.map((phase) => {
    const rows = list.filter((e) => eventPhase(e, today) === phase);
    // The server sends latest first; what is coming reads nearest first
    if (phase !== 'past') rows.reverse();
    return { phase, rows };
  }).filter((g) => g.rows.length > 0);
  const people = sum(list, 'participant_count');
  const collected = canFees ? sum(list, 'collected') : 0;
  const outstanding = canFees ? sum(list, 'outstanding') : 0;

  const clear = () => {
    setQ('');
    patch({ q: '', kind: '', year: '', branch: '', pay: '' });
  };
  const clearSheet = () => patch({ year: '', branch: '' });

  const yearSelect = (className) => (
    <FilterSelect
      value={year}
      onChange={(v) => patch({ year: v })}
      allLabel={t('event.allYears')}
      ariaLabel={t('event.scoutYear')}
      className={className}
      options={years.map((y) => ({ value: y, label: y }))}
    />
  );
  const branchSelect = (className) =>
    branchOptions.length > 1 && (
      <FilterSelect
        value={branchId}
        onChange={(v) => patch({ branch: v })}
        allLabel={t('event.allBranches')}
        ariaLabel={t('event.branch')}
        className={className}
        icon={<IconShield className="opacity-60" />}
        options={branchOptions}
      />
    );
  // On a phone the two selects live in a sheet: what they narrow stays said under the search
  const chips = [
    year && { key: 'year', label: t('event.scoutYear'), value: year, isolate: true, clear: () => patch({ year: '' }) },
    branchId && {
      key: 'branch',
      value: branchOptions.find((b) => b.value === branchId)?.label || t('event.branch'),
      clear: () => patch({ branch: '' }),
    },
  ].filter(Boolean);

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <PageHeader
        title={t('event.title')}
        description={
          list.length > 0 ? (
            <span className="tabular-nums">
              <MetaParts
                parts={[
                  t('event.totalEvents', { count: list.length }),
                  people > 0 && t('event.participantCount', { count: people }),
                ]}
              />
            </span>
          ) : (
            '\u00a0'
          )
        }
        beside
      >
        {editable && (
          <HeaderAction
            variant="default"
            icon={<IconPlus strokeWidth={2.25} />}
            label={t('event.new')}
            onClick={() => setCreating(true)}
          />
        )}
      </PageHeader>

      <div className="flex items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder={t('event.searchPlaceholder')} className="min-w-0" />
        <FilterButton
          count={chips.length}
          label={t('session.filters')}
          className="sm:hidden"
          onClick={() => setFiltersOpen(true)}
        />
        {yearSelect('hidden w-auto min-w-44 rounded-xl sm:flex sm:h-10.5')}
        {branchSelect('hidden w-auto min-w-44 rounded-xl sm:flex sm:h-10.5')}
      </div>

      <ChipRow
        label={t('event.kind')}
        value={kind}
        onChange={(v) => patch({ kind: v })}
        options={[
          { value: '', label: t('event.allKinds') },
          ...EVENT_KINDS.map((k) => ({ value: k, label: t(`event.kind_${k}`) })),
        ]}
      />
      {chips.length > 0 && (
        <div className="sm:hidden">
          <FilterChips chips={chips} onClearAll={clearSheet} />
        </div>
      )}

      {events.error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={events.reload} retryLabel={t('error.retry')} />
      ) : (
        <PageSheet aria-busy={events.loading || undefined} className="overflow-clip">
          {canFees && (owing.length > 0 || unpaidOnly) && (
            <SheetTabs
              label={t('event.payment')}
              value={unpaidOnly ? 'unpaid' : ''}
              onChange={(v) => patch({ pay: v })}
              options={[
                { value: '', label: t('member.tabAll'), count: all.length },
                { value: 'unpaid', label: t('campFile.unpaidFilter'), count: owing.length },
              ]}
            />
          )}
          {(collected > 0 || outstanding > 0) && (
            <p className="px-4 pt-3 text-[0.8125rem] leading-snug tabular-nums text-muted-foreground sm:px-5">
              <MetaParts
                parts={[
                  collected > 0 && t('event.totalCollected', { amount: fmtAmount(collected) }),
                  outstanding > 0 && (
                    <span className="font-medium text-warning">
                      {t('event.totalOutstanding', { amount: fmtAmount(outstanding) })}
                    </span>
                  ),
                ]}
              />
            </p>
          )}
          {!events.data ? (
            <ListSkeleton rows={4} />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<IconTent className="h-6 w-6" />}
              title={t(filtering ? 'common.noResults' : 'event.empty')}
              action={
                filtering ? (
                  <Button variant="outline" onClick={clear}>
                    {t('common.clearFilters')}
                  </Button>
                ) : editable ? (
                  // Outline: the header's «Nouveau camp ou formation» stays the one filled action
                  <Button variant="outline" onClick={() => setCreating(true)}>
                    <IconPlus />
                    {t('event.new')}
                  </Button>
                ) : null
              }
            >
              {t(filtering ? 'common.noResultsHint' : 'event.emptyHint')}
            </EmptyState>
          ) : (
            <div className={cn('transition-opacity', refreshing && 'opacity-60')}>
              {groups.map(({ phase, rows }) => (
                <section key={phase} aria-labelledby={`phase-${phase}`}>
                  <h2
                    id={`phase-${phase}`}
                    className="sticky top-0 z-10 bg-card px-4 pt-5 pb-1.5 text-sm font-semibold sm:px-5"
                  >
                    {t(`event.phase_${phase}`)}
                  </h2>
                  <ul className="[--line-start:4.5rem] sm:[--line-start:5rem]">
                    {rows.map((e) => (
                      <EventRow
                        key={e.id}
                        e={e}
                        phase={phase}
                        lang={i18n.language}
                        t={t}
                        branchList={branchList}
                        showMoney={canFees}
                        bothSections={!section}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </PageSheet>
      )}

      <Dialog
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={t('session.filters')}
        autoFocus={false}
        guard={false}
        footer={
          <div className="flex items-center gap-2">
            {chips.length > 0 && (
              <Button variant="ghost" onClick={clearSheet} className="me-auto">
                {t('common.clearFilters')}
              </Button>
            )}
            <Button onClick={() => setFiltersOpen(false)} className="ms-auto max-sm:flex-1">
              {events.data ? t('event.showCount', { count: list.length }) : t('common.done')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4.5">
          <div className="space-y-1.5">
            <Label>{t('event.scoutYear')}</Label>
            {yearSelect()}
          </div>
          {branchOptions.length > 1 && (
            <div className="space-y-1.5">
              <Label>{t('event.branch')}</Label>
              {branchSelect()}
            </div>
          )}
        </div>
      </Dialog>

      {editable && (
        <EventFormDialog
          open={creating}
          initial={null}
          onClose={() => setCreating(false)}
          onSaved={(ev) => {
            setCreating(false);
            toast.success(t('event.created'));
            navigate(`/events/${ev.id}`);
          }}
        />
      )}
    </div>
  );
}
