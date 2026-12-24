import { displayError } from '../lib/errors';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { api, isFeminine, leaderFits } from '../api';
import { useAuth, usePerms } from '../auth';
import { useBack, useFetch } from '../hooks';
import ExportPdfButton from '../components/ExportPdfButton';
import { fmtDueMonth } from '../components/LeaderDues';
import { MemberDuesDialog } from '../components/MemberDues';
import { DayBar, MEMBER_STATUSES, PresenceTick, RollDock, RollRow, RollSheet } from '../components/RollCall';
import SessionEditDialog from '../components/SessionEditDialog';
import AttachedFiles from '../components/AttachedFiles';
import SessionExpenses, { SessionDonations, SessionMoneyFigures, sessionMoney } from '../components/SessionExpenses';
import SessionEvaluation from '../components/SessionEvaluation';
import SessionHistory, { fmtAtDate, fmtWhen } from '../components/SessionHistory';
import { VisitFamilies, VisitReportCard } from '../components/VisitReport';
import { fmtScore, scoreTone } from '../lib/evaluations';
import { UnderlineTabs } from '../components/MemberParts';
import SearchInput from '../components/SearchInput';
import { signed } from '../lib/events';
import { fmtLongDate } from '../lib/meetings';
import { resultTone } from '../lib/treasury';
import { activityTypeKey, avatarName, branchName, fmtAmount, fmtDate, fmtTime, memberName, todayISO } from '../utils';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  DetailHeader,
  DetailSheet,
  Dialog,
  EmptyState,
  ErrorState,
  Figure,
  Figures,
  HeaderAction,
  IconTile,
  Input,
  ITEM_LINE,
  Label,
  MetaParts,
  PageSheet,
  SegmentedControl,
  Select,
  Sep,
  SkeletonPage,
  Spinner,
  useConfirm,
  useToast,
  IconAlert,
  IconArrow,
  IconBack,
  IconCalendar,
  IconCheck,
  IconCheckAll,
  IconChevronDown,
  IconClipboard,
  IconLock,
  IconPencil,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconStar,
  IconTrash,
  IconUserCheck,
  IconUsers,
  IconX,
} from '../components/ui';
import { nameMatches, personMatches } from '../lib/nameSearch';
import { MatalibNamed } from '../components/MatalibCatalog';
import { useAbsenceThreshold } from '../components/Followup';

const ANIMATOR_STATUSES = MEMBER_STATUSES.filter((s) => s.value !== 'excused');

// What the roster can be narrowed to: each mark, nobody marked yet, — on a paid
// نشاط — who came without paying, and who still owes the month's dues (all of it, or
// what is left of it)
const ROSTER_FILTERS = ['present', 'absent', 'excused', 'unmarked', 'unpaid', 'dues'];
const isPaid = (m) => m.paid !== null && m.paid !== undefined;
const owesMonth = (m) => !!m.dues && !m.dues.month?.full && m.dues.owes;
const matchStatus = (m, f) =>
  !f ||
  (f === 'unmarked'
    ? !m.status
    : f === 'unpaid'
      ? m.status === 'present' && !isPaid(m)
      : f === 'dues'
        ? owesMonth(m)
        : m.status === f);

// رفض السيرفر لفرقة ليست للمستخدم يُقرأ كرسالة، لا كرمز خام
// — a request that never reached the server says so, not the browser's raw text
const attendanceError = (t, err) =>
  err.network
    ? t('error.network', { defaultValue: displayError(err) })
    : err.message === 'forbidden_branch'
    ? t('session.forbiddenBranch')
    : err.message === 'forbidden_fees'
      ? t('session.forbiddenFees')
      : err.message === 'attendance_finalized'
        ? t('session.finalizedLocked')
        : displayError(err);

// «label : value» — French spaces its colon (kept on its word), Arabic writes it close,
// as the locale strings do («آخر تعديل:»)
const colon = (lng) => (lng === 'fr' ? '\u00a0: ' : ': ');

// In the wide header's lines: what is read first, and what opens something
const ink = (text) => <span className="font-medium whitespace-normal text-foreground">{text}</span>;
const IN_LINE =
  'focus-ring relative cursor-pointer rounded font-medium text-primary hover:underline pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-3';

// «Dupliquer» — two stacked sheets, drawn as the shared icons are (24 grid)
const IconCopy = ({ className }) => (
  <svg
    className={cn('h-4 w-4 shrink-0', className)}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <rect x="8" y="8" width="14" height="14" rx="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </svg>
);

// A whole sentence on a button: on two lines where the card is narrow
const BULK = 'h-auto min-h-11 w-full py-2 whitespace-normal sm:h-auto sm:min-h-10';

/** One line of the phone's details sheet: what it is, its value at the other end. */
function Fact({ label, children }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-end font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** And one that opens something — a tab (`onClick`), a fiche (`to`): an arrow at its end. */
function Door({ to, onClick, label, sub, children }) {
  const Tag = to ? Link : 'button';
  return (
    <Tag
      {...(to ? { to } : { type: 'button', onClick })}
      className="focus-ring flex min-h-13 w-full cursor-pointer items-center justify-between gap-4 px-3.5 py-2.5 text-start text-sm transition-colors hover:bg-secondary focus-visible:[outline-offset:-2px]!"
    >
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        {sub && <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{sub}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2.5">
        {children}
        <IconArrow className="text-muted-foreground rtl:-scale-x-100" />
      </span>
    </Tag>
  );
}

/** Read-only rendering of a présence status for view-only accounts. */
function StatusBadge({ status, t }) {
  const s = MEMBER_STATUSES.find((x) => x.value === status);
  if (!s) return <Badge variant="outline">{t('session.unmarked')}</Badge>;
  return <Badge variant={s.badge}>{t(s.key)}</Badge>;
}

/**
 * نشاط عام للفوج: الحضور مسجّل بالأعداد — عدد لكل فرقة بالتفصيل + عدد القادة.
 * Editable by the same permission that marks présence on the other kinds of نشاط.
 */
function GroupCountsCard({ session, editable, onSaved }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const branches = useFetch('/branches');
  const [counts, setCounts] = useState(() =>
    Object.fromEntries((session.branch_counts || []).map((c) => [c.branch_id, String(c.count)]))
  );
  const [leadersCount, setLeadersCount] = useState(session.leaders_count ?? '');
  const [saving, setSaving] = useState(false);

  // The نشاط's own قسم: its counts are for its فرق only
  const list = (branches.data || []).filter((b) => b.section === session.section);
  const membersTotal = Object.values(counts).reduce((n, v) => n + (Number(v) || 0), 0);

  async function save() {
    setSaving(true);
    try {
      await api.post(`/sessions/${session.id}/counts`, {
        branch_counts: Object.entries(counts)
          .filter(([, v]) => v !== '' && v !== null)
          .map(([branchId, v]) => ({ branch_id: Number(branchId), count: Number(v) })),
        leaders_count: leadersCount === '' ? null : Number(leadersCount),
      });
      toast.success(t('session.countsSaved'));
      onSaved();
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  const chiefs = Number(leadersCount) || 0;
  // One line a فرقة, the قادة last: a number to type, or only to read
  const line = (key, label, value, onChange) => (
    <li key={key} className={cn(ITEM_LINE, 'flex min-h-14 items-center justify-between gap-3 px-4 py-1.5 text-[0.9375rem] sm:px-5')}>
      {editable ? (
        <>
          <Label htmlFor={`c_${key}`} className="flex-1 py-2 text-[0.9375rem]">
            <bdi>{label}</bdi>
          </Label>
          <Input
            id={`c_${key}`}
            type="number"
            inputMode="numeric"
            min="0"
            placeholder="0"
            className="w-24 text-center font-medium tabular-nums"
            value={value ?? ''}
            onChange={(e) => onChange(e.target.value)}
          />
        </>
      ) : (
        <>
          <bdi className="font-medium">{label}</bdi>
          <span className="font-semibold tabular-nums">{value ?? '—'}</span>
        </>
      )}
    </li>
  );

  return (
    <>
      {/* It follows the numbers as they are typed: what one checks before saving */}
      <Figures>
        <Figure
          wide
          label={t('session.totalAttendance')}
          value={membersTotal + chiefs}
          context={
            <MetaParts parts={[t('member.rosterCount', { count: membersTotal }), t('member.rosterLeaders', { count: chiefs })]} />
          }
        />
      </Figures>
      <Card className="pb-2">
        <CardHeader className="pb-1.5 sm:pb-1.5">
          <CardTitle>{t('session.branchCounts')}</CardTitle>
          <CardDescription>{t('session.groupHint')}</CardDescription>
        </CardHeader>
        {/* The فرق to count come from /branches: failed, the card would offer nothing to fill */}
        {editable && branches.error && (
          <div className="px-4 pb-2 sm:px-5">
            <ErrorState message={t('error.loadFailed')} onRetry={branches.reload} retryLabel={t('error.retry')} />
          </div>
        )}
        {editable && branches.loading && (
          <div className="space-y-2 px-4 pb-2 sm:px-5" aria-busy="true">
            <div className="skeleton h-11 rounded-md" />
            <div className="skeleton h-11 rounded-md" />
          </div>
        )}
        <ul className="[--line-start:1rem] sm:[--line-start:1.25rem]">
          {(editable ? list : session.branch_counts || []).map((b) => {
            const id = editable ? b.id : b.branch_id;
            return line(id, branchName(b, i18n.language), editable ? counts[id] : b.count, (v) =>
              setCounts((c) => ({ ...c, [id]: v }))
            );
          })}
          {line('leaders', t('session.leadersCount'), editable ? leadersCount : session.leaders_count, setLeadersCount)}
        </ul>
        {editable && (
          <div className="px-4 py-2.5 sm:flex sm:justify-end sm:px-5">
            <Button loading={saving} onClick={save} className="max-sm:w-full">
              {t('common.save')}
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}

/**
 * Who ran the séance — or, in a نشاط قادة, who is called: a line each, their presence at its
 * end, as on the children's call. `onMarkRest` and `state` («saving…») serve that call only.
 */
function LeadersCard({ session, editable, helpers, onMark, onAdd, onRemove, onMarkRest, busy, state, className }) {
  const { t } = useTranslation();
  const isCall = session.kind === 'leaders';
  const list = session.animators || [];
  const left = list.filter((a) => !a.status).length;
  const hasHelper = !isCall && list.some((a) => a.role === 'helper');
  const tally = (status, key) => {
    const count = list.filter((a) => a.status === status).length;
    return count > 0 && t(isFeminine(session.section) ? [`${key}F`, key] : key, { count });
  };
  return (
    <Card className={cn('@container pb-2', className)}>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-3 pb-1.5 sm:pb-1.5">
        <div className="min-w-0">
          <CardTitle>{t(isCall ? 'session.leadersAttendance' : 'session.animators')}</CardTitle>
          {isCall && list.length > 0 && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[0.8125rem] text-muted-foreground tabular-nums">
              <p>
                <MetaParts
                  parts={[
                    t('session.marked', { marked: list.length - left, total: list.length }),
                    tally('present', 'meeting.presentCount'),
                    tally('absent', 'meeting.absentCount'),
                  ]}
                />
              </p>
              {state}
            </div>
          )}
        </div>
        {isCall && editable && left > 0 && (
          <Button variant="outline" size="sm" loading={busy} onClick={onMarkRest} className="max-sm:w-full">
            <IconCheckAll />
            {t('session.markRestPresent', { count: left })}
          </Button>
        )}
      </CardHeader>
      {list.length === 0 ? (
        <p className="px-4 pb-2 text-sm text-muted-foreground sm:px-5">{t('session.noAnimators')}</p>
      ) : (
        <ul className="[--line-start:4.25rem] sm:[--line-start:4.5rem]">
          {list.map((a) => {
            const here = a.status === 'present';
            return (
              // In the narrow column of a small laptop the marks go under the name, not over it
              <li
                key={a.leader_id}
                className={cn(ITEM_LINE, 'flex min-h-15 items-center gap-2 px-4 py-2 sm:px-5', editable && '@max-xs:flex-wrap')}
              >
                <div className={cn('min-w-0 flex-1', editable && '@max-xs:basis-full')}>
                  <Link
                    to={`/leaders/${a.leader_id}`}
                    className="focus-ring flex min-h-11 w-fit max-w-full items-center gap-3 rounded-lg transition-colors hover:text-primary"
                  >
                    {/* The face lights up when its قائد is here, as a child's does */}
                    <Avatar
                      photo={a.photo}
                      name={avatarName(a)}
                      className={cn(
                        'transition-[background-color,color,filter] duration-200',
                        !here && (a.photo ? 'opacity-70 grayscale' : 'bg-field text-muted-foreground')
                      )}
                    />
                    <span className="min-w-0">
                      <span className="block text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                        <bdi>{memberName(a)}</bdi>
                      </span>
                      {/* في نشاط القادة الكل حاضرون بصفتهم قادة: لا معنى لكلمة «مساعد» */}
                      {(!isCall || a.role === 'main') && (
                        <span className="block text-[0.8125rem] text-muted-foreground">
                          {t(a.role === 'main' ? 'session.mainAnimator' : 'session.helper')}
                        </span>
                      )}
                    </span>
                  </Link>
                </div>
                {editable ? (
                  <>
                    <SegmentedControl
                      className="shrink-0 @max-xs:ms-13 @max-xs:me-auto [&>button]:min-w-11"
                      label={memberName(a)}
                      value={a.status}
                      onChange={(v) => onMark(a.leader_id, v)}
                      options={ANIMATOR_STATUSES.map((s) => ({
                        ...s,
                        // Two signs where the name needs the room, the words where there is some
                        label: (
                          <>
                            {s.value === 'present' ? (
                              <IconCheck strokeWidth={2.25} className="size-5 @md:hidden" />
                            ) : (
                              <IconX strokeWidth={2.25} className="size-5 @md:hidden" />
                            )}
                            <span className="@max-md:sr-only">{t(s.key)}</span>
                          </>
                        ),
                      }))}
                    />
                    {hasHelper &&
                      (a.role === 'helper' ? (
                        <Button
                          variant="destructive-ghost"
                          size="icon"
                          onClick={() => onRemove(a)}
                          aria-label={`${t('common.delete')} — ${memberName(a)}`}
                          className="-me-2 shrink-0"
                        >
                          <IconTrash />
                        </Button>
                      ) : (
                        // The main leader can't be removed: an empty slot of the
                        // same width keeps every row's control in one column
                        <span aria-hidden="true" className="-me-2 w-11 shrink-0 sm:w-9" />
                      ))}
                  </>
                ) : here ? (
                  <>
                    <PresenceTick on />
                    <span className="sr-only">{t('session.present')}</span>
                  </>
                ) : (
                  <span className="shrink-0 text-[0.8125rem] text-muted-foreground">
                    {t(a.status ? 'session.absent' : 'session.unmarked')}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {helpers.length > 0 && (
        <div className="px-4 py-2.5 sm:px-5">
          <Select
            className="border-transparent bg-field font-medium text-primary hover:border-transparent hover:bg-secondary @md:w-auto"
            value=""
            onChange={(e) => onAdd(e.target.value)}
            aria-label={t('session.addHelper')}
          >
            <option value="">{t('session.addHelper')}</option>
            {helpers.map((l) => (
              <option key={l.id} value={l.id}>
                {memberName(l)}
              </option>
            ))}
          </Select>
        </div>
      )}
    </Card>
  );
}

/**
 * ضيوف النشاط: أسماء حرّة لمن حضر بلا ملفّ — من خارج البرنامج في نشاط القادة، أو
 * طفل لم يُسجَّل بعد في نشاط الفرقة. لا حالة حضور لهم — وجود الاسم هو الحضور — و لا
 * يدخلون أي معدّل.
 *
 * `linkable` (نشاط فرقة): once the child is registered, «Rattacher» moves the presence
 * onto his fiche. `locked`: the présence is validated, so that waits for «Rouvrir».
 */
function GuestsCard({ session, editable, hint, linkable, locked, branchList, onChange, onLinked, className }) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [linking, setLinking] = useState(null);
  const guests = session.guests || [];
  const canLink = linkable && !locked;
  // Présence validée : la liste des invités se fige comme le reste
  const canEdit = editable && !locked;

  async function add(e) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    setSaving(true);
    try {
      const r = await api.post(`/sessions/${session.id}/guests`, { name: clean });
      onChange(r.guests);
      setName('');
    } catch (err) {
      toast.error(attendanceError(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(g) {
    if (!(await confirm({ title: t('event.remove'), message: t('session.confirmRemoveGuest', { name: g.name }), confirmLabel: t('event.remove') }))) return;
    try {
      const r = await api.del(`/sessions/${session.id}/guests/${g.id}`);
      onChange(r.guests);
    } catch (err) {
      toast.error(attendanceError(t, err));
    }
  }

  return (
    <Card className={className}>
      <CardHeader className="gap-1">
        <CardTitle>
          {t('session.guests')}
          <span className="ms-2 font-normal tabular-nums text-muted-foreground">{guests.length}</span>
        </CardTitle>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {canEdit && (
          <form onSubmit={add} className="flex gap-2">
            <Input
              autoComplete="off"
              maxLength={120}
              aria-label={t('session.guestPlaceholder')}
              placeholder={t('session.guestPlaceholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button type="submit" variant="outline" loading={saving} disabled={!name.trim()}>
              <IconPlus />
              {t('session.addGuest')}
            </Button>
          </form>
        )}
        {guests.length === 0 ? (
          !canEdit && <p className="text-sm text-muted-foreground">{t('session.noGuests')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {guests.map((g) => (
              <li key={g.id} className="flex min-h-13 items-center gap-2 py-1">
                <span className="min-w-0 flex-1 text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                  <bdi>{g.name}</bdi>
                </span>
                {canLink && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => setLinking(g)}
                    aria-label={`${t('session.linkGuest')} — ${g.name}`}
                  >
                    <IconUserCheck />
                    {t('session.linkGuest')}
                  </Button>
                )}
                {canEdit && (
                  <Button
                    variant="destructive-ghost"
                    size="icon"
                    className="-me-2 shrink-0"
                    onClick={() => remove(g)}
                    aria-label={`${t('common.delete')} — ${g.name}`}
                  >
                    <IconTrash />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {linkable && locked && guests.length > 0 && (
          <p className="text-xs text-muted-foreground">{t('session.linkGuestLocked')}</p>
        )}
      </CardContent>
      <LinkGuestDialog
        session={session}
        guest={linking}
        branchList={branchList}
        onClose={() => setLinking(null)}
        onLinked={() => {
          setLinking(null);
          onLinked();
        }}
      />
    </Card>
  );
}

/**
 * «Rattacher» : choisir la fiche du طفل inscrit depuis. Le serveur propose les عناصر
 * actifs des فرق que l'utilisateur pointe ici, pas encore présents, le nom le plus proche
 * de celui de l'invité d'abord — jamais présélectionné : c'est un choix, pas une devinette.
 */
function LinkGuestDialog({ session, guest, branchList, onClose, onLinked }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const open = !!guest;
  const candidates = useFetch(guest ? `/sessions/${session.id}/guests/${guest.id}/candidates` : null, {
    skip: !guest,
  });
  // A fresh dialog per guest: what was typed or picked for the last one does not carry over
  const [forGuest, setForGuest] = useState(null);
  if (guest && guest.id !== forGuest) {
    setForGuest(guest.id);
    setQuery('');
    setPicked(null);
    setError('');
  }
  // The answer for this guest, not one left from the last dialog
  const ready = !!guest && candidates.data?.guest?.id === guest.id;
  const members = (ready && candidates.data.members) || [];
  const shown = query.trim()
    ? members.filter((m) => nameMatches(query, [m.first_name, m.father_name, m.last_name]))
    : members;
  const multiBranch = new Set(members.map((m) => m.branch_id)).size > 1;
  const line = (m) =>
    [multiBranch && branchName(branchList.find((b) => b.id === m.branch_id), i18n.language), m.group_name]
      .filter(Boolean)
      .join(' · ');
  const chosen = members.find((m) => m.id === picked);

  async function save() {
    if (!chosen) return;
    setSaving(true);
    setError('');
    try {
      await api.post(`/sessions/${session.id}/guests/${guest.id}/link`, { member_id: chosen.id });
      toast.success(t('session.guestLinked', { guest: guest.name, member: memberName(chosen) }));
      onLinked();
    } catch (err) {
      setError(
        err.code === 'attendance_finalized'
          ? t('session.linkGuestLocked')
          : err.code === 'already_present'
            ? t('session.linkGuestAlreadyPresent')
            : displayError(err)
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('session.linkGuestTitle', { name: guest?.name || '' })}
      description={t('session.linkGuestIntro')}
      footer={
        <div className="space-y-2">
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={saving} disabled={!chosen}>
              <IconUserCheck />
              {t('session.linkGuest')}
            </Button>
          </div>
        </div>
      }
    >
      {candidates.error ? (
        <ErrorState message={t('error.loadFailed')} onRetry={candidates.reload} retryLabel={t('error.retry')} />
      ) : candidates.loading || !ready ? (
        <div className="space-y-2" aria-busy="true">
          <div className="skeleton h-9 rounded-md" />
          <div className="skeleton h-9 rounded-md" />
          <div className="skeleton h-9 rounded-md" />
        </div>
      ) : members.length === 0 ? (
        <p className="rounded-xl bg-field px-4 py-3 text-sm text-muted-foreground">
          {/* Limited to some مجموعات: a child registered in another one is not offered */}
          {t(session.groups?.length ? 'session.linkGuestEmptyGroups' : 'session.linkGuestEmpty')}
        </p>
      ) : (
        <div className="space-y-3">
          <SearchInput
            value={query}
            onChange={setQuery}
            autoFocusHotkey={false}
            placeholder={t('session.searchMember')}
          />
          {shown.length === 0 ? (
            <p className="rounded-xl bg-field px-4 py-3 text-sm text-muted-foreground">
              {t('common.noResults')}
            </p>
          ) : (
            <div
              role="radiogroup"
              aria-label={t('session.linkGuestTitle', { name: guest?.name || '' })}
              className="max-h-[45dvh] overflow-y-auto rounded-xl bg-field p-1.5"
            >
              {shown.map((m) => (
                <label
                  key={m.id}
                  className={cn(
                    'flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-card',
                    picked === m.id && 'bg-card'
                  )}
                >
                  <input
                    type="radio"
                    name="link-guest-member"
                    checked={picked === m.id}
                    onChange={() => setPicked(m.id)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] leading-snug font-medium [overflow-wrap:anywhere]">
                      <bdi>{memberName(m)}</bdi>
                    </span>
                    {(m.score > 0 || line(m)) && (
                      <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
                        <MetaParts
                          parts={[
                            m.score > 0 && <span className="font-semibold text-success">{t('session.linkGuestClose')}</span>,
                            line(m),
                          ]}
                        />
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

/**
 * Validation de la présence (A1): «تثبيت الحضور» freezes the pointage and makes the séance
 * count in every rate; «Rouvrir» (sessions.edit) unfreezes it. Both land in the history.
 * «Mettre à jour la liste» adds the عناصر who joined the فرقة since the séance was created
 * and names those of the list who were archived or moved since.
 */
function AttendanceLock({ session, editable, counts, onFinalized, onSynced, place = 'card' }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(null);
  const [flagged, setFlagged] = useState(null);
  const finalized = !!session.attendance_finalized_at;
  const past = session.date <= todayISO();
  const hasRoster = session.kind === 'activity' || session.roster.length > 0;

  async function finalize() {
    if (
      !(await confirm({
        title: t('session.finalize'),
        message: t('session.finalizeConfirm', counts),
        destructive: false,
        confirmLabel: t('session.finalize'),
      }))
    )
      return;
    setBusy('finalize');
    try {
      onFinalized(await api.post(`/sessions/${session.id}/finalize`));
      toast.success(t('session.finalizedToast'));
    } catch (err) {
      toast.error(attendanceError(t, err));
    } finally {
      setBusy(null);
    }
  }

  async function reopen() {
    if (
      !(await confirm({
        title: t('session.reopen'),
        message: t('session.reopenConfirm'),
        destructive: false,
        confirmLabel: t('session.reopen'),
      }))
    )
      return;
    setBusy('reopen');
    try {
      onFinalized(await api.post(`/sessions/${session.id}/reopen`));
      toast.success(t('session.reopenedToast'));
    } catch (err) {
      toast.error(attendanceError(t, err));
    } finally {
      setBusy(null);
    }
  }

  async function sync() {
    setBusy('sync');
    try {
      const r = await api.post(`/sessions/${session.id}/roster/sync`);
      setFlagged(r.flagged);
      if (r.added.length) {
        toast.success(t('session.rosterAdded', { count: r.added.length }));
        onSynced();
      } else if (!r.flagged.length) toast.success(t('session.rosterUpToDate'));
    } catch (err) {
      toast.error(attendanceError(t, err));
    } finally {
      setBusy(null);
    }
  }

  const canValidate = !finalized && past && session.can_finalize && editable;
  const canReopen = finalized && session.can_reopen;
  const canSync = !finalized && editable && hasRoster;

  // On a phone the card comes after the whole list: one line above it says where the call stands
  if (place === 'strip')
    return finalized || session.unconfirmed ? (
      <div className="flex items-center gap-3 px-4 pt-3.5 pb-0.5 text-[0.8125rem] leading-snug sm:px-5 lg:hidden">
        {finalized ? (
          <>
            <IconLock aria-hidden="true" className="size-4.5 shrink-0 text-success" />
            <p className="min-w-0 flex-1">
              <Trans
                i18nKey="session.finalizedBy"
                values={{
                  name: session.attendance_finalized_by || t('history.unknown'),
                  date: fmtAtDate(session.attendance_finalized_at),
                }}
                components={{ b: <bdi className="font-medium" /> }}
              />
            </p>
            {canReopen && (
              <Button variant="secondary" size="sm" loading={busy === 'reopen'} onClick={reopen} aria-label={t('session.reopen')} className="shrink-0">
                {t('session.reopenShort')}
              </Button>
            )}
          </>
        ) : (
          <>
            <IconAlert aria-hidden="true" className="size-4.5 shrink-0 text-warning" />
            <p className="min-w-0 flex-1 font-medium text-warning">{t('session.unconfirmed')}</p>
          </>
        )}
      </div>
    ) : null;

  // On a wide screen, under a list long enough to push the card beside it out of sight
  if (place === 'foot')
    return canValidate ? (
      <div className="hidden items-center gap-5 border-t border-border px-5 py-4 lg:flex">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">{t('session.finalizeHint')}</p>
        <Button variant="brand" loading={busy === 'finalize'} onClick={finalize} className="shrink-0">
          <IconCheck />
          {t('session.finalize')}
        </Button>
      </div>
    ) : null;

  // In the phone's bar, beside the search: the way to close the call, and nothing else
  if (place === 'dock')
    return canValidate ? (
      <Button onClick={finalize} loading={busy === 'finalize'} className="h-12 shrink-0 rounded-2xl px-4 sm:h-12">
        {t('session.finalizeShort')}
      </Button>
    ) : null;

  if (!finalized && !session.unconfirmed && !canValidate && !canSync) return null;

  return (
    <div className="space-y-3">
        {finalized ? (
          <p className="flex items-start gap-2 text-sm">
            <IconLock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <span>
              <Trans
                i18nKey="session.finalizedBy"
                values={{
                  name: session.attendance_finalized_by || t('history.unknown'),
                  date: fmtAtDate(session.attendance_finalized_at),
                }}
                components={{ b: <bdi className="font-medium" /> }}
              />
              <span className="block text-xs text-muted-foreground">{t('session.finalizedHint')}</span>
            </span>
          </p>
        ) : session.unconfirmed ? (
          <p className="flex items-start gap-2 text-sm">
            <IconAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>
              <span className="font-medium text-warning">{t('session.unconfirmed')}</span>
              <span className="block text-xs text-muted-foreground">{t('session.unconfirmedHint')}</span>
            </span>
          </p>
        ) : (
          past && <p className="text-xs text-muted-foreground">{t('session.finalizeHint')}</p>
        )}
        {(canValidate || canReopen || canSync) && (
          <div className="flex flex-wrap gap-2">
            {canValidate && (
              <Button variant="brand" loading={busy === 'finalize'} onClick={finalize} className="w-full">
                <IconCheck />
                {t('session.finalize')}
              </Button>
            )}
            {canReopen && (
              <Button variant="outline" size="sm" loading={busy === 'reopen'} onClick={reopen} className="flex-1">
                {t('session.reopen')}
              </Button>
            )}
            {canSync && (
              <Button variant="outline" size="sm" loading={busy === 'sync'} onClick={sync} className="flex-1">
                <IconRefresh />
                {t('session.rosterSync')}
              </Button>
            )}
          </div>
        )}
        {flagged?.length > 0 && (
          <div className="space-y-1 border-t border-border pt-3">
            <p className="text-xs font-medium">{t('session.rosterFlagged', { count: flagged.length })}</p>
            <ul className="space-y-0.5 text-xs text-muted-foreground">
              {flagged.map((m) => (
                <li key={m.id}>
                  <bdi>{memberName(m)}</bdi>
                  {colon(i18n.language)}
                  {t(m.reason === 'archived' ? 'session.rosterArchived' : 'session.rosterTransferred')}
                </li>
              ))}
            </ul>
          </div>
        )}
    </div>
  );
}

export default function SessionDetail() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const back = useBack('/sessions');
  const toast = useToast();
  const confirm = useConfirm();

  // View-only: présence is displayed as badges, never as tappable controls
  const { has } = usePerms();
  const { user } = useAuth();
  const editable = has('sessions.attendance');
  const threshold = useAbsenceThreshold();
  // الاشتراك المالي صلاحية قائمة بذاتها: من لا يرى المبالغ لا تظهر له الخانة أصلًا،
  // و تسجيل الدفع يحتاج الصلاحيتين معًا (وضع الحضور + رؤية المبالغ)
  const canSeeFees = has('sessions.read.fees');
  const payEditable = editable && canSeeFees;
  // Photos and files, and deleting the نشاط: rights of their own
  const canFiles = has('sessions.files');
  const canDelete = has('sessions.delete');
  const { data: session, setData: setSession, loading, error, errorStatus, reload } = useFetch(`/sessions/${id}`);
  // This account just changed the séance: the header's «last change» says so without
  // reading the whole page back (the tap paths patch it locally, the others reload)
  const touched = (patch = {}) =>
    setSession((s) =>
      s
        ? {
            ...s,
            ...patch,
            last_change: {
              actor: user?.display_name || user?.username,
              at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            },
          }
        : s
    );
  // Helper picker: names only — /leaders needs leaders.read, which a séance writer may lack
  const leaders = useFetch('/leader-options');
  // أسماء الفرق: النشاط المشترك يعرض فرقه في الترويسة و يقسّم لائحته عليها
  const branches = useFetch('/branches');
  const [bulkBusy, setBulkBusy] = useState(false);
  // تعديل تفاصيل النشاط بعد إنشائه — لمن مُنح تعديل الأنشطة
  const canEditSession = has('sessions.edit');
  const canCreate = has('sessions.create');
  const canPrep = has('prep.manage');
  const navigate = useNavigate();
  const [editingSession, setEditingSession] = useState(false);
  // فلترة عرض اللائحة (لا تمسّ الحضور المسجّل، عرضٌ فقط)
  const [filterBranch, setFilterBranch] = useState('');
  const [filterGroup, setFilterGroup] = useState('');
  // بحث بالاسم داخل اللائحة: اللوائح الطويلة تُطال بالكتابة لا بالتمرير
  const [rosterQuery, setRosterQuery] = useState('');
  // الاشتراك الشهري: العنصر الذي فُتحت نافذة اشتراكه
  const [duesFor, setDuesFor] = useState(null);
  // The child whose sheet is open (excused, reason, money), and the séance's own details on a phone
  const [sheetFor, setSheetFor] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // حالة الحضور: من غاب (للاتصال بأهله)، من لم يُؤشَّر بعد، من حضر و لم يدفع (للتحصيل).
  // في الرابط، فتفتح لوحة القيادة النشاطَ على ما يُطلب فيه مباشرة.
  const [sp, setSp] = useSearchParams();
  const statusFilter = ROSTER_FILTERS.includes(sp.get('status')) ? sp.get('status') : '';
  const setStatusFilter = (v) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        v ? n.set('status', v) : n.delete('status');
        return n;
      },
      { replace: true }
    );

  // Saves still on their way. The roster's header says «saving…» until the last one
  // lands, then «saved» — on a hall's weak 3G a tap is not a save until the server says so
  const [pending, setPending] = useState(0);
  const [savedOnce, setSavedOnce] = useState(false);
  // The last save failed: no «saved» tick until one succeeds again
  const [lastFailed, setLastFailed] = useState(false);
  // One queue per row: «present» then «excused» on the same child reach the server in
  // that order, so the last tap is the one that stays
  const chains = useRef(new Map());
  // Per row, what the server is known to hold: taken before the first tap of a run,
  // moved forward by each save that succeeds. A failure puts the row back to it — not
  // to what the screen showed before that tap, which may itself never have been saved
  const confirmed = useRef(new Map());
  function save(key, request, { base, sent } = {}) {
    if (base && !chains.current.has(key)) confirmed.current.set(key, base);
    const before = chains.current.get(key) || Promise.resolve();
    const p = before.catch(() => {}).then(request);
    chains.current.set(key, p);
    setPending((n) => n + 1);
    const done = () => {
      if (chains.current.get(key) === p) chains.current.delete(key);
      setPending((n) => n - 1);
    };
    p.then(
      () => {
        if (sent && confirmed.current.has(key)) confirmed.current.set(key, { ...confirmed.current.get(key), ...sent });
        setLastFailed(false);
        setSavedOnce(true);
        done();
      },
      () => {
        setLastFailed(true);
        done();
      }
    );
    return p;
  }
  // After a failed save: the row's server state to show again — or nothing while a
  // later tap on the same row is still queued, which decides the row itself
  const rollbackTo = (key) => (chains.current.has(key) ? null : confirmed.current.get(key));
  const rowBase = (m) => ({ status: m?.status ?? null, reason: m?.reason ?? null, paid: m?.paid ?? null });
  // Closing the tab or the installed app mid-save would drop those marks: the browser asks first
  useEffect(() => {
    if (!pending) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  // A failed save puts back this row only, and only if it still shows what that save
  // wrote — a snapshot of the whole page would also undo the taps made since, which
  // the server kept
  const patchRow = (memberId, fn) =>
    setSession((s) => (s ? { ...s, roster: s.roster.map((m) => (m.id === memberId ? fn(m) : m)) } : s));

  /**
   * Attendance is the hot path — a leader taps through 20+ children in a row.
   * Update the UI first and reconcile in the background so there is no
   * per-tap spinner or list re-render flash.
   */
  async function mark(memberId, status) {
    const key = `m${memberId}`;
    const base = rowBase(session.roster.find((m) => m.id === memberId));
    // Un présent n'a pas de motif d'absence : le serveur l'efface aussi
    patchRow(memberId, (m) => ({ ...m, status, reason: status === 'present' ? null : m.reason }));
    try {
      await save(key, () => api.post(`/sessions/${id}/attendance`, { member_id: memberId, status }), {
        base,
        sent: status === 'present' ? { status, reason: null } : { status },
      });
      touched();
    } catch (err) {
      const back = rollbackTo(key);
      if (back) patchRow(memberId, (m) => ({ ...m, ...back }));
      toast.error(attendanceError(t, err));
    }
  }

  /** Motif d'un absent ou d'un excusé (A2) — libre même après validation de la présence. */
  async function setReason(memberId, reason) {
    const key = `m${memberId}`;
    const base = rowBase(session.roster.find((m) => m.id === memberId));
    patchRow(memberId, (m) => ({ ...m, reason }));
    try {
      await save(key, () => api.post(`/sessions/${id}/attendance`, { member_id: memberId, reason }), {
        base,
        sent: { reason },
      });
      touched();
    } catch (err) {
      const back = rollbackTo(key);
      if (back) patchRow(memberId, (m) => ({ ...m, ...back }));
      toast.error(attendanceError(t, err));
    }
  }

  /**
   * تسجيل اشتراك عنصر في هذا النشاط. amount = null معناه «لم يدفع» (يمسح المبلغ).
   * كالحضور: الشاشة تسبق السيرفر و ترجع إن رُفض الحفظ.
   */
  async function setPaid(memberId, amount) {
    const key = `m${memberId}`;
    const base = rowBase(session.roster.find((m) => m.id === memberId));
    patchRow(memberId, (m) => ({ ...m, paid: amount }));
    try {
      await save(key, () => api.post(`/sessions/${id}/attendance`, { member_id: memberId, paid: amount }), {
        base,
        sent: { paid: amount },
      });
      touched();
    } catch (err) {
      const back = rollbackTo(key);
      if (back) patchRow(memberId, (m) => ({ ...m, ...back }));
      toast.error(attendanceError(t, err));
    }
  }

  /**
   * A month of an عنصر's dues saved from his dialog (`paid`: what was given for it, null
   * once nothing is): his line follows without reading the whole نشاط again — the
   * نشاط's month, what was paid here, the months late.
   */
  function patchDues(memberId, month, paid) {
    setSession((s) => {
      const sessionMonth = s.member_dues.month;
      return {
        ...s,
        roster: s.roster.map((m) => {
          if (m.id !== memberId) return m;
          const d = m.dues;
          const here = [
            ...d.here.filter((h) => h.month !== month),
            ...(paid?.payments || [])
              .filter((p) => p.session_id === s.id)
              .map((p) => ({ id: p.id, month, amount: p.amount })),
          ];
          const late = d.late.filter((x) => x !== month);
          if (!paid?.full && d.owes && month >= d.from && month < sessionMonth) late.push(month);
          return {
            ...m,
            dues: { ...d, month: month === sessionMonth ? paid : d.month, here, late: late.sort() },
          };
        }),
      };
    });
  }

  // inScope حين يُمرَّر: الزرّ لا يتجاوز ما يراه القائد — فرقته بعد الفلاتر و البحث.
  // الغياب هو الافتراضي منذ الإنشاء، فالزرّ يقلب غير الحاضرين — عدا المعذورين،
  // فعذرهم وُضع قصدًا و لا يُمسح جملةً.
  async function markAllPresent(inScope = null) {
    const unmarked = session.roster.filter(
      (m) => (!m.status || m.status === 'absent') && (!inScope || inScope(m))
    );
    if (unmarked.length === 0) return;
    if (
      !(await confirm({
        title: t('session.markAllPresent'),
        message: t('session.markAllConfirm', { count: unmarked.length }),
        destructive: false,
        confirmLabel: t('session.markAllPresent'),
      }))
    )
      return;

    setBulkBusy(true);
    const was = new Map(unmarked.map((m) => [m.id, m]));
    setSession((s) => ({
      ...s,
      roster: s.roster.map((m) => (was.has(m.id) ? { ...m, status: 'present', reason: null } : m)),
    }));
    try {
      // One request, one transaction on the server: all of them or none
      await save('bulk', () =>
        api.post(`/sessions/${id}/attendance`, {
          records: unmarked.map((m) => ({ member_id: m.id, status: 'present' })),
        })
      );
      toast.success(t('session.markedCount', { count: unmarked.length }));
      reload({ quiet: true });
    } catch (err) {
      // None of them was saved: those rows go back, a row tapped since keeps its tap
      setSession((s) => ({
        ...s,
        roster: s.roster.map((m) =>
          was.has(m.id) && m.status === 'present' ? { ...m, status: was.get(m.id).status, reason: was.get(m.id).reason } : m
        ),
      }));
      toast.error(attendanceError(t, err));
    } finally {
      setBulkBusy(false);
    }
  }

  // العناصر غير المعلَّمين (unmarked) لا يُحسبون في المعدّل. حين يُنهي القائد التنقيط
  // يعلّم الباقين غيابًا بضغطة: من لم يُلمس فقط يصير غائبًا — الحاضر و المعذور لا يُمسّان.
  async function markAllAbsent(inScope = null) {
    const untouched = session.roster.filter((m) => !m.status && (!inScope || inScope(m)));
    if (untouched.length === 0) return;
    if (
      !(await confirm({
        title: t('session.markRestAbsentTitle'),
        message: t('session.markAllAbsentConfirm', { count: untouched.length }),
        destructive: false,
        confirmLabel: t('session.markRestAbsentTitle'),
      }))
    )
      return;
    setBulkBusy(true);
    const ids = new Set(untouched.map((m) => m.id));
    setSession((s) => ({
      ...s,
      roster: s.roster.map((m) => (ids.has(m.id) ? { ...m, status: 'absent' } : m)),
    }));
    try {
      await save('bulk', () =>
        api.post(`/sessions/${id}/attendance`, {
          records: untouched.map((m) => ({ member_id: m.id, status: 'absent' })),
        })
      );
      toast.success(t('session.markedAbsentCount', { count: untouched.length }));
      reload({ quiet: true });
    } catch (err) {
      setSession((s) => ({
        ...s,
        roster: s.roster.map((m) => (ids.has(m.id) && m.status === 'absent' ? { ...m, status: null } : m)),
      }));
      toast.error(attendanceError(t, err));
    } finally {
      setBulkBusy(false);
    }
  }

  // نشاط قادة: زرّ يقلب غير المعلَّمين حاضرين — الغياب الموضوع قصدًا لا يُمسّ
  async function markAllLeadersPresent() {
    const unmarked = (session.animators || []).filter((a) => !a.status);
    if (unmarked.length === 0) return;
    if (
      !(await confirm({
        title: t('session.markAllPresent'),
        // قادة, not عناصر: the roster's own sentence named children here
        message: t('session.markLeadersConfirm', { count: unmarked.length }),
        destructive: false,
        confirmLabel: t('session.markAllPresent'),
      }))
    )
      return;
    setBulkBusy(true);
    const ids = new Set(unmarked.map((a) => a.leader_id));
    setSession((s) => ({
      ...s,
      animators: s.animators.map((a) => (ids.has(a.leader_id) ? { ...a, status: 'present' } : a)),
    }));
    // No bulk route for the قادة: one request each, side by side rather than one after
    // the other. Those that fail go back; those saved stay
    const results = await Promise.allSettled(
      unmarked.map((a) =>
        save(`a${a.leader_id}`, () => api.post(`/sessions/${id}/animators`, { leader_id: a.leader_id, status: 'present' }), {
          base: { status: a.status ?? null },
          sent: { status: 'present' },
        })
      )
    );
    const failed = new Set(unmarked.filter((a, i) => results[i].status === 'rejected').map((a) => a.leader_id));
    const saved = unmarked.length - failed.size;
    if (failed.size) {
      setSession((s) => ({
        ...s,
        animators: s.animators.map((a) => {
          const back = failed.has(a.leader_id) && rollbackTo(`a${a.leader_id}`);
          return back ? { ...a, ...back } : a;
        }),
      }));
      toast.error(attendanceError(t, results.find((r) => r.status === 'rejected').reason));
    } else toast.success(t('session.markedCount', { count: saved }));
    if (saved) reload({ quiet: true });
    setBulkBusy(false);
  }

  async function markAnimator(leaderId, status) {
    const key = `a${leaderId}`;
    const before = session.animators.find((a) => a.leader_id === leaderId);
    const patch = (fn) =>
      setSession((s) => (s ? { ...s, animators: s.animators.map((a) => (a.leader_id === leaderId ? fn(a) : a)) } : s));
    patch((a) => ({ ...a, status }));
    try {
      await save(key, () => api.post(`/sessions/${id}/animators`, { leader_id: leaderId, status }), {
        base: { status: before?.status ?? null },
        sent: { status },
      });
      touched();
    } catch (err) {
      const back = rollbackTo(key);
      if (back) patch((a) => ({ ...a, ...back }));
      toast.error(attendanceError(t, err));
    }
  }

  async function addHelper(leaderId) {
    if (!leaderId) return;
    try {
      await api.post(`/sessions/${id}/animators`, { leader_id: Number(leaderId), status: null });
      reload({ quiet: true });
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  async function removeSession() {
    if (
      !(await confirm({
        title: t('session.deleteTitle'),
        message: t('session.deleteConfirm', { title: session.title }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      await api.del(`/sessions/${id}`);
      toast.success(t('session.deleted'));
      back();
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  async function removeHelper(a) {
    if (!(await confirm({ title: t('event.remove'), message: t('session.confirmRemoveHelper', { name: memberName(a) }), confirmLabel: t('event.remove') })))
      return;
    try {
      await api.post(`/sessions/${id}/animators`, { leader_id: a.leader_id, remove: true });
      reload({ quiet: true });
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  if (loading) return <SkeletonPage detail rows={6} />;
  // The way back stays above the error: an installed app has no browser «back». A نشاط
  // that is gone says so — «check your connection» and a retry would lead nowhere.
  if (error)
    return (
      <div className="space-y-4">
        <div className="flex">
          <Button variant="ghost" size="sm" onClick={back} className="-ms-2">
            <IconBack className="rtl:rotate-180" />
            {t('common.back')}
          </Button>
        </div>
        {/* A نشاط deleted since the link was shared, or out of this account's reach: no retry
            brings it back (a 404 / 403 on /sessions/:id) */}
        {errorStatus === 404 || errorStatus === 403 ? (
          <Card>
            <EmptyState icon={<IconCalendar className="h-6 w-6" />} title={t('error.notFoundTitle')} headingAs="h1">
              {t('error.notFoundBody')}
            </EmptyState>
          </Card>
        ) : (
          <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
        )}
      </div>
    );

  // مالية النشاط، لمن يرى مبالغه أو الصندوق: اشتراكاته و تبرعاته و مصاريفه في تبويب
  // خاصّ بها. من لا يراها لا تبويب له أصلًا، فالصفحة هي الحضور وحده كما كانت.
  const money = sessionMoney(session);
  // صور النشاط و ملفاته: تبويب ثالث، لكل من يرى النشاط
  const tabParam = sp.get('tab');
  // التقييم: تبويب حين يكون لنوع النشاط استمارة (أو قُيِّم من قبل). «ينتظر تقييمك» لقائد
  // شارك فيه و لم يقيّمه بعد، و قد مضى — لا للمسؤول: تقييمه اختيار لا ينتظره أحد
  const evaluation = session.evaluation;
  const evalPending = !!evaluation?.can_evaluate && !!evaluation.expected && !evaluation.done;
  // Historique: qui a créé la séance et qui y a changé quoi — pour tout lecteur, filtré
  // par le serveur comme le reste de la page
  const tab =
    tabParam === 'files' ||
    tabParam === 'history' ||
    (money && tabParam === 'money') ||
    (evaluation && tabParam === 'eval')
      ? tabParam
      : 'attendance';
  const fileCount = session.files?.length || 0;
  const setTab = (v) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        v === 'attendance' ? n.delete('tab') : n.set('tab', v);
        return n;
      },
      { replace: true }
    );
  const moneyTone = money && resultTone(money.result);
  // Présence validée: lue seule jusqu'à «Rouvrir» — les paiements restent saisissables
  const finalized = !!session.attendance_finalized_at;
  const statusEditable = editable && !finalized;

  // الغياب هو الافتراضي: «المُنجَز» هو من قُلب حاضرًا أو عُذر، و الباقي بانتظار القائد
  const marked = session.roster.filter((m) => m.status === 'present' || m.status === 'excused').length;
  const totalRoster = session.roster.length;
  const pct = totalRoster ? Math.round((marked / totalRoster) * 100) : 0;
  const counts = {
    present: session.roster.filter((m) => m.status === 'present').length,
    absent: session.roster.filter((m) => m.status === 'absent').length,
    excused: session.roster.filter((m) => m.status === 'excused').length,
  };
  // حصيلة الاشتراكات: يجمعها البرنامج من خانات اللائحة المعروضة — فالقائد لا يجمع
  // بيده، و النشاط المشترك يُظهر لكل قائد حصيلة فرقه التي يراها.
  const payers = session.roster.filter((m) => m.paid !== null && m.paid !== undefined);
  const collected = payers.reduce((n, m) => n + m.paid, 0);
  // الاشتراك الشهري (لمن يراه): كم سدّد شهر النشاط من اللائحة، و ما حُصّل في النشاط نفسه
  const duesMeta = session.member_dues;
  const duesMonthLabel = duesMeta
    ? `${fmtDueMonth(duesMeta.month, i18n.language, 'long')} ${duesMeta.month.slice(0, 4)}`
    : '';
  const duesPaid = session.roster.filter((m) => m.dues?.month?.full).length;
  // Begun but not paid in full: 500 given of the month, the rest to come
  const duesPart = session.roster.filter((m) => m.dues?.month && !m.dues.month.full).length;
  const duesHere = session.roster.reduce((n, m) => n + (m.dues?.here || []).reduce((a, h) => a + h.amount, 0), 0);
  // نشاط قادة: لائحته هي القادة أنفسهم — تقدّمه و أزراره تُبنى من animators
  const isLeadersSession = session.kind === 'leaders';
  const isVisit = session.kind === 'visit';
  const leaderRoster = session.animators || [];
  const leaderCounts = {
    present: leaderRoster.filter((a) => a.status === 'present').length,
    absent: leaderRoster.filter((a) => a.status === 'absent').length,
  };
  // قادة قسم النشاط وحدهم: قائدة لا تُضاف إلى نشاط الفتيان، و العكس
  const availableHelpers = (leaders.data || []).filter(
    (l) =>
      l.status === 'active' &&
      leaderFits(l, session.section) &&
      !session.animators?.some((a) => a.leader_id === l.id)
  );
  // فرق النشاط بأسمائها، و الفرق التي تظهر فعلًا في اللائحة (فرق المستخدم منها)
  const branchList = branches.data || [];
  const sessionBranches = (session.branch_ids?.length ? session.branch_ids : [session.branch_id])
    .map((bid) => branchList.find((b) => b.id === bid))
    .filter(Boolean);
  // اللائحة مقسّمة على الفرق حين يشمل النشاط أكثر من واحدة: كل قائد يملأ قسم فرقته
  const rosterBranchIds = [...new Set(session.roster.map((m) => m.branch_id))];
  const splitRoster = rosterBranchIds.length > 1;
  // فلاتر اللائحة: بالفرقة (إن تعدّدت) و بالمجموعة الفرعية. تُبنى المجموعات من اللائحة
  // نفسها، و تُقصر على الفرقة المختارة إن وُجدت، فلا تظهر مجموعة لا عنصر منها معروض.
  const rosterGroups = [
    ...new Map(
      session.roster
        .filter((m) => m.group_id && (!filterBranch || m.branch_id === Number(filterBranch)))
        .map((m) => [m.group_id, { id: m.group_id, name: m.group_name }])
    ).values(),
  ];
  // البحث يقبل أجزاء الاسم بأيّ ترتيب، فـ«سالم محمد» تجد «محمد سالم» — و بالحرف
  // اللاتيني أيضًا («mohamed» تجد محمد)، كما في لائحة العناصر و الأنشطة
  const rosterNeedle = rosterQuery.trim();
  const matchQuery = (m) => !rosterNeedle || personMatches(rosterNeedle, m);
  // Each status says how many it holds. An empty one is left out — unless it is the
  // one asked for (a dashboard link to a نشاط everyone has since paid for), so the
  // empty list still shows which filter emptied it.
  const statusOptions = [
    { value: 'present', label: t('session.tallyPresent') },
    { value: 'absent', label: t('session.tallyAbsent') },
    { value: 'excused', label: t('session.tallyExcused') },
    { value: 'unmarked', label: t('session.tallyUnmarked') },
    // Only where an amount is asked, and for who may see amounts
    ...(canSeeFees && session.fee > 0 ? [{ value: 'unpaid', label: t('session.tallyUnpaid') }] : []),
    ...(duesMeta ? [{ value: 'dues', label: t('session.tallyDuesUnpaid') }] : []),
  ]
    .map((o) => ({ ...o, count: session.roster.filter((m) => matchStatus(m, o.value)).length }))
    .filter((o) => o.count > 0 || o.value === statusFilter);
  // A زيارة has no status control, so a status carried in its address is ignored
  const rosterStatus =
    session.kind !== 'visit' && statusOptions.some((o) => o.value === statusFilter) ? statusFilter : '';
  const matchFilters = (m) =>
    (!filterBranch || m.branch_id === Number(filterBranch)) &&
    (!filterGroup || m.group_id === Number(filterGroup)) &&
    matchStatus(m, rosterStatus) &&
    matchQuery(m);
  const branchIdsToShow = filterBranch ? [Number(filterBranch)] : rosterBranchIds;
  // ما تُظهره اللائحة بعد الفلاتر و البحث — يميّز «لا نتائج» من لائحة فارغة،
  // و يضبط أزرار الجملة: عددها و أثرها على ما يراه القائد وحده، لا على مخفيّ اللائحة
  const visible = session.roster.filter(matchFilters);
  const visibleRoster = visible.length;
  const visibleLeft = visible.filter((m) => !m.status || m.status === 'absent').length;
  const visibleUntouched = visible.filter((m) => !m.status).length;

  // What «validate» confirms, and what follows it — for the card above the list and the
  // one under it
  const lockCounts = isLeadersSession
    ? { present: counts.present + leaderCounts.present, absent: counts.absent + leaderCounts.absent, excused: counts.excused }
    : counts;
  const onFinalized = (state) => {
    touched({ ...state, unconfirmed: false });
    reload({ quiet: true });
  };

  // «Saving…» while a tap is on its way, «Saved» once every one has landed. Said
  // politely to a screen reader; nothing before the first tap
  const saveState = (
    <span aria-live="polite" className="inline-flex min-h-5 items-center gap-1.5 text-xs text-muted-foreground">
      {pending > 0 ? (
        <>
          <Spinner className="h-3.5 w-3.5" />
          {t('session.saving')}
        </>
      ) : (
        savedOnce &&
        !lastFailed && (
          <>
            <IconCheck aria-hidden="true" className="h-3.5 w-3.5 text-success" />
            {t('common.saved')}
          </>
        )
      )}
    </span>
  );

  // What the account may do on a child's line
  const rowCan = { mark: statusEditable, pay: payEditable, money: canSeeFees, dues: !!duesMeta?.can_edit };
  const rowProps = { can: rowCan, mark, setPaid, fee: session.fee, duesMonth: duesMeta?.month, threshold, onDues: setDuesFor, onMore: setSheetFor };
  const showDues = rosterStatus === 'dues';
  // A name found and ticked: the field empties for the next one
  const onTapped = () => rosterNeedle && setRosterQuery('');
  const rollRow = (m) => <RollRow key={m.id} m={m} {...rowProps} showDues={showDues} onTapped={onTapped} />;
  const canCall = session.kind !== 'group' && !isVisit && (!isLeadersSession || totalRoster > 0);
  const tally = isLeadersSession && totalRoster === 0 ? leaderCounts.present : counts.present + (isLeadersSession ? leaderCounts.present : 0);
  const tallyOf = totalRoster + (isLeadersSession ? leaderRoster.length : 0);
  const showTally = session.kind !== 'group' && !isVisit && tallyOf > 0;
  const dayPct = tallyOf ? (tally / tallyOf) * 100 : 0;

  // What the call adds up to: beside the list on a wide screen, under it on a phone
  const summary = (
    <Card className="max-lg:rounded-none max-lg:border-t max-lg:border-border max-lg:shadow-none">
      <CardContent className="space-y-4 p-4 sm:p-5">
        {showTally && (
          <div className="hidden lg:block">
            <p className="flex items-baseline gap-2">
              <span className="text-[2.5rem] font-semibold leading-none tracking-[-0.03em]">{tally}</span>
              <span className="text-[0.9375rem] text-muted-foreground">
                {t('session.tallyPresent').toLowerCase()} {t('session.ofTotal', { total: tallyOf })}
              </span>
            </p>
            <DayBar value={dayPct} label={t('session.attendance')} className="mt-5" />
          </div>
        )}
        <h2 className="text-xl font-semibold tracking-[-0.018em] lg:sr-only">{t('session.rollSummary')}</h2>
        {/* Named, not just coloured: the colour repeats the word. An empty count is left out */}
        {(counts.absent > 0 || counts.excused > 0) && !isVisit && (
          <div className="flex flex-wrap gap-1.5">
            {counts.absent > 0 && (
              <Badge variant="secondary">
                {t('session.tallyAbsent')} <span className="tabular-nums">{counts.absent}</span>
              </Badge>
            )}
            {counts.excused > 0 && (
              <Badge variant="warning">
                {t('session.tallyExcused')} <span className="tabular-nums">{counts.excused}</span>
              </Badge>
            )}
          </div>
        )}
        {(session.kind === 'activity' || isLeadersSession) && (
          // Closed, a phone says it above the list
          <div className={cn('empty:hidden', session.attendance_finalized_at && canCall && 'max-lg:hidden')}>
            <AttendanceLock
              session={session}
              editable={editable}
              counts={lockCounts}
              onFinalized={onFinalized}
              onSynced={() => reload({ quiet: true })}
            />
          </div>
        )}
        {/* اللائحة المقسّمة لها زرّ لكل فرقة، فالزرّ الجامع هنا يصير تكرارًا */}
        {statusEditable && !splitRoster && (visibleLeft > 0 || visibleUntouched > 0) && (
          <div className="flex flex-col gap-2 border-t border-border pt-4">
            {visibleLeft > 0 && (
              <Button variant="secondary" loading={bulkBusy} onClick={() => markAllPresent(matchFilters)} className={BULK}>
                <IconCheckAll />
                {t('session.markRestPresent', { count: visibleLeft })}
              </Button>
            )}
            {visibleUntouched > 0 && (
              <Button variant="secondary" loading={bulkBusy} onClick={() => markAllAbsent(matchFilters)} className={BULK}>
                {t('session.markRestAbsent', { count: visibleUntouched })}
              </Button>
            )}
          </div>
        )}
        {/* ---------- حصيلة الاشتراكات، محسوبة تلقائيًا من خانات اللائحة ----------
            Only where an amount is asked or was given: on a free نشاط «0 · 0/15» is noise */}
        {canSeeFees && totalRoster > 0 && (session.fee > 0 || payers.length > 0) && (
          <div className="border-t border-border pt-4">
            <p className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">{t('session.subscriptions')}</span>
              <span className="text-lg font-semibold tabular-nums">{fmtAmount(collected)}</span>
            </p>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground tabular-nums">
              {t('session.paidCount', { paid: payers.length, total: totalRoster })}
              {session.fee > 0 && <><Sep />{t('session.expectedTotal', { amount: fmtAmount(session.fee * totalRoster) })}</>}
            </p>
          </div>
        )}
        {/* ---------- الاشتراك الشهري: من سدّد شهر النشاط، و ما حُصّل هنا ---------- */}
        {duesMeta && (
          <div className="border-t border-border pt-4">
            <p className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">{t('session.monthlyDues', { month: duesMonthLabel })}</span>
              <span className="text-lg font-semibold tabular-nums">{fmtAmount(duesHere)}</span>
            </p>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground tabular-nums">
              {t('session.paidCount', { paid: duesPaid, total: totalRoster })}
              {duesPart > 0 && <><Sep />{t('session.paidPart', { count: duesPart })}</>}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );

  const leadersCard = (className) => (
    <LeadersCard
      session={session}
      editable={isLeadersSession ? statusEditable : editable}
      helpers={!isLeadersSession && editable ? availableHelpers : []}
      onMark={markAnimator}
      onAdd={addHelper}
      onRemove={removeHelper}
      onMarkRest={markAllLeadersPresent}
      busy={bulkBusy}
      // With invited فرق, the bar above their list says it: one live region, not two
      state={statusEditable && totalRoster === 0 && saveState}
      className={className}
    />
  );

  // On the call of a نشاط فرقة: who ran it, beside the list
  const animators = (
      <Card className="max-lg:rounded-none max-lg:border-t max-lg:border-border max-lg:shadow-none">
        <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t('session.animators')}</CardTitle>
          {editable && availableHelpers.length > 0 && (
            <Select
              className="sm:w-auto"
              value=""
              onChange={(e) => addHelper(e.target.value)}
              aria-label={t('session.addHelper')}
            >
              <option value="">{t('session.addHelper')}</option>
              {availableHelpers.map((l) => (
                <option key={l.id} value={l.id}>
                  {memberName(l)}
                </option>
              ))}
            </Select>
          )}
        </CardHeader>
        <CardContent className="p-0 pb-2 sm:p-0 sm:pb-2">
          {(session.animators || []).length === 0 ? (
            // One quiet line: a large empty state here pushed the roster a screen down
            <p className="px-4 pb-2 text-sm text-muted-foreground sm:px-5">{t('session.noAnimators')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {session.animators.map((a) => (
                <li key={a.leader_id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                  <Avatar photo={a.photo} name={avatarName(a)} />
                  <div className="min-w-32 flex-1">
                    <Link
                      to={`/leaders/${a.leader_id}`}
                      className="focus-ring rounded font-medium hover:text-primary hover:underline"
                    >
                      {memberName(a)}
                    </Link>
                    <div className="mt-0.5">
                      <Badge variant={a.role === 'main' ? 'default' : 'secondary'}>
                        {t(a.role === 'main' ? 'session.mainAnimator' : 'session.helper')}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex w-full items-center gap-1.5 sm:w-auto sm:shrink-0">
                    {editable ? (
                      <>
                        <SegmentedControl
                          className="w-full sm:w-auto sm:[&>button]:whitespace-nowrap"
                          label={memberName(a)}
                          value={a.status}
                          onChange={(v) => markAnimator(a.leader_id, v)}
                          options={ANIMATOR_STATUSES.map((s) => ({ ...s, label: t(s.key) }))}
                        />
                        {a.role === 'helper' ? (
                          <Button
                            variant="destructive-ghost"
                            size="icon"
                            onClick={() => removeHelper(a)}
                            aria-label={`${t('common.delete')} — ${memberName(a)}`}
                            // The full-width control beside it squeezed it to 37px
                            className="shrink-0"
                          >
                            <IconTrash />
                          </Button>
                        ) : (
                          // The main leader can't be removed: an empty slot of the
                          // same width keeps every row's control in one column
                          <span aria-hidden="true" className="w-11 shrink-0 sm:w-9" />
                        )}
                      </>
                    ) : (
                      <StatusBadge status={a.status} t={t} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
  );

  // Said in the wide header as in the phone's details sheet
  const mainBranch = session.branch_id || session.branch_ids?.[0];
  const showScore = evalPending || (evaluation?.count > 0 && evaluation.average !== null);
  // No fiche yet for a نشاط still ahead: one tap opens a new one already set to its
  // فرقة, day and title, and tied to it
  const newPrepUrl =
    canPrep && session.prep_cards?.length === 0 && session.kind === 'activity' && session.date >= todayISO() && mainBranch
      ? `/prep-cards?${new URLSearchParams({
          new: '1',
          branch: String(mainBranch),
          date: session.date,
          title: session.title,
          session: String(session.id),
        })}`
      : null;
  // Which account created it, which one touched it last. Each fact wraps whole —
  // «… · آخر تعديل: Admin، قبل ساعة» no longer leaves «واحدة» on a line alone
  const authors = (session.created_by || session.last_change) && (
    <>
      {session.created_by && (
        <span className="inline-block">
          <Trans
            i18nKey={session.created_at ? 'history.createdBy' : 'history.createdByOnly'}
            values={{ name: session.created_by, date: session.created_at && fmtAtDate(session.created_at) }}
            components={{ b: <bdi className="font-medium text-foreground" /> }}
          />
        </span>
      )}
      {session.created_by && session.last_change && <Sep />}
      {session.last_change && (
        <span className="inline-block">
          <Trans
            i18nKey="history.lastChange"
            values={{ name: session.last_change.actor, when: fmtWhen(session.last_change.at, i18n.language, t) }}
            components={{ b: <bdi className="font-medium text-foreground" /> }}
          />
        </span>
      )}
    </>
  );

  // On a phone, behind the title: one fact a line, then what opens from here
  const openTab = (v) => {
    setDetailsOpen(false);
    setTab(v);
  };
  const kindKey = { group: 'session.kindGroup', leaders: 'session.kindLeaders', visit: 'session.kindVisit' }[session.kind];
  const natureKey = activityTypeKey(session.activity_type);
  const branchNames = (sessionBranches.length ? sessionBranches : session.branch_id ? [session] : []).map((b) =>
    branchName(b, i18n.language)
  );
  const details = (
    <div className="space-y-3">
      <dl className="divide-y divide-border rounded-xl bg-field px-3.5 text-sm">
        <Fact label={t('common.date')}>
          <span className="tabular-nums">
            <MetaParts parts={[fmtDate(session.date), fmtTime(session.start_time)]} />
          </span>
        </Fact>
        {session.place && (
          <Fact label={t('session.place')}>
            <bdi>{session.place}</bdi>
          </Fact>
        )}
        {(kindKey || natureKey) && (
          <Fact label={t('session.kind')}>
            <MetaParts parts={[kindKey && t(kindKey), natureKey && t(natureKey)]} />
          </Fact>
        )}
        {branchNames.length > 0 && (
          <Fact label={t(branchNames.length > 1 ? 'session.branches' : 'session.branch')}>
            <MetaParts parts={branchNames} />
          </Fact>
        )}
        {session.groups?.length > 0 && (
          <Fact label={t('session.groups')}>
            <MetaParts parts={session.groups.map((g) => g.name)} />
          </Fact>
        )}
        {session.leader && (
          <Fact label={t('session.leader')}>
            {session.leader_id ? (
              <Link
                to={`/leaders/${session.leader_id}`}
                // The text's own box, 44px tall under a thumb
                className="focus-ring relative rounded text-primary after:absolute after:-inset-x-2 after:-inset-y-3.5"
              >
                <bdi>{session.leader}</bdi>
              </Link>
            ) : (
              <bdi>{session.leader}</bdi>
            )}
          </Fact>
        )}
        {session.fee !== null && (
          <Fact label={t('session.fee')}>
            <span className="tabular-nums">{fmtAmount(session.fee)}</span>
          </Fact>
        )}
        {session.matalib.length > 0 && (
          <div className="py-3">
            <dt className="text-muted-foreground">{t('session.requirements')}</dt>
            {/* Numbers of the grid, drawn as on it: a lone «24» in text reads as a count */}
            <dd className="mt-2 flex flex-wrap gap-1.5">
              {session.matalib.map((n) => (
                <span
                  key={n}
                  className="flex h-7 min-w-9 items-center justify-center rounded-md bg-card px-1.5 text-[0.8125rem] font-semibold tabular-nums"
                >
                  {n}
                </span>
              ))}
            </dd>
          </div>
        )}
      </dl>
      {session.matalib.length > 0 && mainBranch && <MatalibNamed branchId={mainBranch} numbers={session.matalib} />}
      <div className="divide-y divide-border overflow-hidden rounded-xl bg-field empty:hidden">
        {money?.any && (
          <Door label={t(moneyTone.key)} onClick={() => openTab('money')}>
            <span dir="ltr" className={cn('font-semibold tabular-nums', moneyTone.className)}>
              {signed(money.result)}
            </span>
          </Door>
        )}
        {showScore && (
          <Door label={t('session.tabEval')} onClick={() => openTab('eval')}>
            {evalPending ? (
              <span className="font-semibold text-primary">{t('eval.headerPending')}</span>
            ) : (
              <span dir="ltr" className={cn('font-semibold tabular-nums', scoreTone(evaluation.average).text)}>
                {fmtScore(evaluation.average, i18n.language)}/5
              </span>
            )}
          </Door>
        )}
        {session.prep_cards?.map((c) => (
          <Door key={c.id} to={`/prep-cards/${c.id}`} label={t('prep.cardLabel')} sub={<bdi>{c.title}</bdi>} />
        ))}
        {newPrepUrl && <Door to={newPrepUrl} label={t('prep.prepareCard')} />}
        {authors && <Door label={t('session.tabHistory')} sub={authors} onClick={() => openTab('history')} />}
      </div>
    </div>
  );

  // Next week's نشاط from this one: the create dialog opens filled with its فرق, قادة, hour and
  // place. What the copy takes, not the roster: history state stays small
  const duplicate = () => {
    const { roster, files, expenses, donations, ...copyOf } = session;
    navigate('/sessions', { state: { copyOf } });
  };

  // On a phone the white of a tab runs to the foot of the screen, however little it holds. A
  // card at its head brings its own padding: the sheet leaves out its own
  const tabSheet = cn(
    'max-sm:has-[>[data-card]:first-child]:pt-1 sm:space-y-4',
    showTally ? 'max-sm:min-h-[calc(100dvh-9.5rem)]' : 'max-sm:min-h-[calc(100dvh-7rem)]'
  );

  // The marks as chips above the list, «everyone» first. A زيارة lists who was visited: nothing to narrow
  const statusChips =
    session.kind !== 'visit' && statusOptions.length > 0
      ? [{ value: '', label: t('session.tallyAll'), count: totalRoster }, ...statusOptions]
      : [];

  return (
    <div className="max-lg:-mt-1.5">
      {/* ---------- Phone: the call begins at once ----------
          The way back, what is being called, how many are here. The rest of the séance is
          behind its title. */}
      <header className="lg:hidden">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={back} aria-label={t('common.back')} className="-ms-2.5 shrink-0">
            <IconBack className="size-5.5 rtl:-scale-x-100" />
          </Button>
          <div className="relative min-w-0 flex-1 py-1">
            <h1>
              <button
                type="button"
                onClick={() => setDetailsOpen(true)}
                aria-haspopup="dialog"
                className="focus-ring flex w-full cursor-pointer items-center gap-1 rounded-lg text-start after:absolute after:inset-0"
              >
                <span className="truncate text-xl font-semibold leading-snug tracking-[-0.018em]" dir="auto">
                  {session.title}
                </span>
                <IconChevronDown strokeWidth={2} className="size-4.5 text-muted-foreground" />
              </button>
            </h1>
            <p className="truncate text-[0.8125rem] leading-normal text-muted-foreground">
              {[
                branchNames.join(t('member.listSep')) || (kindKey && t(kindKey)),
                session.date === todayISO() ? t('common.today') : fmtDate(session.date),
                session.start_time && fmtTime(session.start_time),
              ]
                .filter(Boolean)
                .map((x, i) => (
                  <span key={i}>
                    {i > 0 && <Sep />}
                    <bdi>{x}</bdi>
                  </span>
                ))}
            </p>
          </div>
          {showTally && (
            <p className="flex shrink-0 items-baseline gap-1.5 ps-2 leading-none">
              <span className="text-[2.125rem] font-semibold tracking-[-0.03em]">{tally}</span>
              <span className="text-[0.8125rem] text-muted-foreground">{t('session.ofTotal', { total: tallyOf })}</span>
            </p>
          )}
        </div>
        {showTally && <DayBar value={dayPct} label={t('session.attendance')} className="mt-3.5" />}
      </header>

      {/* ---------- Wide screen: the séance in full ---------- */}
      <div className="hidden lg:block">
        <DetailHeader
          backLabel={t('common.back')}
          onBack={back}
          actions={
            <>
              <ExportPdfButton kind="sessions" id={session.id} compact />
              {canCreate && <HeaderAction icon={<IconCopy />} label={t('session.duplicate')} onClick={duplicate} />}
              {canEditSession && (
                <HeaderAction icon={<IconPencil />} label={t('common.edit')} onClick={() => setEditingSession(true)} />
              )}
              {canDelete && (
                <Button
                  variant="destructive-ghost"
                  size="icon"
                  onClick={removeSession}
                  aria-label={t('common.delete')}
                  title={t('common.delete')}
                  className="sm:size-10"
                >
                  <IconTrash />
                </Button>
              )}
            </>
          }
          lead={
            <IconTile className="size-14 rounded-2xl [&_svg]:size-7">
              <IconUserCheck />
            </IconTile>
          }
          title={session.title}
          meta={
            <span>
              <MetaParts parts={[ink(fmtLongDate(session.date, i18n.language)), fmtTime(session.start_time), session.place]} />
            </span>
          }
        >
          <p className="-mt-2.5 ps-18 text-sm leading-relaxed text-muted-foreground">
            <MetaParts
              parts={[
                // A زيارة is titled «زيارة منزلية» unless someone wrote otherwise
                kindKey && session.title !== t(kindKey) && ink(t(kindKey)),
                ...branchNames.map((name) => ink(name)),
                // النشاط المحصور بمجموعات: أسماؤها بعد الفرقة، فاللائحة أقصر من الفرقة
                // كاملةً و القائد يعرف لِمَ
                ...(session.groups || []).map((g) => g.name),
                natureKey && t(natureKey),
                session.leader && (
                  <span className="whitespace-normal">
                    {t('session.leader')}{' '}
                    {session.leader_id ? (
                      <Link
                        to={`/leaders/${session.leader_id}`}
                        className="focus-ring rounded font-medium text-foreground hover:text-primary hover:underline"
                      >
                        <bdi>{session.leader}</bdi>
                      </Link>
                    ) : (
                      ink(<bdi>{session.leader}</bdi>)
                    )}
                  </span>
                ),
                session.fee !== null && (
                  <>
                    {t('session.fee')} {ink(fmtAmount(session.fee))}
                  </>
                ),
                // Won or lost, from the page's first lines: a tap opens the account
                money?.any && (
                  <button type="button" onClick={() => setTab('money')} className={cn(IN_LINE, 'font-normal text-muted-foreground')}>
                    {t(moneyTone.key)}{' '}
                    <span dir="ltr" className={cn('font-semibold', moneyTone.className)}>
                      {signed(money.result)}
                    </span>
                  </button>
                ),
                // The mark the قادة gave — or, for one who led it and has not rated it yet,
                // the way to do it. Hidden from him until then, like on the tab.
                showScore && (
                  <button type="button" onClick={() => setTab('eval')} className={IN_LINE}>
                    <IconStar className="me-1 inline size-3.5 -translate-y-px" />
                    {evalPending ? (
                      t('eval.toDo')
                    ) : (
                      <>
                        <span className="sr-only">{t('session.tabEval')}</span>
                        <span dir="ltr">{fmtScore(evaluation.average, i18n.language)}/5</span>
                      </>
                    )}
                  </button>
                ),
                session.matalib.length > 0 && (
                  <span className="whitespace-normal">
                    {t('session.requirementsShort')}
                    {colon(i18n.language)}
                    {ink(session.matalib.join(t('member.listSep')))}
                  </span>
                ),
                // Its بطاقة تحضير, or the way to write one
                ...(session.prep_cards || []).map((c) => (
                  <Link to={`/prep-cards/${c.id}`} className={cn(IN_LINE, 'inline-block whitespace-normal')}>
                    <IconClipboard className="me-1 inline size-3.5 -translate-y-px" />
                    {t('prep.cardLabel')}
                    {c.title !== session.title && (
                      <>
                        {colon(i18n.language)}
                        <bdi>{c.title}</bdi>
                      </>
                    )}
                  </Link>
                )),
                newPrepUrl && (
                  <Link to={newPrepUrl} className={IN_LINE}>
                    <IconPlus className="me-1 inline size-3.5 -translate-y-px" />
                    {t('prep.prepareCard')}
                  </Link>
                ),
              ]}
            />
          </p>
          {session.matalib.length > 0 && mainBranch && (
            <div className="ps-18">
              <MatalibNamed branchId={mainBranch} numbers={session.matalib} />
            </div>
          )}
        </DetailHeader>
      </div>

      <div className="mt-3 lg:mt-5">
        <UnderlineTabs
        items={[
          // A زيارة has nothing to mark: its first tab is what happened there
          { id: 'attendance', label: t(isVisit ? 'visit.tab' : 'session.tabAttendance') },
          ...(money ? [{ id: 'money', label: t('session.tabMoney') }] : []),
          ...(evaluation
            ? [
                {
                  id: 'eval',
                  // A dot while it waits for this قائد's marks — the word goes to readers
                  label: evalPending ? (
                    <>
                      {t('session.tabEval')}
                      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />
                      <span className="sr-only">— {t('eval.toDo')}</span>
                    </>
                  ) : (
                    t('session.tabEval')
                  ),
                  count: evaluation.count > 0 ? evaluation.count : null,
                },
              ]
            : []),
          // Counted like the evaluation tab beside it: the same pill, not «· 3»
          { id: 'files', label: t('session.tabFiles'), count: fileCount || null },
          { id: 'history', label: t('session.tabHistory') },
        ]}
        value={tab}
        onChange={setTab}
        label={session.title}
        idPrefix="session-tab"
        panelId="session-panel"
        sticky={false}
        />
      </div>

      <div className="mt-3 space-y-4 lg:mt-5" id="session-panel" role="tabpanel" aria-labelledby={`session-tab-${tab}`}>
        {tab === 'attendance' && (
          <>
            {session.kind === 'group' || isVisit ? (
              // Nobody to call by name: what happened, and who ran it beside it on a wide screen
              <DetailSheet
                className={cn(
                  tabSheet,
                  'lg:grid lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-4.5 lg:space-y-0'
                )}
              >
                {/* ---------- نشاط عام للفوج: عدد الحضور لكل فرقة ---------- */}
                {session.kind === 'group' && (
                  <GroupCountsCard session={session} editable={editable} onSaved={() => reload({ quiet: true })} />
                )}
                {/* ---------- زيارة الأهل: le récit, puis chaque famille ---------- */}
                {isVisit && (
                  <>
                    <VisitReportCard
                      session={session}
                      editable={editable && (session.branch_ids || []).every((b) => (session.my_branch_ids || []).includes(b))}
                      onChange={(report) => touched({ report })}
                    />
                    <VisitFamilies
                      session={session}
                      editable={editable}
                      writableBranchIds={session.my_branch_ids || []}
                      onSaved={(r) =>
                        touched({
                          roster: session.roster.map((m) =>
                            m.id === r.member_id
                              ? {
                                  ...m,
                                  visit_met: r.visit_met,
                                  visit_topics: r.visit_topics,
                                  visit_note: r.visit_note,
                                  visit_followup: r.visit_followup,
                                }
                              : m
                          ),
                        })
                      }
                    />
                  </>
                )}
                {leadersCard('lg:col-start-2 lg:row-span-2 lg:row-start-1')}
              </DetailSheet>
            ) : (
              <PageSheet className="overflow-visible lg:grid lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] lg:items-start lg:gap-4.5 lg:bg-transparent lg:shadow-none sm:max-lg:rounded-2xl">
                {/* نشاط قادة: حضور القادة أولًا، فهم لائحته */}
                {isLeadersSession && leadersCard('max-lg:rounded-none max-lg:bg-transparent max-lg:shadow-none lg:col-start-1')}

                {/* ---------- Roster ---------- */}
                {canCall && (
                  <section aria-labelledby="roll-title" className={cn('min-w-0 lg:rounded-2xl lg:bg-card lg:shadow-sm', isLeadersSession ? 'max-lg:border-t max-lg:border-border' : 'lg:col-start-1')}>
                    {/* On a phone the call needs no title — unless it comes after the قادة's */}
                    {isLeadersSession && (
                      <h2 className="px-4 pt-4 text-[1.0625rem] leading-snug font-semibold tracking-[-0.012em] sm:px-5 lg:hidden">
                        {t('session.invitedRoster')}
                      </h2>
                    )}
                    <AttendanceLock place="strip" session={session} editable={editable} counts={lockCounts} onFinalized={onFinalized} />
                    {/* The phone's bar holds the search, and goes once the call is closed: the
                        search then stands here, at the head of the list */}
                    <div className={cn('items-center gap-3 px-4 pt-3.5 pb-1 sm:px-5 lg:flex lg:pt-4.5', statusEditable || totalRoster <= 8 ? 'hidden' : 'flex')}>
                      <h2 id="roll-title" className="text-[1.0625rem] font-semibold tracking-[-0.012em] max-lg:hidden">
                        {t(isLeadersSession ? 'session.invitedRoster' : 'session.roster')}
                      </h2>
                      <SearchInput
                        value={rosterQuery}
                        onChange={setRosterQuery}
                        autoFocusHotkey={false}
                        placeholder={t('session.searchMember')}
                        className="ms-auto lg:max-w-72 [&_input]:bg-field [&_input]:shadow-none [&_input]:inset-ring-0 lg:[&_input]:h-9.5"
                      />
                    </div>
                    {/* The marks and the filters stay in reach while the list runs under them,
                        with whether the last taps reached the server */}
                    {totalRoster > 0 && (
                      <div className="sticky top-0 z-10 rounded-t-3xl bg-card pt-[max(0.625rem,env(safe-area-inset-top,0px))] pb-1.5 lg:rounded-none lg:pt-2">
                        <div className="flex items-center gap-2">
                          <div role="group" aria-label={t('member.status')} className="no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto ps-4 pe-2 sm:ps-5">
                            {rosterBranchIds.length > 1 && (
                              <Select
                                className="relative h-9 w-auto shrink-0 gap-1.5 rounded-[0.6875rem] border-transparent bg-field px-3 text-sm font-medium shadow-none before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] sm:h-9"
                                value={filterBranch}
                                onChange={(e) => {
                                  setFilterBranch(e.target.value);
                                  setFilterGroup('');
                                }}
                                aria-label={t('session.filterByBranch')}
                              >
                                <option value="">{t('session.allBranches')}</option>
                                {rosterBranchIds.map((bid) => (
                                  <option key={bid} value={bid}>
                                    {branchName(branchList.find((x) => x.id === bid), i18n.language)}
                                  </option>
                                ))}
                              </Select>
                            )}
                            {rosterGroups.length > 0 && (
                              <Select
                                className="relative h-9 w-auto shrink-0 gap-1.5 rounded-[0.6875rem] border-transparent bg-field px-3 text-sm font-medium shadow-none before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] sm:h-9"
                                value={filterGroup}
                                onChange={(e) => setFilterGroup(e.target.value)}
                                aria-label={t('session.filterByGroup')}
                              >
                                <option value="">{t('session.allGroups')}</option>
                                {rosterGroups.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {g.name}
                                  </option>
                                ))}
                              </Select>
                            )}
                            {statusChips.map((o) => {
                              const on = o.value === rosterStatus;
                              return (
                                <button
                                  key={o.value || 'all'}
                                  type="button"
                                  aria-pressed={on}
                                  onClick={() => setStatusFilter(o.value)}
                                  className={cn(
                                    'focus-ring relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[0.6875rem] px-3 text-sm font-medium transition-colors before:absolute before:-inset-y-1 before:inset-x-0 before:content-[""]',
                                    on ? 'bg-foreground text-background' : 'bg-field text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  {o.label}
                                  <span className="tabular-nums">{o.count}</span>
                                </button>
                              );
                            })}
                          </div>
                          {editable && <div className="shrink-0 pe-4 sm:pe-5">{saveState}</div>}
                        </div>
                      </div>
                    )}
                    {totalRoster === 0 ? (
                      <>
                        <EmptyState icon={<IconUsers className="h-6 w-6" />} title={t('session.emptyRoster')} />
                        {/* The قادة beside the list are still marked */}
                        {editable && <div className="flex justify-center pb-3">{saveState}</div>}
                      </>
                    ) : visibleRoster === 0 ? (
                      <EmptyState icon={<IconSearch className="h-6 w-6" />} title={t('common.noResults')} />
                    ) : splitRoster ? (
                      // نشاط مشترك: قسم لكل فرقة، يملأه قائدها أو مساعده — لا شخص واحد للجميع.
                      // الفلاتر تقصر الفرق المعروضة و العناصر داخل كل قسم على المطابق وحده.
                      branchIdsToShow.map((bid) => {
                        const rows = session.roster.filter((m) => m.branch_id === bid && matchFilters(m));
                        if (rows.length === 0) return null;
                        const left = rows.filter((m) => !m.status || m.status === 'absent').length;
                        const rowsUntouched = rows.filter((m) => !m.status).length;
                        const rowsCollected = rows.reduce((n, m) => n + (m.paid || 0), 0);
                        const b = branchList.find((x) => x.id === bid);
                        return (
                          <section key={bid} className="pb-2">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-4 pt-3 pb-1.5 sm:px-5">
                              <h3 className="font-semibold">
                                <bdi>{branchName(b, i18n.language)}</bdi>
                              </h3>
                              <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
                                {t('session.marked', { marked: rows.length - left, total: rows.length })}
                                {/* حصيلة اشتراكات هذه الفرقة وحدها — كل قائد يرى جمع لائحته */}
                                {canSeeFees && rowsCollected > 0 && <><Sep />{fmtAmount(rowsCollected)}</>}
                              </span>
                            </div>
                            <ul className="@container">{rows.map(rollRow)}</ul>
                            {statusEditable && (left > 0 || rowsUntouched > 0) && (
                              <div className="flex flex-wrap gap-2 px-4 pt-2 sm:px-5">
                                {left > 0 && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    loading={bulkBusy}
                                    onClick={() => markAllPresent((m) => m.branch_id === bid && matchFilters(m))}
                                  >
                                    <IconCheckAll />
                                    {t('session.markRestPresent', { count: left })}
                                  </Button>
                                )}
                                {rowsUntouched > 0 && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    loading={bulkBusy}
                                    onClick={() => markAllAbsent((m) => m.branch_id === bid && matchFilters(m))}
                                  >
                                    {t('session.markRestAbsent', { count: rowsUntouched })}
                                  </Button>
                                )}
                              </div>
                            )}
                          </section>
                        );
                      })
                    ) : (
                      <ul className="@container pb-3">{visible.map(rollRow)}</ul>
                    )}
                    {visibleRoster > 8 && (
                      <AttendanceLock place="foot" session={session} editable={editable} counts={lockCounts} onFinalized={onFinalized} />
                    )}
                  </section>
                )}

                <aside className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:space-y-4.5">
                  {summary}
                  {!isLeadersSession && animators}
                  {(isLeadersSession || (session.kind === 'activity' && (editable || session.guests?.length > 0))) && (
                    <GuestsCard
                      session={session}
                      editable={editable}
                      hint={t(isLeadersSession ? 'session.guestsHint' : 'session.guestsHintBranch')}
                      // Un invité de نشاط فرقة attend sa fiche ; celui de نشاط القادة vient de dehors
                      linkable={editable && session.kind === 'activity'}
                      locked={finalized}
                      branchList={branchList}
                      onChange={(guests) => touched({ guests })}
                      // La liste, ses compteurs et ses cotisations changent : tout se relit
                      onLinked={() => {
                        touched();
                        reload({ quiet: true });
                      }}
                      className={cn(
                        isLeadersSession &&
                          'max-lg:rounded-none max-lg:border-t max-lg:border-border max-lg:bg-transparent max-lg:shadow-none'
                      )}
                    />
                  )}
                </aside>
              </PageSheet>
            )}

            {canCall && statusEditable && totalRoster > 0 && (
              <RollDock query={rosterQuery} onQuery={setRosterQuery} placeholder={t('session.searchShort')}>
                <AttendanceLock place="dock" session={session} editable={editable} counts={lockCounts} onFinalized={onFinalized} />
              </RollDock>
            )}
          </>
        )}

        {/* ---------- مالية النشاط: الحصيلة، ثم ما اشتُري له و ما أُعطي فيه ---------- */}
        {tab === 'money' && (
          <DetailSheet className={tabSheet}>
            <SessionMoneyFigures session={session} money={money} />
            {/* Spent first: buying for the نشاط is what is written here most */}
            <SessionExpenses session={session} onChange={(expenses) => touched({ expenses })} />
            <SessionDonations session={session} onChange={(donations) => touched({ donations })} />
          </DetailSheet>
        )}

        {/* ---------- تقييم القادة للنشاط ---------- */}
        {tab === 'eval' && (
          <DetailSheet className={tabSheet}>
            <SessionEvaluation session={session} onChange={(summary) => touched({ evaluation: summary })} />
          </DetailSheet>
        )}

        {tab === 'files' && (
          <DetailSheet className={tabSheet}>
            <AttachedFiles
              base={`/sessions/${session.id}`}
              files={session.files}
              editable={canFiles}
              onChange={(files) => touched({ files })}
            />
          </DetailSheet>
        )}
        {tab === 'history' && (
          <DetailSheet className={tabSheet}>
            <SessionHistory session={session} />
          </DetailSheet>
        )}
      </div>

      {/* Who wrote it, who touched it last: the history is behind it. A phone has it in its
          details sheet */}
      {authors && (
        <button
          type="button"
          onClick={() => {
            setTab('history');
            document.getElementById('session-tab-history').focus();
          }}
          className="focus-ring mt-5 hidden cursor-pointer rounded px-5 text-start text-[0.8125rem] leading-relaxed text-muted-foreground transition-colors hover:text-foreground lg:block"
        >
          {authors}
        </button>
      )}

      {/* The séance in full, on a phone */}
      <Dialog
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        title={<bdi>{session.title}</bdi>}
        size="sm"
        autoFocus={false}
      >
        {details}
        {/* The last one of an odd number takes the row: no hole beside it */}
        <div className="mt-5 grid grid-cols-2 gap-2 *:w-full [&>:last-child:nth-child(odd)]:col-span-2">
          {canEditSession && (
            <Button
              variant="secondary"
              onClick={() => {
                setDetailsOpen(false);
                setEditingSession(true);
              }}
            >
              <IconPencil />
              {t('common.edit')}
            </Button>
          )}
          {canCreate && (
            <Button variant="secondary" onClick={duplicate}>
              <IconCopy />
              {t('session.duplicate')}
            </Button>
          )}
          <ExportPdfButton kind="sessions" id={session.id} variant="secondary" size="default" />
          {canDelete && (
            <Button
              variant="destructive-ghost"
              onClick={() => {
                setDetailsOpen(false);
                removeSession();
              }}
            >
              <IconTrash />
              {t('common.delete')}
            </Button>
          )}
        </div>
      </Dialog>

      <RollSheet
        m={sheetFor ? session.roster.find((x) => x.id === sheetFor) || null : null}
        onClose={() => setSheetFor(null)}
        {...rowProps}
        onDues={(mid) => {
          setSheetFor(null);
          setDuesFor(mid);
        }}
        setReason={setReason}
        reasonEditable={editable && session.kind === 'activity'}
        duesLabel={duesMeta ? t('session.monthlyDues', { month: duesMonthLabel }) : ''}
        where={sheetFor ? session.roster.find((x) => x.id === sheetFor)?.group_name || undefined : undefined}
      />

      {duesMeta && (
        <MemberDuesDialog
          member={duesFor ? session.roster.find((m) => m.id === duesFor) || null : null}
          session={session}
          onClose={() => setDuesFor(null)}
          onSaved={patchDues}
        />
      )}

      {canEditSession && (
        <SessionEditDialog
          session={session}
          branches={branches.data || []}
          open={editingSession}
          onClose={() => setEditingSession(false)}
          onSaved={() => {
            setEditingSession(false);
            // Leader, matalib and fee feed several blocks of the page: read it back whole
            reload({ quiet: true });
            toast.success(t('session.updated'));
          }}
        />
      )}
    </div>
  );
}
