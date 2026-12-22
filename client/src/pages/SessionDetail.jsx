import { displayError } from '../lib/errors';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { api, leaderFits } from '../api';
import { useAuth, usePerms } from '../auth';
import { useBack, useFetch } from '../hooks';
import AmountInput from '../components/AmountInput';
import ExportPdfButton from '../components/ExportPdfButton';
import { fmtDueMonth } from '../components/LeaderDues';
import { DuesChip, MemberDuesDialog } from '../components/MemberDues';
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
import { resultTone } from '../lib/treasury';
import { activityTypeKey, avatarName, branchName, fmtAmount, fmtDate, fmtTime, memberName, todayISO } from '../utils';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  Dialog,
  EmptyState,
  ErrorState,
  Input,
  Label,
  ProgressBar,
  SegmentedControl,
  Select,
  SkeletonPage,
  Spinner,
  useConfirm,
  useToast,
  IconAlert,
  IconBack,
  IconCalendar,
  IconCheck,
  IconCheckAll,
  IconClipboard,
  IconClock,
  IconCoins,
  IconLock,
  IconPencil,
  IconPin,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTag,
  IconTrash,
  IconUserCheck,
  IconUsers,
} from '../components/ui';
import { nameMatches, personMatches } from '../lib/nameSearch';
import { MatalibNamed } from '../components/MatalibCatalog';
import { ABSENCE_REASONS, useAbsenceThreshold } from '../components/Followup';

// Absent is where every row starts, so it is selected quietly; présence — the
// mark the leader actually makes — keeps the solid fill and stands out
const MEMBER_STATUSES = [
  { value: 'present', key: 'session.present', tone: 'success', badge: 'success' },
  { value: 'absent', key: 'session.absent', tone: 'destructive-soft', badge: 'destructive' },
  { value: 'excused', key: 'session.excused', tone: 'warning-soft', badge: 'warning' },
];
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

// «Dupliquer» — two stacked sheets, drawn as the shared icons are (24 grid, 2px stroke)
const IconCopy = ({ className }) => (
  <svg
    className={cn('h-4 w-4 shrink-0', className)}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <rect x="8" y="8" width="14" height="14" rx="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </svg>
);

// On a phone, an invisible margin makes a text-sized link or button a 44px target;
// pointer screens keep the text's own box
const TAP = 'relative max-sm:after:absolute max-sm:after:-inset-x-1 max-sm:after:-inset-y-3';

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

  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle>{t('session.branchCounts')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('session.groupHint')}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* The فرق to count come from /branches: failed, the card would offer nothing to fill */}
        {editable && branches.error && (
          <ErrorState message={t('error.loadFailed')} onRetry={branches.reload} retryLabel={t('error.retry')} />
        )}
        {editable && branches.loading && (
          <div className="space-y-2" aria-busy="true">
            <div className="skeleton h-11 rounded-md" />
            <div className="skeleton h-11 rounded-md" />
          </div>
        )}
        {(editable ? list : session.branch_counts || []).map((b) => {
          const id = editable ? b.id : b.branch_id;
          return (
            <div key={id} className="flex items-center justify-between gap-3">
              <Label htmlFor={`c_${id}`} className="flex-1">
                {branchName(b, i18n.language)}
              </Label>
              {editable ? (
                <Input
                  id={`c_${id}`}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  placeholder="0"
                  className="w-24"
                  value={counts[id] ?? ''}
                  onChange={(e) => setCounts((c) => ({ ...c, [id]: e.target.value }))}
                />
              ) : (
                <Badge variant="success">{b.count}</Badge>
              )}
            </div>
          );
        })}

        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <Label htmlFor="c_leaders" className="flex-1">
            {t('session.leadersCount')}
          </Label>
          {editable ? (
            <Input
              id="c_leaders"
              type="number"
              inputMode="numeric"
              min="0"
              placeholder="0"
              className="w-24"
              value={leadersCount}
              onChange={(e) => setLeadersCount(e.target.value)}
            />
          ) : (
            <Badge variant="secondary">{session.leaders_count ?? '—'}</Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <span className="text-sm font-medium">
            {t('session.totalAttendance')}
            {colon(i18n.language)}
            <span className="tabular-nums">{membersTotal + (Number(leadersCount) || 0)}</span>
          </span>
          {editable && (
            <Button size="sm" loading={saving} onClick={save}>
              {t('common.save')}
            </Button>
          )}
        </div>
      </CardContent>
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
function GuestsCard({ session, editable, hint, linkable, locked, branchList, onChange, onLinked }) {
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
    <Card>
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
          <ul className="divide-y divide-border rounded-lg border border-border">
            {guests.map((g) => (
              <li key={g.id} className="flex min-h-11 items-center gap-2 px-3 py-1.5 sm:gap-3">
                <span dir="auto" className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                {/* On a phone the row needs the room for «Rattacher» */}
                <Badge variant="outline" className={cn(canLink && 'max-sm:hidden')}>
                  {t('session.guest')}
                </Badge>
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
                    className="shrink-0"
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
          <div className="flex justify-end gap-2">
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
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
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
            <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              {t('common.noResults')}
            </p>
          ) : (
            <div
              role="radiogroup"
              aria-label={t('session.linkGuestTitle', { name: guest?.name || '' })}
              className="max-h-[45dvh] overflow-y-auto rounded-lg border border-border p-1.5"
            >
              {shown.map((m) => (
                <label
                  key={m.id}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-accent/60 sm:min-h-10',
                    picked === m.id && 'bg-accent'
                  )}
                >
                  <input
                    type="radio"
                    name="link-guest-member"
                    checked={picked === m.id}
                    onChange={() => setPicked(m.id)}
                  />
                  <span dir="auto" className="min-w-0 flex-1 truncate font-medium">{memberName(m)}</span>
                  {m.score > 0 && <Badge variant="success">{t('session.linkGuestClose')}</Badge>}
                  {line(m) && <span className="shrink-0 truncate text-xs text-muted-foreground">{line(m)}</span>}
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
function AttendanceLockCard({ session, editable, counts, onFinalized, onSynced, compact = false }) {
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

  // Under the list, where the last name was just marked: the same «validate» without
  // scrolling thirty rows back up to the card above
  if (compact)
    return canValidate ? (
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4 sm:p-5">
          <p className="min-w-48 flex-1 text-xs text-muted-foreground">{t('session.finalizeHint')}</p>
          <Button variant="brand" size="sm" loading={busy === 'finalize'} onClick={finalize} className="w-full sm:w-auto">
            <IconCheck />
            {t('session.finalize')}
          </Button>
        </CardContent>
      </Card>
    ) : null;

  if (!finalized && !session.unconfirmed && !canValidate && !canSync) return null;

  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-5">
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
              <Button variant="brand" size="sm" loading={busy === 'finalize'} onClick={finalize} className="w-full sm:w-auto">
                <IconCheck />
                {t('session.finalize')}
              </Button>
            )}
            {canReopen && (
              <Button variant="outline" size="sm" loading={busy === 'reopen'} onClick={reopen} className="w-full sm:w-auto">
                {t('session.reopen')}
              </Button>
            )}
            {canSync && (
              <Button variant="outline" size="sm" loading={busy === 'sync'} onClick={sync} className="w-full sm:w-auto">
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
      </CardContent>
    </Card>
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

  if (loading) return <SkeletonPage rows={6} />;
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
            <EmptyState icon={<IconCalendar className="h-6 w-6" />} title={t('error.notFoundTitle')}>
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
  const leaderMarked = leaderRoster.filter((a) => a.status).length;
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

  // تقدّم الحضور و أزرار الجملة. في نشاط القادة يأتي بعد القادة، فوق لائحة الفرق المدعوّة.
  const rosterProgress = totalRoster > 0 && (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-5">
        {/* À côté du compteur des قادة, celui-ci doit dire de qui il parle */}
        {isLeadersSession && <p className="text-sm font-semibold">{t('session.invitedRoster')}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-medium tabular-nums">
            {t('session.marked', { marked, total: totalRoster })}
          </div>
          {/* Named, not just coloured: the colour repeats the word. An empty count says
              nothing the bar does not, so «غائبون بعذر 0» is left out */}
          <div className="flex flex-wrap gap-1.5">
            {[
              ['success', 'session.tallyPresent', counts.present],
              ['destructive', 'session.tallyAbsent', counts.absent],
              ['warning', 'session.tallyExcused', counts.excused],
            ]
              .filter(([, , n]) => n > 0)
              .map(([variant, key, n]) => (
                <Badge key={key} variant={variant}>
                  {t(key)} <span className="tabular-nums">{n}</span>
                </Badge>
              ))}
          </div>
        </div>
        <ProgressBar value={pct} label={t('session.attendance')} />
        {/* Right under the bar they complete. اللائحة المقسّمة لها زرّ لكل فرقة، فالزرّ
            الجامع هنا يصير تكرارًا */}
        {statusEditable && !splitRoster && visibleLeft > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={bulkBusy}
              onClick={() => markAllPresent(matchFilters)}
              className="w-full sm:w-auto"
            >
              <IconCheckAll />
              {t('session.markRestPresent', { count: visibleLeft })}
            </Button>
            {visibleUntouched > 0 && (
              <Button
                variant="outline"
                size="sm"
                loading={bulkBusy}
                onClick={() => markAllAbsent(matchFilters)}
                className="w-full sm:w-auto"
              >
                {t('session.markRestAbsent', { count: visibleUntouched })}
              </Button>
            )}
          </div>
        )}
        {/* ---------- حصيلة الاشتراكات، محسوبة تلقائيًا من خانات اللائحة ----------
            Only where an amount is asked or was given: on a free نشاط «0 · 0/15» is noise */}
        {canSeeFees && (session.fee > 0 || payers.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border pt-3">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <IconCoins className="h-4 w-4 text-muted-foreground" />
              {t('session.subscriptions')}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={collected > 0 ? 'success' : 'outline'}>{fmtAmount(collected)}</Badge>
              <span className="text-xs text-muted-foreground tabular-nums">
                {t('session.paidCount', { paid: payers.length, total: totalRoster })}
              </span>
              {session.fee > 0 && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  · {t('session.expectedTotal', { amount: fmtAmount(session.fee * totalRoster) })}
                </span>
              )}
            </div>
          </div>
        )}
        {/* ---------- الاشتراك الشهري: من سدّد شهر النشاط، و ما حُصّل هنا ---------- */}
        {duesMeta && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border pt-3">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <IconCalendar className="h-4 w-4 text-muted-foreground" />
              {t('session.monthlyDues', { month: duesMonthLabel })}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={duesHere > 0 ? 'success' : 'outline'}>{fmtAmount(duesHere)}</Badge>
              <span className="text-xs text-muted-foreground tabular-nums">
                {t('session.paidCount', { paid: duesPaid, total: totalRoster })}
                {duesPart > 0 && ` · ${t('session.paidPart', { count: duesPart })}`}
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      {/* Icon-only actions on phones, as on a عنصر's page: four labelled buttons ran
          120px past a 360px screen in French */}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={back} className="-ms-2">
          <IconBack className="rtl:rotate-180" />
          {t('common.back')}
        </Button>
        <div className="flex items-center gap-2">
          {canEditSession && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditingSession(true)}
              aria-label={t('common.edit')}
              className="w-11 px-0 sm:w-auto sm:px-3"
            >
              <IconPencil />
              <span className="sr-only sm:not-sr-only">{t('common.edit')}</span>
            </Button>
          )}
          {/* Next week's نشاط from this one: the create dialog opens filled with its
              فرق, قادة, hour and place */}
          {canCreate && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                // What the copy takes, not the roster: history state stays small
                const { roster, files, expenses, donations, ...copyOf } = session;
                navigate('/sessions', { state: { copyOf } });
              }}
              aria-label={t('session.duplicate')}
              className="w-11 px-0 sm:w-auto sm:px-3"
            >
              <IconCopy />
              <span className="sr-only sm:not-sr-only">{t('session.duplicate')}</span>
            </Button>
          )}
          <ExportPdfButton kind="sessions" id={session.id} compact />
          {canDelete && (
            <Button
              variant="destructive-ghost"
              size="sm"
              onClick={removeSession}
              aria-label={t('common.delete')}
              className="w-11 px-0 sm:w-auto sm:px-3"
            >
              <IconTrash />
              <span className="sr-only sm:not-sr-only">{t('common.delete')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Three short lines instead of one long one: when and where, who it is
          for, then who leads it and what it costs */}
      <div className="space-y-3">
        <h1 className="text-xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-2xl">{session.title}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5 tabular-nums">
            <IconCalendar className="h-3.5 w-3.5" />
            {fmtDate(session.date)}
          </span>
          {session.start_time && (
            <span className="flex items-center gap-1.5 tabular-nums">
              <IconClock className="h-3.5 w-3.5" />
              {fmtTime(session.start_time)}
            </span>
          )}
          {session.place && (
            <span className="flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]">
              <IconPin className="h-3.5 w-3.5 shrink-0" />
              {session.place}
            </span>
          )}
          {activityTypeKey(session.activity_type) && (
            <span className="flex items-center gap-1.5">
              <IconTag className="h-3.5 w-3.5" />
              {t(activityTypeKey(session.activity_type))}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {session.branch_id ? (
            // النشاط المشترك يحمل شارة لكل فرقة يشملها
            sessionBranches.length > 1 ? (
              sessionBranches.map((b) => <Badge key={b.id}>{branchName(b, i18n.language)}</Badge>)
            ) : (
              // فرقة واحدة مرئية: اسمها هو المعروض، لا اسم الفرقة الرئيسية التي قد
              // تكون خارج نطاق المستخدم
              <Badge>{branchName(sessionBranches[0] || session, i18n.language)}</Badge>
            )
          ) : (
            <>
              <Badge variant="secondary">
                {t(session.kind === 'group' ? 'session.kindGroup' : 'session.kindLeaders')}
              </Badge>
              {/* نشاط القادة: فرقه المدعوّة بعد نوعه */}
              {sessionBranches.map((b) => (
                <Badge key={b.id} variant="outline">
                  {branchName(b, i18n.language)}
                </Badge>
              ))}
            </>
          )}
          {/* النشاط المحصور بمجموعات: أسماؤها بعد الفرقة، فاللائحة أقصر من الفرقة
              كاملةً و القائد يعرف لِمَ */}
          {(session.groups || []).map((g) => (
            <Badge key={g.id} variant="outline">
              {g.name}
            </Badge>
          ))}
          {session.matalib.length > 0 && (
            <Badge variant="warning">
              {t('session.requirementsShort')}
              {colon(i18n.language)}
              {session.matalib.join(t('member.listSep'))}
            </Badge>
          )}
        </div>
        {session.matalib.length > 0 && (session.branch_id || session.branch_ids?.[0]) && (
          <div className="mt-3">
            <MatalibNamed branchId={session.branch_id || session.branch_ids[0]} numbers={session.matalib} />
          </div>
        )}
        {(session.leader || session.fee !== null || money?.any || evalPending || evaluation?.count > 0) && (
          // A text-sized link or button is a 20px target: on a phone each reaches 44px
          // through an invisible margin (TAP), the rows a little apart so they do not meet
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm sm:gap-y-1">
            {session.leader && (
              <div className="flex gap-1.5">
                <dt className="text-muted-foreground">{t('session.leader')}</dt>
                <dd>
                  {session.leader_id ? (
                    <Link
                      to={`/leaders/${session.leader_id}`}
                      className={cn('focus-ring rounded font-medium hover:text-primary hover:underline', TAP)}
                    >
                      {session.leader}
                    </Link>
                  ) : (
                    <span className="font-medium">{session.leader}</span>
                  )}
                </dd>
              </div>
            )}
            {session.fee !== null && (
              <div className="flex gap-1.5">
                <dt className="text-muted-foreground">{t('session.fee')}</dt>
                <dd className="font-medium tabular-nums">{fmtAmount(session.fee)}</dd>
              </div>
            )}
            {/* Won or lost, from the page's first lines: a tap opens the account */}
            {money?.any && (
              <div className="flex gap-1.5">
                <dt className="text-muted-foreground">{t(moneyTone.key)}</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => setTab('money')}
                    className={cn('focus-ring rounded font-semibold tabular-nums hover:underline', TAP, moneyTone.className)}
                  >
                    <span dir="ltr">{signed(money.result)}</span>
                  </button>
                </dd>
              </div>
            )}
            {/* The mark the قادة gave — or, for one who led it and has not rated it yet,
                the way to do it. Hidden from him until then, like on the tab. */}
            {(evalPending || (evaluation?.count > 0 && evaluation.average !== null)) && (
              <div className="flex gap-1.5">
                <dt className="text-muted-foreground">{t('session.tabEval')}</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => setTab('eval')}
                    className={cn(
                      'focus-ring rounded font-semibold tabular-nums hover:underline',
                      TAP,
                      evalPending ? 'text-primary' : scoreTone(evaluation.average).text
                    )}
                  >
                    {evalPending ? (
                      t('eval.headerPending')
                    ) : (
                      <span dir="ltr">{fmtScore(evaluation.average, i18n.language)}/5</span>
                    )}
                  </button>
                </dd>
              </div>
            )}
          </dl>
        )}
        {/* Which account created it, which one touched it last: a tap opens the history */}
        {(session.created_by || session.last_change) && (
          <button
            type="button"
            onClick={() => setTab('history')}
            // 44px tall on a phone without moving the text; each fact wraps whole —
            // «… · آخر تعديل: Admin، قبل ساعة» no longer leaves «واحدة» on a line alone
            className="focus-ring -my-3 block rounded py-3 text-start text-xs leading-relaxed text-muted-foreground transition-colors hover:text-foreground sm:-my-1 sm:py-1"
          >
            {session.created_by && (
              <span className="inline-block">
                <Trans
                  i18nKey={session.created_at ? 'history.createdBy' : 'history.createdByOnly'}
                  values={{ name: session.created_by, date: session.created_at && fmtAtDate(session.created_at) }}
                  components={{ b: <bdi className="font-medium text-foreground" /> }}
                />
              </span>
            )}
            {session.created_by && session.last_change && <span aria-hidden="true"> · </span>}
            {session.last_change && (
              <span className="inline-block">
                <Trans
                  i18nKey="history.lastChange"
                  values={{ name: session.last_change.actor, when: fmtWhen(session.last_change.at, i18n.language, t) }}
                  components={{ b: <bdi className="font-medium text-foreground" /> }}
                />
              </span>
            )}
          </button>
        )}
      </div>

      {/* ---------- بطاقات التحضير المربوطة بهذا النشاط ---------- */}
      {session.prep_cards?.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {session.prep_cards.map((c) => (
            <Link
              key={c.id}
              to={`/prep-cards/${c.id}`}
              className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary/25 bg-primary-soft px-3.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15 sm:min-h-10"
            >
              <IconClipboard className="h-3.5 w-3.5" />
              <span>
                {t('prep.cardLabel')}
                {colon(i18n.language)}
                <bdi>{c.title}</bdi>
              </span>
            </Link>
          ))}
        </div>
      )}
      {/* No fiche yet for a نشاط still ahead: one tap opens a new one already set to its
          فرقة, day and title, and tied to it */}
      {canPrep &&
        session.prep_cards?.length === 0 &&
        session.kind === 'activity' &&
        session.date >= todayISO() &&
        (session.branch_id || session.branch_ids?.[0]) && (
          <div className="flex">
            <Link
              to={`/prep-cards?${new URLSearchParams({
                new: '1',
                branch: String(session.branch_id || session.branch_ids[0]),
                date: session.date,
                title: session.title,
                session: String(session.id),
              })}`}
              className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-full border border-dashed border-primary/40 px-3.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/8 sm:min-h-10"
            >
              <IconPlus className="h-3.5 w-3.5" />
              {t('prep.prepareCard')}
            </Link>
          </div>
        )}

      {/* ---------- Présence | Finances ----------
          Not sticky: the roster's search bar sticks under the app bar, at the same
          place, and would slide under the row */}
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

      <div
        className="space-y-4"
        id="session-panel"
        role="tabpanel"
        aria-labelledby={`session-tab-${tab}`}
      >
      {tab === 'attendance' && (
      <>
      {/* ---------- نشاط عام للفوج: عدد الحضور لكل فرقة ---------- */}
      {session.kind === 'group' && (
        <GroupCountsCard
          session={session}
          editable={editable}
          onSaved={() => reload({ quiet: true })}
        />
      )}

      {/* ---------- Validation de la présence, liste à jour ---------- */}
      {(session.kind === 'activity' || isLeadersSession) && (
        <AttendanceLockCard
          session={session}
          editable={editable}
          counts={lockCounts}
          onFinalized={onFinalized}
          onSynced={() => reload({ quiet: true })}
        />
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

      {/* ---------- Attendance progress + bulk action ---------- */}
      {!isLeadersSession && !isVisit && rosterProgress}

      {/* ---------- تقدّم حضور القادة في نشاط قادة ---------- */}
      {isLeadersSession && leaderRoster.length > 0 && (
        <Card>
          <CardContent className="space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-sm font-medium tabular-nums">
                  {t('session.marked', { marked: leaderMarked, total: leaderRoster.length })}
                </span>
                {/* With invited فرق, the roster's header below carries it: one live region, not two */}
                {statusEditable && totalRoster === 0 && saveState}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {leaderCounts.present > 0 && (
                  <Badge variant="success">
                    {t('session.tallyPresent')} <span className="tabular-nums">{leaderCounts.present}</span>
                  </Badge>
                )}
                {leaderCounts.absent > 0 && (
                  <Badge variant="destructive">
                    {t('session.tallyAbsent')} <span className="tabular-nums">{leaderCounts.absent}</span>
                  </Badge>
                )}
              </div>
            </div>
            <ProgressBar
              value={leaderRoster.length ? Math.round((leaderMarked / leaderRoster.length) * 100) : 0}
              label={t('session.attendance')}
            />
            {statusEditable && leaderMarked < leaderRoster.length && (
              <Button
                variant="outline"
                size="sm"
                loading={bulkBusy}
                onClick={markAllLeadersPresent}
                className="w-full sm:w-auto"
              >
                <IconCheckAll />
                {t('session.markRestPresent', { count: leaderRoster.length - leaderMarked })}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* ---------- Animateurs / حضور القادة ---------- */}
      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t(isLeadersSession ? 'session.leadersAttendance' : 'session.animators')}</CardTitle>
          {!isLeadersSession && editable && availableHelpers.length > 0 && (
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
                    {/* في نشاط القادة الكل حاضرون بصفتهم قادة: لا معنى لشارة «مساعد» */}
                    {(!isLeadersSession || a.role === 'main') && (
                      <div className="mt-0.5">
                        <Badge variant={a.role === 'main' ? 'default' : 'secondary'}>
                          {t(a.role === 'main' ? 'session.mainAnimator' : 'session.helper')}
                        </Badge>
                      </div>
                    )}
                  </div>
                  <div className="flex w-full items-center gap-1.5 sm:w-auto sm:shrink-0">
                    {(isLeadersSession ? statusEditable : editable) ? (
                      <>
                        <SegmentedControl
                          className="w-full sm:w-auto sm:[&>button]:whitespace-nowrap"
                          label={memberName(a)}
                          value={a.status}
                          onChange={(v) => markAnimator(a.leader_id, v)}
                          options={ANIMATOR_STATUSES.map((s) => ({ ...s, label: t(s.key) }))}
                        />
                        {!isLeadersSession &&
                          (a.role === 'helper' ? (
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
                          ))}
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

      {/* ---------- الضيوف ---------- */}
      {/* نشاط القادة: من خارج البرنامج. نشاط الفرقة: طفل حضر و لم يُسجَّل بعد — البطاقة
          لمن يضع الحضور، أو إن كان فيها اسم */}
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
        />
      )}

      {isLeadersSession && rosterProgress}

      {/* ---------- Roster ---------- */}
      {/* نشاط قادة lists only the عناصر of its invited فرق (présence of the قادة is on
          the animators card above), and a نشاط عام للفوج counts its حضور instead of
          listing names */}
      {session.kind !== 'group' && !isVisit && (!isLeadersSession || totalRoster > 0) && (
      <Card>
        {/* الترويسة تلتصق أثناء التمرير: لائحة من ستين عنصرًا تدفع البحث خارج الشاشة،
            فيعود القائد للأعلى ليكتب اسمًا. الإزاحة هي ارتفاع شريط الهاتف
            مع حافة الشاشة (safe-t)، و lg:top-0 على الشاشات التي لا شريط فيها */}
        <CardHeader className="sticky top-[calc(var(--header-h)+env(safe-area-inset-top,0px))] z-10 gap-3 rounded-t-2xl border-b border-border bg-card pb-3 sm:flex-row sm:items-center sm:justify-between sm:pb-3 lg:top-0">
          {/* The header stays in view while the list scrolls: how far the pointage is and
              whether the last taps reached the server ride along with it */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <CardTitle>
              {t(
                session.kind === 'visit'
                  ? 'session.visitedMembers'
                  : isLeadersSession
                    ? 'session.invitedRoster'
                    : 'session.roster'
              )}
            </CardTitle>
            {!isVisit && totalRoster > 0 && (
              <span className="text-sm font-medium tabular-nums text-muted-foreground">
                {t('session.marked', { marked, total: totalRoster })}
              </span>
            )}
            {editable && !isVisit && saveState}
          </div>
          {/* البحث بالاسم دائمًا، ثم الفلاتر: بالفرقة إن تعدّدت، و بالمجموعة الفرعية إن وُجدت.
              On a phone the filters share rows two by two: stacked one per line, this
              sticky header covered a third of the screen */}
          {totalRoster > 0 && (
            <div className="flex flex-wrap gap-2 sm:items-center">
              <SearchInput
                value={rosterQuery}
                onChange={setRosterQuery}
                autoFocusHotkey={false}
                placeholder={t('session.searchMember')}
                className="basis-full sm:w-72 sm:flex-none sm:basis-auto"
              />
              {rosterBranchIds.length > 1 && (
                <Select
                  className="max-sm:min-w-0 max-sm:flex-1 max-sm:basis-32 sm:w-auto"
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
                  className="max-sm:min-w-0 max-sm:flex-1 max-sm:basis-32 sm:w-auto"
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
              {/* A زيارة lists who was visited, not marks: nothing to narrow there */}
              {session.kind !== 'visit' && statusOptions.length > 0 && (
                <Select
                  className="max-sm:min-w-0 max-sm:flex-1 max-sm:basis-32 sm:w-auto"
                  value={rosterStatus}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label={t('member.status')}
                >
                  <option value="">{t('member.allStatuses')}</option>
                  {statusOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {`${o.label} · ${o.count}`}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0 pb-2 sm:p-0 sm:pb-2">
          {totalRoster === 0 ? (
            <EmptyState icon={<IconUsers className="h-6 w-6" />} title={t('session.emptyRoster')} />
          ) : visibleRoster === 0 ? (
            <EmptyState icon={<IconSearch className="h-6 w-6" />} title={t('common.noResults')} />
          ) : splitRoster ? (
            // نشاط مشترك: قسم لكل فرقة، يملأه قائدها أو مساعده — لا شخص واحد للجميع.
            // الفلاتر تقصر الفرق المعروضة و العناصر داخل كل قسم على المطابق وحده.
            branchIdsToShow
              .map((bid) => {
              const rows = session.roster.filter((m) => m.branch_id === bid && matchFilters(m));
              if (rows.length === 0) return null;
              const left = rows.filter((m) => !m.status || m.status === 'absent').length;
              const rowsUntouched = rows.filter((m) => !m.status).length;
              const rowsCollected = rows.reduce((n, m) => n + (m.paid || 0), 0);
              const b = branchList.find((x) => x.id === bid);
              return (
                <section key={bid}>
                  <div className="flex flex-wrap items-center gap-2 border-y border-border bg-muted/30 px-4 py-2 sm:px-5">
                    <span className="text-sm font-semibold">{branchName(b, i18n.language)}</span>
                    <Badge variant={left === 0 ? 'success' : 'outline'}>
                      {t('session.marked', { marked: rows.length - left, total: rows.length })}
                    </Badge>
                    {/* حصيلة اشتراكات هذه الفرقة وحدها — كل قائد يرى جمع لائحته */}
                    {canSeeFees && rowsCollected > 0 && (
                      <Badge variant="success">
                        <IconCoins className="h-3 w-3" />
                        {fmtAmount(rowsCollected)}
                      </Badge>
                    )}
                    <span className="grow" />
                    {statusEditable && left > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={bulkBusy}
                        onClick={() => markAllPresent((m) => m.branch_id === bid && matchFilters(m))}
                      >
                        <IconCheckAll />
                        {t('session.markRestPresent', { count: left })}
                      </Button>
                    )}
                    {statusEditable && rowsUntouched > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={bulkBusy}
                        onClick={() => markAllAbsent((m) => m.branch_id === bid && matchFilters(m))}
                      >
                        {t('session.markRestAbsent', { count: rowsUntouched })}
                      </Button>
                    )}
                  </div>
                  <ul className="divide-y divide-border">
                    {rows.map((m) => (
                      <RosterRow
                        key={m.id}
                        m={m}
                        editable={statusEditable}
                        mark={mark}
                        t={t}
                        canSeeFees={canSeeFees}
                        payEditable={payEditable}
                        fee={session.fee}
                        setPaid={setPaid}
                        duesMonth={duesMeta?.month}
                        duesEditable={!!duesMeta?.can_edit}
                        onDues={setDuesFor}
                        threshold={threshold}
                        reasonEditable={editable && session.kind === 'activity'}
                        setReason={setReason}
                      />
                    ))}
                  </ul>
                </section>
              );
            })
          ) : (
            <ul className="divide-y divide-border">
              {session.roster.filter(matchFilters).map((m) => (
                <RosterRow
                  key={m.id}
                  m={m}
                  editable={statusEditable}
                  mark={mark}
                  t={t}
                  canSeeFees={canSeeFees}
                  payEditable={payEditable}
                  fee={session.fee}
                  setPaid={setPaid}
                  duesMonth={duesMeta?.month}
                  duesEditable={!!duesMeta?.can_edit}
                  onDues={setDuesFor}
                  threshold={threshold}
                  reasonEditable={editable && session.kind === 'activity'}
                  setReason={setReason}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      )}

      {/* A list long enough to push the card above off screen gets its «validate» here too */}
      {(session.kind === 'activity' || isLeadersSession) && totalRoster + leaderRoster.length > 8 && (
        <AttendanceLockCard
          compact
          session={session}
          editable={editable}
          counts={lockCounts}
          onFinalized={onFinalized}
          onSynced={() => reload({ quiet: true })}
        />
      )}

      </>
      )}

      {/* ---------- مالية النشاط: الحصيلة، ثم ما اشتُري له و ما أُعطي فيه ---------- */}
      {tab === 'money' && (
        <>
          <SessionMoneyFigures session={session} money={money} />
          {/* Spent first: buying for the نشاط is what is written here most */}
          <SessionExpenses session={session} onChange={(expenses) => touched({ expenses })} />
          <SessionDonations session={session} onChange={(donations) => touched({ donations })} />
        </>
      )}

      {/* ---------- تقييم القادة للنشاط ---------- */}
      {tab === 'eval' && (
        <SessionEvaluation
          session={session}
          onChange={(summary) => touched({ evaluation: summary })}
        />
      )}

      {tab === 'files' && (
        <AttachedFiles
          base={`/sessions/${session.id}`}
          files={session.files}
          editable={canFiles}
          onChange={(files) => touched({ files })}
        />
      )}
      {tab === 'history' && <SessionHistory session={session} />}
      </div>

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

/**
 * سطر عنصر في لائحة الحضور: الاسم، تنبيه الغيابات المتتالية و الاشتراك المتأخّر، خانة
 * اشتراك النشاط و الاشتراك الشهري، و أزرار الحالة.
 */
function RosterRow({ m, editable, mark, t, canSeeFees, payEditable, fee, setPaid, duesMonth, duesEditable, onDues, threshold = 3, reasonEditable = false, setReason }) {
  const late = m.dues?.late.length || 0;
  // Motif d'absence (A2) : pour un absent ou un excusé seulement
  const away = m.status === 'absent' || m.status === 'excused';
  return (
    <li className={cnRow(m.status)}>
      <Avatar photo={m.photo} name={avatarName(m)} />
      <div className="min-w-32 flex-1 [overflow-wrap:anywhere]">
        <Link
          to={`/members/${m.id}`}
          className="focus-ring rounded font-medium hover:text-primary hover:underline"
        >
          {memberName(m)}
        </Link>
        {(m.consecutive_absences >= threshold || late > 0) && (
          <div className="mt-0.5 flex flex-wrap gap-1">
            {m.consecutive_absences >= threshold && (
              <Badge variant="destructive">
                <IconAlert className="h-3 w-3" />
                {t('member.consecutiveAbsences', { count: m.consecutive_absences })}
              </Badge>
            )}
            {late > 0 && (
              <Badge variant="warning">
                <IconCalendar className="h-3 w-3" />
                {t('session.duesLate', { count: late })}
              </Badge>
            )}
          </div>
        )}
        {away &&
          (reasonEditable ? (
            <div className="mt-1 w-40 max-w-full">
              <Select
                className="h-11 text-xs sm:h-8"
                aria-label={`${t('followup.reasonLabel')} — ${memberName(m)}`}
                value={m.reason || ''}
                onChange={(e) => setReason(m.id, e.target.value || null)}
              >
                <option value="">{t('followup.reasonNone')}</option>
                {ABSENCE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {t(`followup.reason.${r}`)}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            m.reason && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t('followup.reasonShown', { reason: t(`followup.reason.${m.reason}`) })}
              </p>
            )
          ))}
      </div>
      {/* خانة الاشتراك بجانب الاسم — تبقى على سطر الاسم في الهاتف، فلا يطول السطر */}
      {canSeeFees && (
        <div className="shrink-0">
          {payEditable ? (
            <PaidCell m={m} fee={fee} t={t} onSave={(v) => setPaid(m.id, v)} />
          ) : m.paid !== null && m.paid !== undefined ? (
            <Badge variant="success">
              <IconCoins className="h-3 w-3" />
              {fmtAmount(m.paid)}
            </Badge>
          ) : m.status === 'present' && fee > 0 ? (
            <Badge variant="outline">{t('session.notPaid')}</Badge>
          ) : null}
        </div>
      )}
      {/* الاشتراك الشهري: بعد خانة النشاط من sm، و في الهاتف آخر سطر الحضور — سطر الاسم
          لا يتّسع لـ«لم يدفع» و للخانتين معًا. On a phone wide enough, its slot is as
          wide as its widest chip (a part paid, «1 000»): every row's présence control
          is then the same width, its three choices one under the other down the list */}
      {m.dues && (
        <div className="flex shrink-0 justify-end max-sm:order-last min-[380px]:max-sm:min-w-19">
          <DuesChip m={m} month={duesMonth} editable={duesEditable} onOpen={() => onDues(m.id)} />
        </div>
      )}
      {/* Natural width and one-line labels from sm up: squeezed, «غائب بعذر» wrapped
          onto two lines. Phones give it the line below the name — all of it, or all
          but the dues button — where wrapping is the fallback */}
      <div className="min-w-56 flex-1 sm:min-w-0 sm:flex-none sm:shrink-0">
        {editable ? (
          <SegmentedControl
            className="w-full sm:w-auto sm:[&>button]:whitespace-nowrap"
            label={memberName(m)}
            value={m.status}
            onChange={(v) => mark(m.id, v)}
            options={MEMBER_STATUSES.map((s) => ({ ...s, label: t(s.key) }))}
          />
        ) : (
          <StatusBadge status={m.status} t={t} />
        )}
      </div>
    </li>
  );
}

/**
 * خانة الاشتراك: زرّ يعرض المبلغ المدفوع، و ضغطه يفتح حقل رقم لتعديله.
 *
 * الضغطة الأولى تملأ الحقل بأجرة النشاط (sessions.fee) فالأغلب يدفعها كاملة و لا
 * يبقى إلا التأكيد؛ و من دفع مبلغًا آخر يكتبه. إفراغ الحقل يعيده «لم يدفع».
 */
function PaidCell({ m, fee, t, onSave }) {
  const paid = m.paid !== null && m.paid !== undefined;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  // الهروب (Escape) يغلق الحقل بلا حفظ — و إغلاقه يطلق blur، فيُتخطّى مرّة واحدة
  const skipCommit = useRef(false);

  function open() {
    setValue(paid ? String(m.paid) : fee !== null && fee !== undefined ? String(fee) : '');
    setEditing(true);
  }

  function commit() {
    setEditing(false);
    const raw = value.trim();
    const next = raw === '' ? null : Number(raw);
    // رقم غير صالح: يُترك المبلغ كما كان بدل كتابة NaN
    if (raw !== '' && (!Number.isFinite(next) || next < 0)) return;
    if ((paid ? m.paid : null) === next) return;
    onSave(next);
  }

  if (editing)
    return (
      <AmountInput
        autoFocus
        className="h-11 w-28 text-center sm:h-9"
        aria-label={t('session.subscriptionOf', { name: memberName(m) })}
        placeholder={t('session.notPaid')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          if (skipCommit.current) {
            skipCommit.current = false;
            return;
          }
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            skipCommit.current = true;
            setEditing(false);
          }
        }}
      />
    );

  // Nothing paid by someone not marked present, or on a free نشاط: still recordable,
  // but a bare coin rather than forty «Non payé» buttons down the list
  if (!paid && (m.status !== 'present' || !(fee > 0)))
    return (
      <Button
        variant="ghost"
        size="icon"
        onClick={open}
        className="text-muted-foreground"
        aria-label={t('session.subscriptionOf', { name: memberName(m) })}
        title={t('session.notPaid')}
      >
        <IconCoins className="h-4 w-4" />
      </Button>
    );

  return (
    <Button
      variant={paid ? 'secondary' : 'outline'}
      size="sm"
      onClick={open}
      className={paid ? 'gap-1.5 tabular-nums text-success' : 'gap-1.5 text-muted-foreground'}
      aria-label={t('session.subscriptionOf', { name: memberName(m) })}
    >
      <IconCoins className="h-3.5 w-3.5" />
      {paid ? fmtAmount(m.paid) : t('session.notPaid')}
    </Button>
  );
}

/* Unmarked children keep a faint highlight so the leader can see what's left. */
function cnRow(status) {
  return [
    'flex flex-wrap items-center gap-3 px-4 py-3 transition-colors sm:px-5',
    status ? '' : 'bg-warning/5',
  ]
    .filter(Boolean)
    .join(' ');
}
