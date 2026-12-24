import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePerms } from '../auth';
import { useDebounced, useFetch } from '../hooks';
import { fmtMonth } from '../lib/treasury';
import { branchName, fmtDate, fmtTime, memberName } from '../utils';
import DateRangePicker from '../components/DateRangePicker';
import ExportPdfButton from '../components/ExportPdfButton';
import FilterChips from '../components/FilterChips';
import FilterSelect from '../components/FilterSelect';
import PrepCardForm from '../components/PrepCardForm';
import SearchInput from '../components/SearchInput';
import SearchSelect from '../components/SearchSelect';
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
  IconClipboard,
  IconPlus,
  IconShield,
} from '../components/ui';

/** One card: its day, its title, for which فرقة and where; then who wrote it, and whether a نشاط uses it. */
function CardRow({ c, repeat, lng, t }) {
  return (
    <li className={ITEM_LINE}>
      <Link
        to={`/prep-cards/${c.id}`}
        className="focus-ring grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-4 py-3 text-[0.8125rem] leading-snug text-muted-foreground transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]! sm:grid-cols-[2.75rem_minmax(0,1fr)_16rem] sm:items-center sm:gap-x-4 sm:px-5"
      >
        <DayMark iso={c.date} repeat={repeat} className="self-start pt-0.5 text-foreground" />
        <div className="min-w-0">
          <p className="text-[1.0625rem] leading-snug font-medium text-foreground [overflow-wrap:anywhere] sm:text-[0.9375rem]">
            <bdi>{c.title}</bdi>
          </p>
          <p className="mt-0.5">
            <MetaParts
              parts={[
                <span className="font-medium text-foreground">{branchName(c, lng)}</span>,
                fmtTime(c.start_time),
                c.place,
              ]}
            />
          </p>
        </div>
        <p className="col-start-2 sm:col-start-3">
          <MetaParts
            parts={[
              c.leader && <span className="sm:font-medium sm:text-foreground">{c.leader}</span>,
              c.matalib.length > 0 && t('session.matalibCount', { count: c.matalib.length }),
              c.session_id && t('prep.linked'),
            ]}
          />
        </p>
      </Link>
    </li>
  );
}

/**
 * أرشيف بطاقات التحضير: البطاقة تُعدّ قبل نشاط السبت بتفاصيله المسبقة، تبقى هنا
 * مؤرشفة و قابلة للتعديل في أي وقت، و تُحسب في سجلّ القائد الذي أعدّها.
 */
export default function PrepCards() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const navigate = useNavigate();
  const toast = useToast();
  const { has } = usePerms();
  const editable = has('prep.manage');

  const [q, setQ] = useState('');
  const [branch, setBranch] = useState('');
  const [leaderFilter, setLeaderFilter] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  // What a new card starts with: nothing from the header button, a نشاط's فرقة, date and
  // title from a link (?new=1&branch=&date=&title=&session=), or a whole card duplicated
  // (router state). Read once, then cleared, so a refresh doesn't reopen the dialog.
  const [defaults, setDefaults] = useState(null);
  const location = useLocation();
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const copy = location.state?.prepDefaults;
    if (sp.get('new') !== '1' && !copy) return;
    navigate(location.pathname, { replace: true, state: null });
    if (!editable) return;
    setDefaults(
      copy || {
        branch_id: sp.get('branch') || undefined,
        date: sp.get('date') || undefined,
        title: sp.get('title') || undefined,
        session_id: sp.get('session') || undefined,
      }
    );
    setCreating(true);
  }, [location, navigate, editable]);
  const openBlank = () => {
    setDefaults(null);
    setCreating(true);
  };

  const dq = useDebounced(q, 250);
  const params = new URLSearchParams();
  if (dq) params.set('q', dq);
  if (branch) params.set('branch', branch);
  if (leaderFilter) params.set('leader', leaderFilter);
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  const cards = useFetch(`/prep-cards?${params}`);
  const branches = useFetch('/branches');
  // Names only (/leader-options): /leaders needs leaders.read, which a قائد who writes
  // cards may not have — the «new card» dialog then showed nothing but a load error
  const leaders = useFetch('/leader-options');

  const branchList = branches.data || [];
  const leaderList = leaders.data || [];
  const list = cards.data || [];

  // The author and the dates live in the sheet of filters; the فرقة has its own row
  const sheetCount = [leaderFilter, from || to].filter(Boolean).length;
  const filtering = sheetCount > 0 || !!branch || !!q;
  const refreshing = cards.loading && !!cards.data;

  const setDates = ({ from: f, to: tt }) => {
    setFrom(f);
    setTo(tt);
  };
  function clearSheet() {
    setLeaderFilter('');
    setDates({ from: '', to: '' });
  }
  function clearFilters() {
    setQ('');
    setBranch('');
    clearSheet();
  }

  const chips = [
    (from || to) && {
      key: 'period',
      value:
        from && to
          ? `${fmtDate(from)} – ${fmtDate(to)}`
          : from
            ? `${t('session.dateFrom')} ${fmtDate(from)}`
            : `${t('session.dateTo')} ${fmtDate(to)}`,
      clear: () => setDates({ from: '', to: '' }),
    },
    leaderFilter && {
      key: 'leader',
      value: memberName(leaderList.find((l) => String(l.id) === String(leaderFilter)) || {}),
      clear: () => setLeaderFilter(''),
    },
  ].filter(Boolean);

  const months = [];
  for (const c of list) {
    const key = c.date.slice(0, 7);
    if (months.at(-1)?.key !== key) months.push({ key, rows: [] });
    months.at(-1).rows.push(c);
  }

  // The same list as on screen — the فرقة as the sheet's id, the rest as query
  const exportQuery = new URLSearchParams(params);
  exportQuery.delete('branch');

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <PageHeader
        title={t('prep.title')}
        beside
        // Not before the first answer: an empty list while loading is not «no results»
        description={
          !cards.data
            ? '\u00a0'
            : list.length === 0 && !filtering
              ? t('prep.subtitle')
              : t(filtering ? 'prep.resultCount' : 'prep.monthCount', { count: list.length })
        }
      >
        <ExportPdfButton kind="prep-list" id={branch || 0} query={exportQuery.toString()} compact />
        {editable && (
          <HeaderAction
            variant="default"
            icon={<IconPlus strokeWidth={2.25} />}
            label={t('prep.newCard')}
            onClick={openBlank}
          />
        )}
      </PageHeader>

      <div className="flex items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder={t('prep.searchPlaceholder')} className="min-w-0" />
        <FilterButton count={sheetCount} label={t('session.filters')} onClick={() => setFiltersOpen(true)} />
        <FilterSelect
          value={branch}
          onChange={setBranch}
          allLabel={t('member.allBranches')}
          ariaLabel={t('member.branch')}
          className="hidden w-auto min-w-44 rounded-xl sm:flex sm:h-10.5"
          icon={<IconShield className="opacity-60" />}
          options={branchList.map((b) => ({ value: b.id, label: branchName(b, lng) }))}
        />
        <DateRangePicker
          value={{ from, to }}
          onChange={setDates}
          className="hidden shrink-0 md:flex [&>button:first-child]:h-10.5 [&>button:first-child]:rounded-xl [&>button:first-child]:shadow-sm"
        />
      </div>

      {branchList.length > 1 && (
        <ChipRow
          className="sm:hidden"
          label={t('member.branch')}
          value={branch}
          onChange={setBranch}
          options={[
            { value: '', label: t('session.quickAll') },
            ...branchList.map((b) => ({ value: String(b.id), label: branchName(b, lng) })),
          ]}
        />
      )}
      <FilterChips chips={chips} onClearAll={clearSheet} />

      {cards.error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={cards.reload} retryLabel={t('error.retry')} />
      ) : (
        // clip, not hidden: the rounded corners still cut the rows, and the names of the
        // months can stick to the top of the screen
        <PageSheet aria-busy={cards.loading || undefined} className="overflow-clip">
          {!cards.data ? (
            <ListSkeleton />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<IconClipboard className="h-6 w-6" />}
              title={t(filtering ? 'common.noResults' : 'prep.noCards')}
              action={
                filtering ? (
                  <Button variant="outline" onClick={clearFilters}>
                    {t('common.clearFilters')}
                  </Button>
                ) : editable ? (
                  // Outline: the header's «بطاقة تحضير جديدة» stays the one filled action on screen
                  <Button variant="outline" onClick={openBlank}>
                    <IconPlus />
                    {t('prep.newCard')}
                  </Button>
                ) : null
              }
            >
              {t(filtering ? 'common.noResultsHint' : 'prep.noCardsHint')}
            </EmptyState>
          ) : (
            <div className={cn('transition-opacity', refreshing && 'opacity-60')}>
              {months.map(({ key, rows }) => (
                <section key={key} aria-labelledby={`prep-${key}`}>
                  <div className="sticky top-0 z-10 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-card px-4 pt-5 pb-1.5 sm:px-5">
                    <h2 id={`prep-${key}`} className="text-sm font-semibold">
                      {fmtMonth(key, lng)}
                    </h2>
                    <p className="text-[0.8125rem] tabular-nums text-muted-foreground">
                      {t('prep.monthCount', { count: rows.length })}
                    </p>
                  </div>
                  <ul className="[--line-start:4.5rem] sm:[--line-start:5rem]">
                    {rows.map((c, i) => (
                      <CardRow key={c.id} c={c} repeat={i > 0 && rows[i - 1].date === c.date} lng={lng} t={t} />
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
        size="lg"
        autoFocus={false}
        guard={false}
        footer={
          <div className="flex items-center gap-2">
            {sheetCount > 0 && (
              <Button variant="ghost" onClick={clearSheet} className="me-auto">
                {t('common.clearFilters')}
              </Button>
            )}
            <Button onClick={() => setFiltersOpen(false)} className="ms-auto max-sm:flex-1">
              {cards.data ? t('prep.showCount', { count: list.length }) : t('common.done')}
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t('session.dateRange')}</Label>
            <DateRangePicker
              block
              value={{ from, to }}
              onChange={setDates}
              // The outline of the field beside it, not a button's
              className="[&>button:first-child]:border-input [&>button:first-child]:shadow-none"
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('prep.author')}</Label>
            <SearchSelect
              value={leaderFilter}
              onChange={(e) => setLeaderFilter(e.target.value)}
              options={leaderList.map((l) => ({ value: l.id, label: memberName(l) }))}
              clearLabel={t('prep.allAuthors')}
              placeholder={t('prep.allAuthors')}
              searchPlaceholder={t('session.searchLeader')}
              emptyLabel={t('member.noListValue')}
              ariaLabel={t('prep.author')}
            />
          </div>
        </div>
      </Dialog>

      <PrepCardForm
        open={creating}
        onClose={() => setCreating(false)}
        defaults={defaults}
        branches={branches}
        leaders={leaders}
        onSaved={(card) => {
          setCreating(false);
          toast.success(t('prep.created'));
          navigate(`/prep-cards/${card.id}`);
        }}
      />
    </div>
  );
}
