import { Fragment, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePerms } from '../auth';
import { useFetch, useUrlField, useUrlFilters } from '../hooks';
import { useSection } from '../section';
import { LEGACY_MEETING_KINDS, MEETING_KINDS, timeRange, userText } from '../lib/meetings';
import { fmtMonth } from '../lib/treasury';
import { branchName, fmtDate, todayISO } from '../utils';
import DateRangePicker from '../components/DateRangePicker';
import ExportPdfButton from '../components/ExportPdfButton';
import FilterChips from '../components/FilterChips';
import FilterSelect from '../components/FilterSelect';
import MeetingFormDialog from '../components/MeetingForm';
import { attendanceLine } from '../components/MeetingParts';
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
  ITEM_LINE,
  Label,
  ListSkeleton,
  MetaParts,
  PageHeader,
  PageSheet,
  useToast,
  Sep,
  IconCheckAll,
  IconMessages,
  IconPlus,
  IconShield,
} from '../components/ui';

const countsOf = (m) => ({
  present: m.present_count,
  absent: m.absent_count,
  excused: m.excused_count,
  guests: m.guest_count,
});
const isMarked = (m) => Object.values(countsOf(m)).some((n) => n > 0);

/** What is left to do on it, its call once held or its agenda before: the only amber of the row. */
const missing = (m, t, upcoming) =>
  upcoming ? !m.item_count && t('meeting.noAgendaYet') : !isMarked(m) && t('meeting.attendanceNotTaken');

/** «3 décisions · 1 en retard»: how many, then what is left of them. */
function DecisionTally({ total, open, overdue, className, t }) {
  return (
    <>
      <span className={cn('whitespace-nowrap', className)}>{t('meeting.decisionCount', { count: total })}</span>
      <Sep />
      {overdue > 0 ? (
        <span className="whitespace-nowrap font-semibold text-destructive">{t('meeting.overdueCount', { count: overdue })}</span>
      ) : open > 0 ? (
        <span className="whitespace-nowrap">{t('meeting.openCount', { count: open })}</span>
      ) : (
        <span className="whitespace-nowrap font-medium text-success">{t('meeting.allDone')}</span>
      )}
    </>
  );
}

/**
 * The aside of a meeting line: who came, then what was decided and what of it is late.
 * A meeting still to come says how many points its agenda holds instead.
 */
function MeetingFigures({ m, t, upcoming }) {
  const [present, ...others] = attendanceLine(countsOf(m), t, m.section);
  return (
    <div className="col-start-2 min-w-0 space-y-0.5 text-[0.8125rem] leading-snug tabular-nums text-muted-foreground empty:hidden sm:col-start-3">
      {upcoming && m.item_count > 0 && <p>{t('meeting.itemCount', { count: m.item_count })}</p>}
      {!upcoming && isMarked(m) && (
        <p>
          <span className="font-medium text-foreground">{present}</span>
          {others.map((x) => (
            <Fragment key={x}>
              {t('member.listSep')}
              <span className="whitespace-nowrap">{x}</span>
            </Fragment>
          ))}
        </p>
      )}
      {m.decision_count > 0 ? (
        <p>
          <DecisionTally
            total={m.decision_count}
            open={m.open_count}
            overdue={m.overdue_count}
            className="font-medium text-foreground"
            t={t}
          />
        </p>
      ) : (
        !upcoming && <p>{t('meeting.noDecisionYet')}</p>
      )}
    </div>
  );
}

/** On one quiet line: the فرق first and in ink, they tell two meetings apart, then the rest. */
function MeetingRow({ m, repeat, lng, t, bothSections, today }) {
  const upcoming = m.date > today;
  const chaired = m.chair && t('meeting.chairedBy', { name: m.chair });
  const scope = m.branches.length > 0 ? m.branches.map((b) => branchName(b, lng)) : [t('meeting.wholeGroup')];
  const left = missing(m, t, upcoming);
  return (
    <li className={ITEM_LINE}>
      <Link
        to={`/meetings/${m.id}`}
        className="focus-ring grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-4 py-3 transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]! sm:grid-cols-[2.75rem_minmax(0,1fr)_16rem] sm:items-center sm:gap-x-4 sm:px-5"
      >
        {/* The meetings to come run over several months under one heading */}
        <DayMark iso={m.date} sub={upcoming ? 'month' : 'weekday'} repeat={repeat} className="self-start pt-0.5" />
        <div className="min-w-0">
          <p className="text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
            <bdi>{userText(m.title)}</bdi>
          </p>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts
              parts={[
                ...scope.map((name) => <span className="font-medium text-foreground">{name}</span>),
                t(`meeting.kind_${m.kind}`),
                bothSections && t(`section.${m.section}`),
                m.start_time && <span dir={lng === 'ar' ? 'rtl' : 'ltr'}>{timeRange(m)}</span>,
                m.place,
                // Whole on its line, unless the name itself is a long one
                chaired && (m.chair.length <= 24 ? <span>{chaired}</span> : chaired),
              ]}
            />
          </p>
          {left && <p className="mt-1 text-[0.8125rem] leading-snug font-semibold text-warning">{left}</p>}
        </div>
        <MeetingFigures m={m} t={t} upcoming={upcoming} />
      </Link>
    </li>
  );
}

/** A month of the minutes, or the meetings to come: its name stays in view while its rows go by. */
function Period({ id, title, note, rows, ...row }) {
  return (
    <section aria-labelledby={id}>
      <div className="sticky top-0 z-10 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-card px-4 pt-5 pb-1.5 sm:px-5">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        {note && <p className="text-[0.8125rem] tabular-nums text-muted-foreground">{note}</p>}
      </div>
      <ul className="[--line-start:4.5rem] sm:[--line-start:5rem]">
        {rows.map((m, i) => (
          <MeetingRow key={m.id} m={m} repeat={i > 0 && rows[i - 1].date === m.date} {...row} />
        ))}
      </ul>
    </section>
  );
}

/** Upcoming meetings first, nearest first; then the minutes, month by month, latest first. */
function groupMeetings(list, today) {
  const upcoming = list.filter((m) => m.date > today).reverse();
  const months = [];
  for (const m of list) {
    if (m.date > today) continue;
    const key = m.date.slice(0, 7);
    if (months.at(-1)?.key !== key) months.push({ key, rows: [] });
    months.at(-1).rows.push(m);
  }
  return { upcoming, months };
}

/**
 * الاجتماعات: the minutes of every meeting — what it was about, who came, what was said
 * on each point and what was decided.
 */
export default function Meetings() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const navigate = useNavigate();
  const toast = useToast();
  const { has } = usePerms();
  const editable = has('meetings.manage');
  const { section } = useSection();

  const [sp, patch] = useUrlFilters();
  const [q, setQ] = useUrlField(sp, patch, 'q');
  const kind = [...MEETING_KINDS, ...LEGACY_MEETING_KINDS].includes(sp.get('kind')) ? sp.get('kind') : '';
  const branch = sp.get('branch') || '';
  const from = sp.get('from') || '';
  const to = sp.get('to') || '';
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  const params = new URLSearchParams();
  if (sp.get('q')) params.set('q', sp.get('q'));
  if (kind) params.set('kind', kind);
  if (branch) params.set('branch', branch);
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  const meetings = useFetch(`/meetings?${params}`);
  const branches = useFetch('/branches');
  const branchList = (branches.data || []).filter((b) => !section || b.section === section);
  const list = meetings.data || [];
  const today = todayISO();
  const { upcoming, months } = groupMeetings(list, today);

  const activeFilters = [kind, branch, from || to].filter(Boolean).length;
  const filtering = activeFilters > 0 || !!sp.get('q');
  const clear = () => {
    setQ('');
    patch({ q: '', kind: '', branch: '', from: '', to: '' });
  };

  // A meeting is usually chaired and written up by the same two: the form starts from the last one
  const previous = list.find((m) => m.date <= today) || list[0] || null;

  // What was decided over the whole list, and what of it is still to be done
  const sum = (key) => list.reduce((n, m) => n + m[key], 0);
  const decided = sum('decision_count');
  const refreshing = meetings.loading && !!meetings.data;
  const rowProps = { lng, t, bothSections: !section, today };
  const kindOptions = MEETING_KINDS.map((k) => ({ value: k, label: t(`meeting.kind_${k}`) }));
  const scopeOptions = [
    { value: 'group', label: t('meeting.wholeGroupOnly') },
    ...branchList.map((b) => ({ value: String(b.id), label: branchName(b, lng) })),
  ];
  // The type and the dates as removable chips; the فرقة already shows on its own row
  const chips = [
    kind && { key: 'kind', value: t(`meeting.kind_${kind}`), clear: () => patch({ kind: '' }) },
    (from || to) && {
      key: 'period',
      value:
        from && to
          ? `${fmtDate(from)} – ${fmtDate(to)}`
          : from
            ? `${t('session.dateFrom')} ${fmtDate(from)}`
            : `${t('session.dateTo')} ${fmtDate(to)}`,
      clear: () => patch({ from: '', to: '' }),
    },
  ].filter(Boolean);

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <PageHeader
        title={t('meeting.title')}
        beside
        // Not before the first answer: an empty list while loading is not «no results»
        description={
          !meetings.data ? (
            '\u00a0'
          ) : list.length === 0 && !filtering ? (
            t('meeting.subtitle')
          ) : (
            <>
              {t(filtering ? 'meeting.resultCount' : 'meeting.monthCount', { count: list.length })}
              {decided > 0 && (
                <>
                  <Sep />
                  <DecisionTally total={decided} open={sum('open_count')} overdue={sum('overdue_count')} t={t} />
                </>
              )}
            </>
          )
        }
      >
        {/* Le suivi des تكاليف encore à faire, toutes réunions confondues: its sheet, with
            the PDF / Excel download in its bar (kind meeting-decisions) */}
        <HeaderAction
          icon={<IconCheckAll />}
          label={t('meeting.decisionsSheet')}
          onClick={() => navigate('/print/meeting-decisions/0?status=open')}
        />
        <ExportPdfButton kind="meetings-list" id={0} query={params.toString()} compact />
        {editable && (
          <HeaderAction
            variant="default"
            icon={<IconPlus strokeWidth={2.25} />}
            label={t('meeting.new')}
            onClick={() => setCreating(true)}
          />
        )}
      </PageHeader>

      {/* The search, then the filters: one sheet on a phone, side by side on a wide screen */}
      <div className="flex items-center gap-2">
        <SearchInput className="min-w-0" value={q} onChange={setQ} placeholder={t('meeting.searchPlaceholder')} />
        <FilterButton
          className="xl:hidden"
          count={activeFilters}
          label={t('session.filters')}
          onClick={() => setFiltersOpen(true)}
        />
        <FilterSelect
          value={kind}
          onChange={(v) => patch({ kind: v })}
          allLabel={t('meeting.allKinds')}
          ariaLabel={t('meeting.kind')}
          className="hidden w-auto min-w-40 rounded-xl sm:h-10.5 xl:flex"
          options={kindOptions}
        />
        <FilterSelect
          value={branch}
          onChange={(v) => patch({ branch: v })}
          allLabel={t('meeting.allScopes')}
          ariaLabel={t('meeting.scope')}
          className="hidden w-auto min-w-44 rounded-xl sm:flex sm:h-10.5"
          icon={<IconShield className="opacity-60" />}
          options={scopeOptions}
        />
        <DateRangePicker
          value={{ from, to }}
          onChange={({ from: f, to: tt }) => patch({ from: f, to: tt })}
          className="hidden shrink-0 xl:flex [&>button:first-child]:h-10.5 [&>button:first-child]:rounded-xl"
        />
      </div>

      <ChipRow
        className="sm:hidden"
        label={t('meeting.scope')}
        value={branch}
        onChange={(v) => patch({ branch: v })}
        options={[{ value: '', label: t('session.quickAll') }, ...scopeOptions]}
      />
      <FilterChips chips={chips} onClearAll={clear} />

      {meetings.error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={meetings.reload} retryLabel={t('error.retry')} />
      ) : (
        // clip, not hidden: the rounded corners still cut the rows, and the names of the
        // months can stick to the top of the screen
        <PageSheet aria-busy={meetings.loading || undefined} className="overflow-clip">
          {!meetings.data ? (
            <ListSkeleton />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<IconMessages className="h-6 w-6" />}
              title={t(filtering ? 'common.noResults' : 'meeting.empty')}
              action={
                filtering ? (
                  <Button variant="outline" onClick={clear}>
                    {t('common.clearFilters')}
                  </Button>
                ) : editable ? (
                  // Outline: the header's «Nouvelle réunion» stays the one filled action
                  <Button variant="outline" onClick={() => setCreating(true)}>
                    <IconPlus />
                    {t('meeting.new')}
                  </Button>
                ) : null
              }
            >
              {t(filtering ? 'common.noResultsHint' : 'meeting.emptyHint')}
            </EmptyState>
          ) : (
            <div className={cn('transition-opacity', refreshing && 'opacity-60')}>
              {upcoming.length > 0 && (
                <Period id="meetings-upcoming" title={t('meeting.upcoming')} rows={upcoming} {...rowProps} />
              )}
              {months.map(({ key, rows }) => (
                <Period
                  key={key}
                  id={`meetings-${key}`}
                  title={fmtMonth(key, lng)}
                  note={t('meeting.monthCount', { count: rows.length })}
                  rows={rows}
                  {...rowProps}
                />
              ))}
            </div>
          )}
        </PageSheet>
      )}

      <Dialog
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={t('session.filters')}
        size="lg"
        autoFocus={false}
        guard={false}
        footer={
          <div className="flex items-center gap-2">
            {activeFilters > 0 && (
              <Button variant="ghost" onClick={clear} className="me-auto">
                {t('common.clearFilters')}
              </Button>
            )}
            <Button onClick={() => setFiltersOpen(false)} className="ms-auto max-sm:flex-1">
              {meetings.data ? t('meeting.showCount', { count: list.length }) : t('common.done')}
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t('meeting.kind')}</Label>
            <FilterSelect
              value={kind}
              onChange={(v) => patch({ kind: v })}
              allLabel={t('meeting.allKinds')}
              ariaLabel={t('meeting.kind')}
              options={kindOptions}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('meeting.scope')}</Label>
            <FilterSelect
              value={branch}
              onChange={(v) => patch({ branch: v })}
              allLabel={t('meeting.allScopes')}
              ariaLabel={t('meeting.scope')}
              icon={<IconShield className="opacity-60" />}
              options={scopeOptions}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('session.dateRange')}</Label>
            <DateRangePicker block value={{ from, to }} onChange={({ from: f, to: tt }) => patch({ from: f, to: tt })} />
          </div>
        </div>
      </Dialog>

      {editable && (
        <MeetingFormDialog
          open={creating}
          initial={null}
          previous={previous}
          onClose={() => setCreating(false)}
          onSaved={(m) => {
            setCreating(false);
            toast.success(t('meeting.created'));
            navigate(`/meetings/${m.id}`);
          }}
        />
      )}
    </div>
  );
}
