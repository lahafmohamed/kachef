import { displayError } from '../lib/errors';
import { Suspense, lazy, useId, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, isFeminine } from '../api';
import { usePerms, useAuth } from '../auth';
import { useBack, useFetch } from '../hooks';
import { toDate } from '../lib/date';
import { gendered, userText } from '../lib/meetings';
import { fmtMonth } from '../lib/treasury';
import { DecisionMeta } from '../components/MeetingParts';
import EventParticipations from '../components/EventParticipations';
import ExportPdfButton from '../components/ExportPdfButton';
import { ByYear } from '../components/Followup';
import { LeaderDuesCard } from '../components/LeaderDues';
import { AttendanceStrip, CodeTag, Fact, FactGroup, FileGroup, RateValue, UnderlineTabs, WhatsAppTile, phoneNumbers, telHref, waHref } from '../components/MemberParts';
import { PresenceTick } from '../components/RollCall';
import { avatarName, branchName, fmtDate, fmtPhone, memberName } from '../utils';
import {
  Avatar,
  Badge,
  Button,
  Card,
  DayMark,
  DetailHeader,
  DetailSheet,
  Dialog,
  EmptyState,
  ErrorState,
  Figure,
  Figures,
  HeaderAction,
  ITEM_LINE,
  IconTile,
  MetaParts,
  ProgressBar,
  Select,
  Sep,
  Skeleton,
  SkeletonPage,
  Spinner,
  cn,
  useToast,
  IconArchive,
  IconAward,
  IconBack,
  IconCalendar,
  IconCheck,
  IconPencil,
  IconPhone,
  IconSettings,
  IconShield,
} from '../components/ui';

// The file's form lives with the القادة page; it loads only when someone opens it here
const LeaderEditForm = lazy(() => import('./Leaders').then((m) => ({ default: m.LeaderEditForm })));

const TABS = ['activities', 'card', 'dues', 'events', 'meetings', 'amana', 'profile', 'history'];

// الدورات التدريبية، بترتيب تدرّجها — مطابقة لـ TRAINING_COURSES في الخادم
const TRAINING_COURSES = ['qaid', 'chara', 'mudarrib', 'qaid_tadrib', 'moed_haqiba'];

function ageOf(iso) {
  if (!iso) return null;
  const b = toDate(iso);
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) age--;
  return age;
}

/** His state in a نشاط, a meeting, his أمانة: a small light and its word, as on a عنصر's file. */
const MARK = {
  present: { key: 'session.present', dot: 'bg-primary', word: 'text-muted-foreground' },
  excused: { key: 'session.excused', dot: 'bg-warning', word: 'font-medium text-warning' },
  absent: { key: 'session.absent', dot: 'bg-destructive', word: 'font-medium text-destructive' },
};

function MarkWord({ status }) {
  const { t } = useTranslation();
  const mark = MARK[status];
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-2 text-[0.8125rem]', mark.word)}>
      <span aria-hidden="true" className={cn('size-2 rounded-full', mark.dot)} />
      {t(mark.key)}
    </span>
  );
}

/** A dated line of the file: its day, what it was, a word at its end. With `to`, it opens. */
function DatedLine({ iso, sub = 'month', to, title, meta, children }) {
  const line = 'flex min-h-15 items-center gap-3 px-4 py-2 sm:px-5';
  const inner = (
    <>
      <DayMark iso={iso} sub={sub} />
      <span className="min-w-0 flex-1">
        <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
          <bdi>{title}</bdi>
        </span>
        {meta && <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{meta}</span>}
      </span>
      {children}
    </>
  );
  return (
    <li className={ITEM_LINE}>
      {to ? (
        <Link to={to} className={cn(line, 'focus-ring transition-colors hover:bg-accent/40')}>
          {inner}
        </Link>
      ) : (
        <div className={line}>{inner}</div>
      )}
    </li>
  );
}

/** The title of a card of dated lines, how many there are at its end. */
function ListTitle({ count, children }) {
  return (
    <h2 className="flex items-baseline justify-between gap-3 px-4 pt-4 pb-1 text-[1.0625rem] font-semibold sm:px-5">
      {children}
      {count != null && <span className="text-[0.8125rem] font-normal tabular-nums text-muted-foreground">{count}</span>}
    </h2>
  );
}

// A نشاط of the القادة themselves has no فرقة: the API sends no branch name for it
const isLeadersOnly = (s) => !s.branch_name_fr && !s.branch_name_ar;

/** The أنشطة this قائد animated, grouped by month, newest first — each line opens its نشاط. */
function ActivityList({ rows, lang, feminine, t }) {
  const months = [];
  for (const s of rows) {
    const key = s.date.slice(0, 7);
    if (months.at(-1)?.key !== key) months.push({ key, rows: [] });
    months.at(-1).rows.push(s);
  }
  return (
    <div>
      {months.map(({ key, rows: mrows }) => {
        // As in the figures above: marked أنشطة only — an unmarked one says nothing yet
        const present = mrows.filter((s) => s.my_status === 'present').length;
        const marked = mrows.filter((s) => s.my_status).length;
        return (
          <section key={key} aria-labelledby={`act-${key}`}>
            <div className="flex items-baseline justify-between gap-3 px-4 pt-5 pb-1 sm:px-5">
              <h3 id={`act-${key}`} className="text-sm font-semibold">
                {fmtMonth(key, lang)}
              </h3>
              {marked > 0 && (
                <span className="text-[0.8125rem] tabular-nums text-muted-foreground">
                  <span aria-hidden="true">
                    {present}/{marked}
                  </span>
                  <span className="sr-only">{t('leader.monthPresence', { present, marked })}</span>
                </span>
              )}
            </div>
            <ul>
              {mrows.map((s) => (
                <DatedLine
                  key={s.id}
                  iso={s.date}
                  sub="weekday"
                  to={`/sessions/${s.id}`}
                  title={s.title}
                  meta={
                    <MetaParts
                      parts={[
                        isLeadersOnly(s) ? t('session.kindLeaders') : branchName(s, lang),
                        t(s.role === 'main' ? 'session.mainAnimator' : 'session.helper'),
                        s.present_count > 0 &&
                          t(feminine ? ['meeting.presentCountF', 'meeting.presentCount'] : 'meeting.presentCount', {
                            count: s.present_count,
                          }),
                      ]}
                    />
                  }
                >
                  {s.my_status ? (
                    <MarkWord status={s.my_status === 'present' ? 'present' : 'absent'} />
                  ) : (
                    <span className="shrink-0 text-[0.8125rem] text-muted-foreground">
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">{t('session.unmarked')}</span>
                    </span>
                  )}
                </DatedLine>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/**
 * بطاقة تقدم القائد: مطالب القادة للسنة، مطلبًا مطلبًا. لمن يملك التعديل السطرُ كلّه
 * زرّ — الإصبع لا يحتاج أن يصيب الدائرة الصغيرة، كما في تسجيل الحضور.
 */
function ProgressCard({ card, years, canEdit, pendingId, manageHref, onYear, onToggle, t }) {
  const pct = card.total ? Math.round((card.done_count / card.total) * 100) : 0;
  return (
    <Card className="overflow-hidden pb-2">
      <div className="px-4 pt-4 pb-2 sm:px-5">
        <div className="flex items-end gap-x-3">
          <div className="min-w-0 flex-1">
            <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('leader.card')}</p>
            <p className="mt-0.5 text-[1.625rem] font-semibold leading-tight tracking-[-0.025em] tabular-nums">
              {card.total > 0 ? (
                <>
                  {card.done_count}
                  <span className="text-base font-medium tracking-normal text-muted-foreground"> / {card.total}</span>
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </p>
          </div>
          {years.length > 0 && (
            <Select
              value={card.year}
              onChange={(e) => onYear(e.target.value)}
              aria-label={t('leader.cardYear')}
              className="w-auto border-transparent bg-field tabular-nums sm:h-8.5"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          )}
        </div>
        {card.total > 0 && <ProgressBar sun value={pct} label={t('leader.card')} className="mt-2.5" />}
        <p className="mt-3 text-[0.8125rem] leading-snug text-muted-foreground">
          {t(canEdit ? 'leader.cardHint' : 'leader.cardReadOnly')}
        </p>
      </div>

      {card.total === 0 ? (
        <EmptyState
          icon={<IconAward className="h-6 w-6" />}
          title={t('leader.cardEmpty')}
          className="py-10"
          action={
            manageHref ? (
              <Link
                to={manageHref}
                className="focus-ring inline-flex h-11 items-center gap-2 rounded-xl border border-input bg-card px-4 text-sm font-semibold transition-colors hover:bg-accent sm:h-10"
              >
                <IconSettings className="h-4 w-4" />
                {t('leader.cardManage')}
              </Link>
            ) : null
          }
        >
          {t('leader.cardEmptyHint')}
        </EmptyState>
      ) : (
        <ul className="[--line-start:3.25rem] sm:[--line-start:3.5rem]">
          {card.items.map((item) => {
            const pending = pendingId === item.id;
            const inner = (
              <>
                <span className="w-6 shrink-0 text-center text-[0.9375rem] font-semibold tabular-nums text-muted-foreground sm:text-sm">
                  {item.number}
                </span>
                <span className="min-w-0 flex-1 text-[0.9375rem] leading-snug">
                  <bdi>{item.label}</bdi>
                  {item.achieved_at && (
                    <span className="mt-0.5 block text-[0.8125rem] tabular-nums text-muted-foreground">
                      {fmtDate(item.achieved_at)}
                    </span>
                  )}
                </span>
                {/* On its way: the tick says so at once, before the server answers */}
                {pending ? (
                  <span aria-hidden="true" className="grid size-7.5 shrink-0 place-items-center text-muted-foreground">
                    <Spinner className="size-5" />
                  </span>
                ) : (
                  (canEdit || item.done) && <PresenceTick on={item.done} />
                )}
              </>
            );
            const row = 'flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-start sm:px-5';
            return (
              <li key={item.id} className={ITEM_LINE}>
                {canEdit ? (
                  <button
                    type="button"
                    aria-pressed={item.done}
                    aria-busy={pending || undefined}
                    onClick={() => onToggle(item)}
                    className={cn(row, 'focus-ring cursor-pointer transition-colors hover:bg-accent/40')}
                  >
                    {inner}
                  </button>
                ) : (
                  <div className={row}>
                    <span className="sr-only">{t(item.done ? 'leader.cardDone' : 'leader.cardNotDone')}</span>
                    {inner}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** The five courses as a ladder, lowest first: each step taken or still ahead. */
function CourseLadder({ courses, t }) {
  const have = new Set(courses);
  return (
    <ol className="space-y-2.5">
      {TRAINING_COURSES.map((c, i) => {
        const on = have.has(c);
        return (
          <li key={c} className="flex items-center gap-3 text-[0.9375rem] leading-snug">
            <span
              aria-hidden="true"
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums',
                on ? 'bg-primary text-primary-foreground' : 'bg-field text-muted-foreground'
              )}
            >
              {on ? <IconCheck className="size-3.5" strokeWidth={2.6} /> : i + 1}
            </span>
            <span className={on ? 'font-medium' : 'text-muted-foreground'}>
              {t(`leader.courseShort.${c}`)}
              <span className="sr-only"> — {t(on ? 'leader.courseTaken' : 'leader.courseNotTaken')}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** How often he came: the three counts, and under them (`children`) what they cover. */
function PresenceFigures({ counts, children }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2.5">
      <Figures className="grid-cols-3">
        {[
          ['present', 'text-foreground'],
          ['excused', 'text-warning'],
          ['absent', 'text-destructive'],
        ].map(([k, tone]) => (
          <Figure
            key={k}
            label={t(MARK[k].key)}
            value={<span className={counts[k] > 0 ? tone : 'text-muted-foreground'}>{counts[k]}</span>}
          />
        ))}
      </Figures>
      <p className="text-[0.8125rem] leading-snug text-muted-foreground sm:px-5">{children}</p>
    </div>
  );
}

/**
 * The قائد in the meetings: how often he came over the last twelve months, the absences
 * without word in a row, the تكاليف handed to him still to do, and his last ten meetings.
 */
function LeaderMeetings({ data, section, t }) {
  const a = data.attendance;
  const d = data.decisions;
  const today = new Date().toISOString().slice(0, 10);
  const called = a.present + a.excused + a.absent;
  return (
    <>
      <PresenceFigures counts={a}>
        <MetaParts
          parts={[
            called ? t('leader.meetingsSince', { count: called }) : t('leader.meetingsNone'),
            data.absent_streak >= 2 && (
              <span className="font-medium text-destructive">{t('leader.meetingsStreak', { count: data.absent_streak })}</span>
            ),
          ]}
        />
      </PresenceFigures>

      {/* التكاليف: what is still his to do, the late ones first by date */}
      <Card className="overflow-hidden pb-2">
        <div className="px-4 pt-4 pb-1.5 sm:px-5">
          <h2 className="text-[1.0625rem] font-semibold">{t('leader.meetingsTasks')}</h2>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts
              parts={[
                d.open + d.done === 0 && t('leader.meetingsTasksNone'),
                d.open > 0 && t('meeting.openCount', { count: d.open }),
                d.done > 0 && t('meeting.doneCount', { count: d.done }),
                d.late > 0 && (
                  <span className="font-medium text-destructive">{t('meeting.overdueCount', { count: d.late })}</span>
                ),
              ]}
            />
          </p>
        </div>
        {d.open_list.length > 0 && (
          <ul className="[--line-start:1rem] sm:[--line-start:1.25rem]">
            {d.open_list.map((x) => (
              <li key={x.id} className={ITEM_LINE}>
                <Link
                  to={`/meetings/${x.meeting_id}`}
                  className="focus-ring block px-4 py-3 transition-colors hover:bg-accent/40 sm:px-5"
                >
                  <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                    <bdi>{userText(x.text)}</bdi>
                  </span>
                  <DecisionMeta
                    d={x}
                    t={t}
                    today={today}
                    extra={[
                      <span key="from">
                        {t('meeting.fromMeeting', { date: fmtDate(x.meeting_date), title: userText(x.meeting_title) })}
                      </span>,
                    ]}
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {data.recent.length > 0 && (
        <Card className="overflow-hidden pb-2">
          <ListTitle>{t('leader.meetingsRecent')}</ListTitle>
          <ByYear rows={data.recent}>
            {(m) => (
              <DatedLine
                key={m.id}
                iso={m.date}
                to={`/meetings/${m.id}`}
                title={userText(m.title)}
                meta={
                  <MetaParts
                    parts={[
                      t(`meeting.kind_${m.kind}`),
                      m.chair && gendered(t, 'meeting.chair', section),
                      m.secretary && gendered(t, 'meeting.secretary', section),
                    ]}
                  />
                }
              >
                {MARK[m.status] && <MarkWord status={m.status} />}
              </DatedLine>
            )}
          </ByYear>
        </Card>
      )}
    </>
  );
}

/**
 * The قائد in his أمانة: what its أمين marked for him on the days the team went along
 * with the فرق — the figures of the chosen période, the absences without word in a
 * row, and the last sheets.
 */
function LeaderAmanaPresence({ data, section, t }) {
  const a = data.attendance;
  const marked = a.present + a.excused + a.absent;
  const rate = marked ? Math.round((a.present / marked) * 100) : null;
  return (
    <>
      <PresenceFigures counts={a}>
        <MetaParts
          parts={[
            marked ? t('amanaRoll.periodDays', { count: marked }) : t('amanaRoll.periodNone'),
            rate !== null && <RateValue rate={rate} />,
            data.absent_streak >= 2 && (
              <span className="font-medium text-destructive">
                {gendered(t, 'amanaRoll.streak', section, { count: data.absent_streak })}
              </span>
            ),
          ]}
        />
      </PresenceFigures>

      <Card className="overflow-hidden pb-2">
        <ListTitle>{t('amanaRoll.recent')}</ListTitle>
        <ByYear rows={data.recent}>
          {(r) => (
            <DatedLine
              key={r.roll_id}
              iso={r.date}
              title={r.title}
              meta={r.reason && t(`followup.reason.${r.reason}`)}
            >
              <MarkWord status={r.status} />
            </DatedLine>
          )}
        </ByYear>
      </Card>
    </>
  );
}

export default function LeaderDetail() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const back = useBack('/leaders');
  const toast = useToast();
  const { has } = usePerms();
  const { user } = useAuth();
  // Filling in بطاقة تقدم القائد is its own permission; everyone else reads it
  const canEditCard =
    has('leaders.progress.manage') || (has('leaders.progress.self') && Number(user?.leader_id) === Number(id));
  // '' = the year the server picks (the latest تشكيلة year)
  const [cardYear, setCardYear] = useState('');
  // Bug 13 : les chiffres de l'année scoute en cours, ou ('all') depuis toujours
  const [statsPeriod, setStatsPeriod] = useState('');
  const [sp, setSp] = useSearchParams();
  // His file, edited from here rather than from a row menu back on the list. The form
  // sends the phone back: only for who reads it (leaders.manage builds on it anyway).
  const canEditFile = has('leaders.manage') && has('leaders.contact');
  const isAdmin = user?.role === 'admin';
  const [editing, setEditing] = useState(false);
  const formId = useId();
  const [saving, setSaving] = useState(false);
  // The مطلب whose tick is on its way to the server
  const [toggling, setToggling] = useState(null);
  // الاشتراك الشهري: لمن يملك صلاحيته، و للقائد نفسه في صفحته
  const canSeeDues = has('leaders.dues') || Number(user?.leader_id) === Number(id);
  // المخيمات و الدورات: لمن يرى المخيمات
  const canEvents = has('events.read');
  // الاجتماعات: لمن يقرأ المحاضر
  const canMeetings = has('meetings.read');
  const allowed = (v) =>
    (v !== 'dues' || canSeeDues) && (v !== 'events' || canEvents) && (v !== 'meetings' || canMeetings);
  const tab = TABS.includes(sp.get('tab')) && allowed(sp.get('tab')) ? sp.get('tab') : 'activities';
  const setTab = (next) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        next === 'activities' ? n.delete('tab') : n.set('tab', next);
        return n;
      },
      { replace: true }
    );
  const {
    data: leader,
    setData: setLeader,
    loading,
    error,
    errorStatus,
    reload,
  } = useFetch(
    `/leaders/${id}?${new URLSearchParams({
      ...(cardYear ? { year: cardYear } : {}),
      ...(statsPeriod ? { period: statsPeriod } : {}),
    })}`
  );
  const events = useFetch(`/leaders/${id}/events`, { skip: !canEvents });

  async function toggleMatlab(item) {
    // One مطلب at a time: on a slow line a second tap would send the same state again
    if (toggling) return;
    setToggling(item.id);
    try {
      const card = await api.post(`/leaders/${id}/progress`, {
        year: leader.card.year,
        matlab_id: item.id,
        done: !item.done,
      });
      setLeader((l) => ({ ...l, card }));
      toast.success(t('leader.cardUpdated'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setToggling(null);
    }
  }

  if (loading && !leader) return <SkeletonPage detail rows={4} />;
  // A قائد that is not there to show — an old link, or one outside this account's قسم
  // (404 / 403): no retry brings him back, the way out does
  if (errorStatus === 404 || errorStatus === 403)
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={back} className="-ms-2">
          <IconBack className="rtl:rotate-180" />
          {t('leader.leadersList')}
        </Button>
        <Card>
          <EmptyState icon={<IconShield className="h-6 w-6" />} title={t('error.notFoundTitle')} headingAs="h1">
            {t('error.notFoundBody')}
          </EmptyState>
        </Card>
      </div>
    );
  if (error)
    return <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />;

  const name = memberName(leader);
  const active = leader.status === 'active';
  const age = ageOf(leader.birth_date);
  const phones = phoneNumbers(leader.phone);
  const roles = leader.current_roles;

  // Présence as an animator: marked أنشطة only — an unmarked one says nothing yet
  // The figures cover the chosen période (the server's stats_period); the list keeps it all
  const att = leader.attendance || { present: 0, absent: 0 };
  const marked = att.present + att.absent;
  const rate = marked ? Math.round((att.present / marked) * 100) : null;
  const statsRange = leader.stats_period;
  const inPeriod = (s) => !statsRange?.from || (s.date >= statsRange.from && s.date <= statsRange.to);
  const recent = leader.sessions
    .filter((s) => (s.my_status === 'present' || s.my_status === 'absent') && inPeriod(s))
    .slice(0, 10)
    .map((s) => ({ date: s.date, status: s.my_status }));
  const done = att.sessions ?? leader.sessions.length;
  const led = att.led ?? leader.sessions.filter((s) => s.role === 'main').length;

  // بطاقة تقدم القائد for the selected سنة — empty until the مطالب list is filled in
  const card = leader.card || { year: '', total: 0, done_count: 0, items: [] };

  // Role history by year, newest first
  const byYear = [];
  for (const a of leader.assignments) {
    const g = byYear.find((x) => x.year === a.year);
    if (g) g.roles.push(a);
    else byYear.push({ year: a.year, roles: [a] });
  }
  const visits = leader.visits || [];
  const preps = leader.prep_cards || [];

  return (
    <div className="space-y-5">
      <DetailHeader
        backLabel={t('leader.leadersList')}
        onBack={back}
        actions={
          <>
            <ExportPdfButton kind="leaders" id={leader.id} compact />
            {canEditFile && <HeaderAction icon={<IconPencil />} label={t('common.edit')} onClick={() => setEditing(true)} />}
          </>
        }
        lead={
          <Avatar
            photo={leader.photo}
            name={avatarName(leader)}
            eager
            className={cn('size-18 text-xl sm:size-20', !active && 'opacity-60 grayscale')}
          />
        }
        titleId="leader-name"
        title={name}
        meta={
          <>
            <span>
              <MetaParts
                parts={[
                  ...(roles.length ? roles.map((r) => r.title) : [t('leader.noRole')]),
                  age != null && t('common.age', { count: age }),
                  leader.join_year && t('leader.since', { year: leader.join_year }),
                ]}
              />
            </span>
            <CodeTag code={leader.code} className="text-[0.8125rem]" />
            {!active && <Badge variant="secondary">{t('member.inactive')}</Badge>}
          </>
        }
      />

      <DetailSheet>
        {leader.archived_at && (
          <p className="flex items-center gap-3 rounded-xl bg-warning-soft px-4 py-3 text-sm font-medium">
            <IconArchive className="size-5 shrink-0 text-warning" />
            {t(leader.archived_by ? 'member.archivedOnBy' : 'member.archivedOn', {
              date: fmtDate(leader.archived_at.slice(0, 10)),
              name: leader.archived_by,
            })}
          </p>
        )}

        {/* One line per number: a قائد's phone field sometimes holds two */}
        {phones.length > 0 && (
          <ul className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
            {phones.map((n) => (
              <li key={n} className="flex min-w-0 items-center gap-1 rounded-xl bg-field pe-1.5 sm:bg-card sm:shadow-sm">
                <a
                  href={telHref(n)}
                  aria-label={`${t('member.call')} ${name} — ${fmtPhone(n)}`}
                  className="focus-ring flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-accent sm:pe-3"
                >
                  <IconTile tint={6} className="size-10 rounded-full">
                    <IconPhone className="size-4.5" />
                  </IconTile>
                  <span className="min-w-0 leading-tight">
                    <span className="block text-[0.8125rem] text-muted-foreground">{t('leader.phone')}</span>
                    <span dir="ltr" className="mt-0.5 block whitespace-nowrap text-[0.9375rem] font-medium tabular-nums rtl:text-right">
                      {fmtPhone(n)}
                    </span>
                  </span>
                </a>
                <WhatsAppTile href={waHref(n)} label={`${t('member.whatsapp')} ${name} — ${fmtPhone(n)}`} />
              </li>
            ))}
          </ul>
        )}

        {/* ---------- The four figures a قائد المسؤول checks ---------- */}
        <div>
          {/* The période of the أنشطة and présence figures (bug 13): it reads as their title */}
          <Select
            value={statsPeriod}
            onChange={(e) => setStatsPeriod(e.target.value)}
            aria-label={t('statsPeriod.label')}
            className="-ms-2.5 w-auto gap-1 border-transparent bg-transparent px-2.5 font-semibold hover:border-transparent hover:bg-accent/60 sm:h-9"
          >
            <option value="">{t('statsPeriod.thisYear')}</option>
            <option value="all">{t('statsPeriod.allTime')}</option>
          </Select>
          <Figures className="sm:mt-1.5">
            <Figure
              label={t('leader.colPresence')}
              value={<RateValue rate={rate} />}
              context={marked > 0 && t('member.presentOf', { present: att.present, total: marked })}
            >
              {recent.length > 0 && <AttendanceStrip recent={recent} size="md" />}
            </Figure>
            <Figure
              label={t('leader.colActivities')}
              value={done}
              // «none yet» only when there is none at all: one he only helped in still counts
              context={done > 0 ? t('leader.ledShort', { count: led }) : t('leader.noActivities')}
            />
            {/* Not filled in: the same muted «—» as an empty بطاقة or présence */}
            <Figure
              label={t('leader.colService')}
              value={leader.years_ghadir ?? <span className="text-muted-foreground">—</span>}
              unit={leader.years_ghadir != null && t('common.yearsUnit', { count: leader.years_ghadir })}
              context={
                leader.years_total > leader.years_ghadir
                  ? t('leader.totalShort', { count: leader.years_total })
                  : leader.join_year && t('leader.since', { year: leader.join_year })
              }
            />
            <Figure
              label={t('leader.colCard')}
              value={card.total > 0 ? card.done_count : <span className="text-muted-foreground">—</span>}
              unit={card.total > 0 && `/ ${card.total}`}
            >
              {card.total > 0 && (
                <ProgressBar value={Math.round((card.done_count / card.total) * 100)} label={t('leader.card')} />
              )}
            </Figure>
          </Figures>
        </div>

        <div className="space-y-4">
          <UnderlineTabs
            items={[
              { id: 'activities', label: t('leader.colActivities'), count: leader.sessions.length + visits.length },
              { id: 'card', label: t('leader.colCard'), count: card.total ? `${card.done_count}/${card.total}` : null },
              ...(canSeeDues ? [{ id: 'dues', label: t('dues.tab') }] : []),
              // A camp he was taken off the list of is in his file, but not among those he took part in
              ...(canEvents
                ? [{ id: 'events', label: t('nav.events'), count: events.data?.filter((e) => !e.withdrawn).length || null }]
                : []),
              ...(leader.meetings
                ? [{ id: 'meetings', label: t('meeting.title') }]
                : []),
              // حضور الأمانة: only for a قائد his أمين has already marked
              ...(leader.amana_presence ? [{ id: 'amana', label: t('amanaRoll.tab') }] : []),
              { id: 'profile', label: t('member.profile') },
              { id: 'history', label: t('member.history') },
            ]}
            value={tab}
            onChange={setTab}
            label={name}
            idPrefix="leader-tab"
            panelId="leader-panel"
          />

          <div id="leader-panel" role="tabpanel" aria-labelledby={`leader-tab-${tab}`} className="space-y-4">
            {tab === 'dues' && <LeaderDuesCard endpoint={`/leaders/${leader.id}/dues`} />}
            {tab === 'activities' && (
              <>
                <Card className="overflow-hidden">
                  {leader.sessions.length === 0 ? (
                    <EmptyState icon={<IconShield className="h-6 w-6" />} title={t('leader.noActivities')}>
                      {t('leader.noActivitiesHint')}
                    </EmptyState>
                  ) : (
                    <ActivityList rows={leader.sessions} lang={lang} feminine={isFeminine(leader.section)} t={t} />
                  )}
                </Card>

                {/* زيارات الأهل — listed apart from the أنشطة this قائد animated */}
                {visits.length > 0 && (
                  <Card className="overflow-hidden pb-2">
                    <ListTitle count={visits.length}>{t('session.familyVisits')}</ListTitle>
                    <ByYear rows={visits}>
                      {(v) => (
                        <DatedLine
                          key={v.id}
                          iso={v.date}
                          to={`/sessions/${v.id}`}
                          title={v.title}
                          meta={
                            <>
                              <MetaParts
                                parts={[
                                  branchName(v, lang),
                                  t(v.role === 'main' ? 'session.mainAnimator' : 'session.helper'),
                                ]}
                              />
                              {/* The عناصر visited: a long list wraps between two names, never inside one */}
                              {v.members?.length > 0 && (
                                <>
                                  <Sep />
                                  {v.members.map((m, i) => (
                                    <span key={m.id}>
                                      {i > 0 && t('member.listSep')}
                                      <bdi className="whitespace-nowrap">{memberName(m)}</bdi>
                                    </span>
                                  ))}
                                </>
                              )}
                            </>
                          }
                        />
                      )}
                    </ByYear>
                  </Card>
                )}
              </>
            )}

            {tab === 'card' && (
              <ProgressCard
                card={card}
                years={leader.card_years || []}
                canEdit={canEditCard}
                pendingId={toggling}
                // The list is the admin's to fill (الإعدادات): the empty card leads him there
                manageHref={isAdmin ? '/settings#leader-matalib' : null}
                onYear={setCardYear}
                onToggle={toggleMatlab}
                t={t}
              />
            )}

            {tab === 'profile' && (
              <Card className="py-1.5">
                <FactGroup title={t('member.sectionIdentity')}>
                  <Fact label={t('member.birthDate')}>
                    {leader.birth_date && (
                      <span className="tabular-nums">
                        {fmtDate(leader.birth_date)}
                        {age != null && <><Sep />{t('common.age', { count: age })}</>}
                      </span>
                    )}
                  </Fact>
                  <Fact label={t('member.birthPlace')}>{leader.birth_place}</Fact>
                  <Fact label={t('leader.maritalStatus')}>
                    {leader.marital_status && t(leader.marital_status === 'married' ? 'leader.married' : 'leader.single')}
                  </Fact>
                  <Fact label={t('member.bloodType')}>{leader.blood_type && <span dir="ltr">{leader.blood_type}</span>}</Fact>
                  <Fact label={t('member.addressAbidjan')}>{leader.address_abidjan}</Fact>
                  <Fact label={t('member.addressLebanon')}>{leader.address_lebanon}</Fact>
                </FactGroup>
                <FactGroup title={t('leader.sectionPath')}>
                  <Fact label={t('leader.joinYear')}>
                    {leader.join_year && <span className="tabular-nums">{leader.join_year}</span>}
                  </Fact>
                  <Fact label={t('leader.yearsGhadir')}>
                    {leader.years_ghadir != null && <span className="tabular-nums">{leader.years_ghadir}</span>}
                  </Fact>
                  <Fact label={t('leader.yearsTotal')}>
                    {leader.years_total != null && <span className="tabular-nums">{leader.years_total}</span>}
                  </Fact>
                  <Fact label={t('leader.education')}>{leader.education}</Fact>
                </FactGroup>
                <FileGroup title={t('leader.trainingLevel')}>
                  <CourseLadder courses={leader.training_level || []} t={t} />
                </FileGroup>
              </Card>
            )}

            {tab === 'events' && canEvents && <EventParticipations state={events} feminine={isFeminine(leader.section)} />}

            {tab === 'meetings' && leader.meetings && <LeaderMeetings data={leader.meetings} section={leader.section} t={t} />}

            {tab === 'amana' && leader.amana_presence && (
              <LeaderAmanaPresence data={leader.amana_presence} section={leader.section} t={t} />
            )}

            {tab === 'history' && (
              <>
                {byYear.length === 0 && preps.length === 0 && (
                  <Card>
                    <EmptyState icon={<IconCalendar className="h-6 w-6" />} title={t('leader.historyEmpty')} />
                  </Card>
                )}

                {/* One line per سنة: what this قائد held in the تشكيلة that year */}
                {byYear.length > 0 && (
                  <Card className="overflow-hidden pb-2">
                    <ListTitle>{t('leader.rolesHistory')}</ListTitle>
                    <ol className="[--line-start:1rem] sm:[--line-start:1.25rem]">
                      {byYear.map((g) => (
                        <li
                          key={g.year}
                          className={cn(ITEM_LINE, 'gap-x-6 px-4 py-3 sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:px-5')}
                        >
                          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                            <bdi dir="ltr" className="font-semibold tabular-nums">
                              {g.year}
                            </bdi>
                            {g.year === leader.year && (
                              <span className="text-[0.8125rem] text-muted-foreground">{t('leader.currentRoles')}</span>
                            )}
                          </p>
                          <ul className="mt-1.5 space-y-2.5 sm:mt-0">
                            {g.roles.map((r) => (
                              <li key={r.id}>
                                <span className="block text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                                  <bdi>{r.title}</bdi>
                                </span>
                                <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                                  {r.branch_id ? <bdi>{branchName(r, lang)}</bdi> : t('leader.amanat')}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ol>
                  </Card>
                )}

                {/* بطاقات التحضير التي أعدّها — تشهد في سجلّه أنه حضّر لأنشطته قبل السبت */}
                {preps.length > 0 && (
                  <Card className="overflow-hidden pb-2">
                    <ListTitle count={preps.length}>{t('prep.leaderSection')}</ListTitle>
                    <ByYear rows={preps}>
                      {(c) => (
                        <DatedLine
                          key={c.id}
                          iso={c.date}
                          to={`/prep-cards/${c.id}`}
                          title={c.title}
                          meta={<bdi>{branchName(c, lang)}</bdi>}
                        />
                      )}
                    </ByYear>
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      </DetailSheet>

      {canEditFile && (
        <Dialog
          open={editing}
          onClose={() => setEditing(false)}
          size="lg"
          title={t('leader.editLeader')}
          description={name}
          footer={
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <Button variant="outline" onClick={() => setEditing(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form={formId} loading={saving}>
                {t('common.save')}
              </Button>
            </div>
          }
        >
          {editing && (
            <Suspense
              fallback={
                <div className="space-y-3" aria-busy="true">
                  <Skeleton className="h-10" />
                  <Skeleton className="h-10" />
                  <Skeleton className="h-10" />
                </div>
              }
            >
              <LeaderEditForm
                leader={leader}
                formId={formId}
                onSaving={setSaving}
                onSaved={() => {
                  setEditing(false);
                  reload({ quiet: true });
                  toast.success(t('leader.updated'));
                }}
              />
            </Suspense>
          )}
        </Dialog>
      )}
    </div>
  );
}
