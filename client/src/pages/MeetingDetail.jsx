import { displayError } from '../lib/errors';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, leaderFits } from '../api';
import { useAuth, usePerms } from '../auth';
import { useBack, useFetch } from '../hooks';
import { useSection } from '../section';
import {
  DECISION_STATUSES,
  attendanceCounts,
  attendeesByStatus,
  decisionCounts,
  fmtLongDate,
  gendered,
  LEGACY_MEETING_KINDS,
  meetingScope,
  meetingShareText,
  shareText,
  timeRange,
  userText,
} from '../lib/meetings';
import { avatarName, branchName, fmtDate, memberName } from '../utils';
import { personMatches } from '../lib/nameSearch';
import DatePicker from '../components/DatePicker';
import ExportPdfButton from '../components/ExportPdfButton';
import MeetingFormDialog, { ERRORS, PersonField, personBody } from '../components/MeetingForm';
import { DecisionCheck, DecisionMeta, attendanceLine } from '../components/MeetingParts';
import SearchInput from '../components/SearchInput';
import {
  AddLine,
  Avatar,
  Button,
  Card,
  CardHeader,
  CardTitle,
  cn,
  DetailHeader,
  DetailSheet,
  Dialog,
  EmptyState,
  ENTRY_LINE,
  ENTRY_TAP,
  ErrorState,
  HeaderAction,
  IconTile,
  Input,
  ITEM_LINE,
  Label,
  MetaParts,
  SegmentedControl,
  Sep,
  Skeleton,
  SkeletonPage,
  Textarea,
  useConfirm,
  useToast,
  IconArrow,
  IconBack,
  IconCalendar,
  IconCheckAll,
  IconInbox,
  IconMessages,
  IconPencil,
  IconPlus,
  IconWhatsApp,
  IconTrash,
  IconUserCheck,
  IconX,
} from '../components/ui';

// created_at / updated_at are UTC "YYYY-MM-DD HH:MM:SS" — show the local date
const stampDate = (v) => (v ? fmtDate(v.slice(0, 10)) : '');

const STATUSES = [
  { value: 'present', key: 'session.present', tone: 'primary' },
  { value: 'absent', key: 'session.absent', tone: 'destructive-soft' },
  { value: 'excused', key: 'session.excused', tone: 'warning-soft' },
];

// Under the faces of who came, by name only, in the order the minutes list them
const OTHERS = [
  { key: 'excused', label: 'meeting.groupExcused' },
  { key: 'absent', label: 'meeting.groupAbsent' },
  { key: 'guests', label: 'meeting.groupGuests' },
];

// What the secretary wrote, in its own direction: an Arabic paragraph runs right to left on the
// French page too, but no wider than its text, so a short one stays under its title
const WRITTEN = 'w-fit max-w-prose whitespace-pre-wrap text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]';

/** The next meeting, on the closing card: its day, and under it what can be done about it */
function NextDate({ iso, lng, children }) {
  return (
    <>
      <IconTile>
        <IconCalendar />
      </IconTile>
      <span className="min-w-0 flex-1">
        <span className="block font-medium leading-snug">{fmtLongDate(iso, lng)}</span>
        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{children}</span>
      </span>
    </>
  );
}

// The points, the decisions and the line that adds one share their column of text
const WRITTEN_LINES = '[--line-start:4.375rem] sm:[--line-start:4.625rem]';

/* ============================================================
   الحضور
   ============================================================ */

function AttendanceCard({ m, t, upcoming, canEdit, onEdit, className }) {
  const groups = attendeesByStatus(m.attendees);
  const taken = m.attendees.length > 0;
  return (
    <Card className={className}>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <CardTitle>{t('meeting.attendance')}</CardTitle>
          <p className="mt-0.5 text-[0.8125rem] leading-snug tabular-nums text-muted-foreground">
            {taken ? (
              <MetaParts parts={attendanceLine(attendanceCounts(m.attendees), t, m.section)} />
            ) : (
              t('meeting.attendanceEmpty')
            )}
          </p>
        </div>
        {canEdit &&
          (taken ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={onEdit}
              aria-label={t('meeting.editAttendance')}
              title={t('meeting.editAttendance')}
              className="-my-2 -me-2.5 shrink-0 text-muted-foreground"
            >
              <IconPencil />
            </Button>
          ) : (
            // Before the day there is nobody to mark yet: the button waits in white
            <Button size="sm" variant={upcoming ? 'outline' : 'default'} onClick={onEdit} className="max-sm:w-full">
              <IconUserCheck />
              {t('meeting.takeAttendance')}
            </Button>
          ))}
      </CardHeader>
      {groups.present.length > 0 && (
        <ul
          aria-label={gendered(t, 'meeting.groupPresent', m.section)}
          className="no-scrollbar relative flex overflow-x-auto px-2.5 pb-3 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] sm:overflow-visible sm:px-3.5"
        >
          {groups.present.map((a) => (
            <li key={a.id} className="flex w-21 shrink-0 flex-col items-center gap-1.5 px-1 py-1.5 text-center sm:w-auto">
              <Avatar photo={a.photo} name={a.first_name ? avatarName(a) : a.name} className="size-13" />
              <bdi className="block w-full text-[0.8125rem] font-medium leading-snug [overflow-wrap:anywhere]">{a.name}</bdi>
            </li>
          ))}
        </ul>
      )}
      {OTHERS.some((g) => groups[g.key].length > 0) && (
        <dl className="space-y-1.5 px-4 pb-4 text-[0.9375rem] leading-relaxed sm:px-5 sm:pb-5 sm:text-sm sm:leading-relaxed">
          {OTHERS.filter((g) => groups[g.key].length > 0).map((g) => (
            <div key={g.key}>
              <dt className="inline text-muted-foreground">{gendered(t, g.label, m.section)}</dt>{' '}
              <dd className="inline">
                {groups[g.key].map((a, i) => (
                  <Fragment key={a.id}>
                    {i > 0 && t('member.listSep')}
                    <bdi className={a.name.length <= 24 ? 'whitespace-nowrap' : undefined}>{a.name}</bdi>
                  </Fragment>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

/**
 * Roll call of the meeting: every قائد of its قسم with three states, and none for who was
 * not called to it — tapping the lit state again takes him off. Archived قادة show only
 * when they are already on the minutes. Guests are names, present by being there.
 */
function AttendanceDialog({ m, open, onClose, onSaved, leaders, leadersState, t }) {
  // The list of قادة still on its way, or failed: «no leaders» would be a false answer
  const leadersPending = !!leadersState?.loading && !leadersState?.data;
  const leadersFailed = !!leadersState?.error && !leadersState?.data;
  const toast = useToast();
  const [marks, setMarks] = useState({});
  const [guests, setGuests] = useState([]);
  const [guestName, setGuestName] = useState('');
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  // اجتماع فرقة: قادتها في التشكيلة أولًا (m.branch_leader_ids)، و قادة القسم كلهم بطلب
  const [showAll, setShowAll] = useState(false);
  const { i18n } = useTranslation();

  useEffect(() => {
    if (!open) return;
    setShowAll(false);
    const next = {};
    for (const a of m.attendees) if (!a.guest && a.leader_id) next[a.leader_id] = a.status;
    setMarks(next);
    setGuests(m.attendees.filter((a) => a.guest).map((a) => a.name));
    setGuestName('');
    setQ('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const sectionPool = leaders.filter((l) => leaderFits(l, m.section) && (l.status === 'active' || marks[l.id]));
  const ownIds = new Set(m.branch_leader_ids || []);
  // Narrowed only when it leaves someone out — a قائد already marked always stays
  const narrowed = ownIds.size > 0 && sectionPool.some((l) => !ownIds.has(l.id) && !marks[l.id]);
  const pool = narrowed && !showAll ? sectionPool.filter((l) => ownIds.has(l.id) || marks[l.id]) : sectionPool;
  const shown = q.trim() ? pool.filter((l) => personMatches(q, l)) : pool;
  const c = { present: 0, absent: 0, excused: 0, guests: guests.length };
  for (const s of Object.values(marks)) c[s]++;

  const mark = (id, v) => setMarks((prev) => ({ ...prev, [id]: prev[id] === v ? undefined : v }));
  const allPresent = () =>
    setMarks((prev) => ({ ...prev, ...Object.fromEntries(shown.map((l) => [l.id, 'present'])) }));

  function addGuest(e) {
    e.preventDefault();
    const name = guestName.trim();
    if (!name) return;
    setGuests((g) => [...g, name]);
    setGuestName('');
  }

  async function save() {
    setSaving(true);
    try {
      const body = {
        leaders: Object.entries(marks)
          .filter(([, s]) => s)
          .map(([id, status]) => ({ leader_id: Number(id), status })),
        guests,
      };
      onSaved(await api.put(`/meetings/${m.id}/attendance`, body));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('meeting.attendance')}
      description={t('meeting.attendanceHint')}
      size="lg"
      autoFocus={false}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <p className="text-[0.8125rem] leading-snug tabular-nums text-muted-foreground">
            <MetaParts parts={attendanceLine(c, t, m.section)} />
          </p>
          <div className="ms-auto grid grid-cols-2 gap-2 max-sm:w-full sm:flex">
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={saving} disabled={leadersPending || leadersFailed}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {pool.length > 8 && <SearchInput value={q} onChange={setQ} placeholder={t('session.searchLeader')} autoFocusHotkey={false} />}
          <Button variant="outline" size="sm" onClick={allPresent} disabled={!shown.length} className="sm:ms-auto">
            <IconCheckAll />
            {t('meeting.allPresent')}
          </Button>
        </div>

        {narrowed && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="text-[0.8125rem] text-muted-foreground">
              {showAll
                ? null
                : t('meeting.branchLeadersOnly', { branches: meetingScope(m, i18n.language, t) })}
            </span>
            {/* A text-like action that keeps the 44px target on a phone */}
            <Button variant="ghost" size="sm" className="-mx-2 px-2 text-primary" onClick={() => setShowAll((v) => !v)}>
              {showAll ? t('meeting.showBranchLeaders') : t('meeting.showAllLeaders')}
            </Button>
          </div>
        )}

        {leadersFailed ? (
          <ErrorState message={t('error.loadFailed')} onRetry={leadersState.reload} retryLabel={t('error.retry')} />
        ) : leadersPending ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-12 rounded-xl" />
            <Skeleton className="h-12 rounded-xl" />
            <Skeleton className="h-12 rounded-xl" />
          </div>
        ) : pool.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('meeting.noLeaders')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                {/* The face lights up when its قائد is here, as on the call of a نشاط */}
                <Avatar
                  photo={l.photo}
                  name={`${l.first_name} ${l.last_name}`}
                  className={cn(
                    'transition-[background-color,color,filter] duration-200',
                    marks[l.id] !== 'present' && (l.photo ? 'opacity-70 grayscale' : 'bg-field text-muted-foreground')
                  )}
                />
                <span className="min-w-32 flex-1 text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                  <bdi>{memberName(l)}</bdi>
                </span>
                <SegmentedControl
                  size="sm"
                  className="w-full sm:w-auto sm:[&>button]:whitespace-nowrap"
                  label={memberName(l)}
                  value={marks[l.id] || ''}
                  onChange={(v) => mark(l.id, v)}
                  options={STATUSES.map((s) => ({ ...s, label: t(s.key) }))}
                />
              </li>
            ))}
          </ul>
        )}

        <div className="space-y-2">
          <Label htmlFor="mt_guest">{t('meeting.guests')}</Label>
          <form onSubmit={addGuest} className="flex gap-2">
            <Input
              id="mt_guest"
              autoComplete="off"
              maxLength={120}
              placeholder={t('meeting.guestPlaceholder')}
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={!guestName.trim()}>
              <IconPlus />
              {t('meeting.addGuest')}
            </Button>
          </form>
          {guests.length > 0 && (
            <ul className="divide-y divide-border">
              {guests.map((g, i) => (
                <li key={`${g}-${i}`} className="flex min-h-13 items-center gap-2 py-1">
                  <span className="min-w-0 flex-1 text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                    <bdi>{g}</bdi>
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="-me-2 shrink-0 text-muted-foreground"
                    aria-label={`${t('common.delete')} — ${g}`}
                    onClick={() => setGuests((list) => list.filter((_, j) => j !== i))}
                  >
                    <IconX />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/* ============================================================
   جدول الأعمال
   ============================================================ */

function AgendaCard({ m, t, canEdit, onAdd, onEdit }) {
  return (
    <Card className="overflow-hidden pb-2">
      <CardHeader className="pb-1.5 sm:pb-1.5">
        <CardTitle>
          {t('meeting.agenda')}
          {m.items.length > 0 && <span className="ms-2 font-normal tabular-nums text-muted-foreground">{m.items.length}</span>}
        </CardTitle>
      </CardHeader>
      {m.items.length === 0 && <p className="px-4 pb-2 text-sm text-muted-foreground sm:px-5">{t('meeting.agendaEmpty')}</p>}
      <ol className={WRITTEN_LINES}>
        {m.items.map((it, i) => (
          <li
            key={it.id}
            className={cn(
              ITEM_LINE,
              'flex items-start gap-3 px-4 py-3 sm:px-5',
              canEdit && !it.discussion && 'transition-colors hover:bg-accent/40'
            )}
          >
            <span
              aria-hidden="true"
              className="w-10.5 shrink-0 text-center text-[1.0625rem] leading-snug font-semibold tabular-nums text-muted-foreground sm:text-[0.9375rem]"
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              {/* The pencil keeps its 44px but not the row's height (-my): what was said sits
                  right under its point. Its column (-me) is the decisions' pencils' column. */}
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                  <span className="sr-only">{i + 1}. </span>
                  <bdi>{userText(it.title)}</bdi>
                </h3>
                {canEdit &&
                  (it.discussion ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => onEdit(it)}
                      aria-label={`${t('common.edit')} — ${it.title}`}
                      className="-my-2.5 -me-2.5 shrink-0 text-muted-foreground sm:-my-1.5 sm:-me-1.5"
                    >
                      <IconPencil />
                    </Button>
                  ) : (
                    <IconPencil className="me-1 mt-1 shrink-0 text-muted-foreground sm:me-0.5 sm:mt-0.5" />
                  ))}
              </div>
              {it.discussion ? (
                <p dir="auto" className={cn(WRITTEN, 'mt-1.5')}>
                  {userText(it.discussion)}
                </p>
              ) : canEdit ? (
                // The whole line writes the note: in the meeting, a thumb does not aim
                <button
                  type="button"
                  onClick={() => onEdit(it)}
                  aria-label={`${t('meeting.writeDiscussion')} — ${it.title}`}
                  className="focus-ring mt-0.5 block cursor-pointer rounded text-start text-[0.8125rem] leading-snug text-muted-foreground after:absolute after:inset-0 after:content-[''] hover:text-primary"
                >
                  {t('meeting.writeDiscussion')}
                </button>
              ) : (
                <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">{t('meeting.noDiscussion')}</p>
              )}
            </div>
          </li>
        ))}
        {canEdit && <AddLine onClick={onAdd}>{t('meeting.addItem')}</AddLine>}
      </ol>
    </Card>
  );
}

function ItemDialog({ m, item, open, onClose, onSaved, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState({ title: '', discussion: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const discussionRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setForm({ title: item?.title || '', discussion: item?.discussion || '' });
    setError(null);
    // A point that has its title: the cursor goes where the writing is
    if (!item) return undefined;
    const id = setTimeout(() => discussionRef.current?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(id);
  }, [open, item]);

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = { title: form.title, discussion: form.discussion || null };
      const res = item
        ? await api.put(`/meetings/${m.id}/items/${item.id}`, body)
        : await api.post(`/meetings/${m.id}/items`, body);
      onSaved(res, item ? 'meeting.itemSaved' : 'meeting.itemAdded');
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: t('meeting.removeItem'),
        message: t('meeting.removeItemConfirm', { title: item.title }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/meetings/${m.id}/items/${item.id}`), 'meeting.itemRemoved');
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  const number = item ? m.items.findIndex((x) => x.id === item.id) + 1 : m.items.length + 1;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('meeting.itemTitle', { n: number })}
      size="lg"
      autoFocus={!item}
      footer={
        <div className="space-y-2">
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            {item && (
              <Button variant="destructive-ghost" onClick={remove} aria-label={t('meeting.removeItem')} className="-ms-2 max-sm:px-3">
                <IconTrash />
                <span className="max-sm:sr-only">{t('common.delete')}</span>
              </Button>
            )}
            <div className="ms-auto grid grid-cols-2 gap-2 max-sm:flex-1 sm:flex">
              <Button variant="outline" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form="meeting-item-form" loading={saving}>
                {t('common.save')}
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <form id="meeting-item-form" onSubmit={save} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="it_title">{t('meeting.itemName')}</Label>
          <Input
            id="it_title"
            required
            maxLength={200}
            autoComplete="off"
            placeholder={t('meeting.itemPlaceholder')}
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="it_discussion">{t('meeting.discussion')}</Label>
          <Textarea
            ref={discussionRef}
            id="it_discussion"
            dir="auto"
            rows={8}
            maxLength={20000}
            placeholder={t('meeting.discussionPlaceholder')}
            value={form.discussion}
            onChange={(e) => setForm((f) => ({ ...f, discussion: e.target.value }))}
          />
          <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('meeting.discussionHint')}</p>
        </div>
      </form>
    </Dialog>
  );
}

/* ============================================================
   القرارات
   ============================================================ */

/**
 * One decision of the minutes: its tick, what was decided, who carries it out and by
 * when. `number`: its place in this meeting's list; `from`: the earlier meeting it
 * comes from, on the follow-up card. Writers get the pencil, on this meeting's own; the
 * tick is the follow-up's (meetings.followup), which may be granted alone — and the
 * قائد's own on a تكليف handed to him. canFollow(d) says which.
 */
function DecisionItem({ d, t, today, number, canEdit, canFollow, busy, onToggle, onEdit }) {
  return (
    // Tick, first line and pencil share one centre line: 22px down on a phone (44px
    // targets), 18px on a pointer screen
    <li className={cn(ITEM_LINE, 'flex items-start gap-3 px-4 py-1 sm:px-5')}>
      <span className="-mx-px flex w-11 shrink-0 justify-center sm:mx-0 sm:w-10.5">
        <DecisionCheck
          status={d.status}
          busy={busy}
          onToggle={canFollow(d) ? () => onToggle(d) : null}
          label={t(d.status === 'done' ? 'meeting.markOpen' : 'meeting.markDone', { text: d.text })}
        />
      </span>
      <div className="min-w-0 flex-1 pt-2.5 pb-2 sm:pt-2">
        <p
          className={cn(
            'text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]',
            d.status !== 'open' && 'text-muted-foreground'
          )}
        >
          {number && <span className="me-1.5 tabular-nums text-muted-foreground">{number}.</span>}
          <bdi className={cn(d.status === 'dropped' && 'line-through')}>{userText(d.text)}</bdi>
        </p>
        <DecisionMeta d={d} t={t} today={today} />
      </div>
      {canEdit && onEdit && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => onEdit(d)}
          aria-label={`${t('common.edit')} — ${d.text}`}
          className="-me-2.5 shrink-0 text-muted-foreground sm:-me-1.5"
        >
          <IconPencil />
        </Button>
      )}
    </li>
  );
}

/**
 * «متابعة تكاليف الجلسة الماضية»: what earlier meetings of the same فوج or فرقة decided and
 * is still to do, with what got done since the last one — ticked off here, in the meeting.
 */
function FollowupsCard({ m, t, today, canFollow, busy, onToggle }) {
  if (!m.followups.length) return null;
  const left = m.followups.filter((d) => d.status === 'open').length;
  // Sent oldest meeting first: one heading per meeting, its decisions under it
  const groups = [];
  for (const d of m.followups) {
    if (groups.at(-1)?.id !== d.meeting_id) groups.push({ id: d.meeting_id, date: d.meeting_date, title: d.meeting_title, rows: [] });
    groups.at(-1).rows.push(d);
  }
  return (
    <Card className="overflow-hidden pb-2">
      <CardHeader className="pb-1.5 sm:pb-1.5">
        <CardTitle>
          {t('meeting.followups')}
          <span className="ms-2 font-normal tabular-nums text-muted-foreground">{m.followups.length}</span>
        </CardTitle>
        <p className="text-[0.8125rem] leading-snug text-muted-foreground">
          {left ? t('meeting.followupsLeft', { count: left }) : t('meeting.followupsAllDone')}
        </p>
      </CardHeader>
      {groups.map((g) => (
        <section key={g.id} aria-label={t('meeting.fromMeeting', { date: fmtDate(g.date), title: g.title })}>
          {/* A link to that meeting: 44px to tap on a phone */}
          <Link
            to={`/meetings/${g.id}`}
            className="focus-ring mx-4 flex min-h-11 w-fit items-center rounded text-[0.8125rem] font-medium text-muted-foreground transition-colors hover:text-primary sm:mx-5 sm:min-h-8"
          >
            <span>
              <span className="tabular-nums">{fmtDate(g.date)}</span><Sep /><bdi>{userText(g.title)}</bdi>
            </span>
          </Link>
          <ul className={WRITTEN_LINES}>
            {g.rows.map((d) => (
              <DecisionItem
                key={d.id}
                d={d}
                t={t}
                today={today}
                canFollow={canFollow}
                busy={busy === d.id}
                onToggle={onToggle}
              />
            ))}
          </ul>
        </section>
      ))}
    </Card>
  );
}

function DecisionsCard({ m, t, today, canEdit, canFollow, busy, onToggle, onAdd, onEdit }) {
  const c = decisionCounts(m.decisions, today);
  return (
    <Card className="overflow-hidden pb-2">
      <CardHeader className="pb-1.5 sm:pb-1.5">
        <CardTitle>
          {t('meeting.decisions')}
          {c.total > 0 && <span className="ms-2 font-normal tabular-nums text-muted-foreground">{c.total}</span>}
        </CardTitle>
        {c.total > 0 && (
          <p className="text-[0.8125rem] leading-snug tabular-nums text-muted-foreground">
            <MetaParts
              parts={[
                c.done > 0 && t('meeting.doneCount', { count: c.done }),
                c.open > 0 && t('meeting.openCount', { count: c.open }),
                c.overdue > 0 && (
                  <span className="font-semibold text-destructive">{t('meeting.overdueCount', { count: c.overdue })}</span>
                ),
              ]}
            />
          </p>
        )}
      </CardHeader>
      {m.decisions.length === 0 && <p className="px-4 pb-2 text-sm text-muted-foreground sm:px-5">{t('meeting.decisionsEmpty')}</p>}
      <ol className={WRITTEN_LINES}>
        {m.decisions.map((d, i) => (
          <DecisionItem
            key={d.id}
            d={d}
            t={t}
            today={today}
            number={i + 1}
            canEdit={canEdit}
            canFollow={canFollow}
            busy={busy === d.id}
            onToggle={onToggle}
            onEdit={onEdit}
          />
        ))}
        {canEdit && <AddLine onClick={onAdd}>{t('meeting.addDecision')}</AddLine>}
      </ol>
    </Card>
  );
}

function DecisionDialog({ m, decision, open, onClose, onSaved, leaders, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const blank = { text: '', owner: { id: null, name: '' }, due_date: '', status: 'open' };
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      decision
        ? {
            text: decision.text,
            owner: { id: decision.leader_id, name: decision.owner || '' },
            due_date: decision.due_date || '',
            status: decision.status,
          }
        : blank
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, decision]);

  const pool = leaders.filter((l) => leaderFits(l, m.section) && (l.status === 'active' || l.id === decision?.leader_id));

  async function save(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const { leader_id, leader_name } = personBody('leader', form.owner, pool);
      const body = { text: form.text, leader_id, owner: leader_name, due_date: form.due_date || null, status: form.status };
      const res = decision
        ? await api.put(`/meetings/${m.id}/decisions/${decision.id}`, body)
        : await api.post(`/meetings/${m.id}/decisions`, body);
      onSaved(res, decision ? 'meeting.decisionSaved' : 'meeting.decisionAdded');
    } catch (err) {
      // By code: api.js turns «forbidden» into a generic sentence in err.message
      const known = ERRORS[err.code] || ERRORS[err.message];
      setError(known ? t(known) : displayError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !(await confirm({
        title: t('meeting.removeDecision'),
        message: t('meeting.removeDecisionConfirm'),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      onSaved(await api.del(`/meetings/${m.id}/decisions/${decision.id}`), 'meeting.decisionRemoved');
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={decision ? t('meeting.editDecision') : t('meeting.addDecision')}
      footer={
        <div className="space-y-2">
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            {decision && (
              <Button
                variant="destructive-ghost"
                onClick={remove}
                aria-label={t('meeting.removeDecision')}
                className="-ms-2 max-sm:px-3"
              >
                <IconTrash />
                <span className="max-sm:sr-only">{t('common.delete')}</span>
              </Button>
            )}
            <div className="ms-auto grid grid-cols-2 gap-2 max-sm:flex-1 sm:flex">
              <Button variant="outline" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form="meeting-decision-form" loading={saving}>
                {t('common.save')}
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <form id="meeting-decision-form" onSubmit={save} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="dc_text">{t('meeting.decisionText')}</Label>
          <Textarea
            id="dc_text"
            dir="auto"
            required
            rows={3}
            maxLength={2000}
            placeholder={t('meeting.decisionPlaceholder')}
            value={form.text}
            onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))}
          />
        </div>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="dc_owner">{t('meeting.owner')}</Label>
            <PersonField
              id="dc_owner"
              value={form.owner}
              onChange={(p) => setForm((f) => ({ ...f, owner: p }))}
              leaders={pool}
              placeholder={t('meeting.ownerPlaceholder')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dc_due">{t('meeting.dueDate')}</Label>
            <DatePicker id="dc_due" value={form.due_date} onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))} />
          </div>
        </div>
        {decision && (
          <div className="space-y-1.5">
            <Label>{t('meeting.status')}</Label>
            <SegmentedControl
              label={t('meeting.status')}
              value={form.status}
              onChange={(v) => setForm((f) => ({ ...f, status: v }))}
              options={DECISION_STATUSES.map((s) => ({
                value: s,
                label: t(`meeting.status_${s}`),
                tone: s === 'done' ? 'primary' : s === 'dropped' ? 'warning-soft' : 'default',
              }))}
              className="flex w-full"
            />
          </div>
        )}
      </form>
    </Dialog>
  );
}

/* ============================================================
   Page
   ============================================================ */

/**
 * محضر اجتماع: what the meeting was about and why, who came, what was said on each point
 * of the agenda, and what was decided — who carries it out, by when, and whether it was
 * done. Read top to bottom as the minutes are; each part is filled in on its own, in the
 * meeting or after it, by whoever may create activities. Deleting is the admin's alone.
 */
export default function MeetingDetail() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const navigate = useNavigate();
  const back = useBack('/meetings');
  const toast = useToast();
  const confirm = useConfirm();
  const { has } = usePerms();
  const canEdit = has('meetings.manage');
  const { user } = useAuth();
  const followAll = has('meetings.followup');
  // The follow-up ticks every تكليف; a قائد without it, those handed to him
  const canFollow = (d) => followAll || (!!user?.leader_id && Number(d.leader_id) === Number(user.leader_id));
  const canDelete = has('meetings.delete');
  const { section } = useSection();

  const { data: m, setData: setM, loading, error, errorStatus, reload } = useFetch(`/meetings/${id}`);
  const leaders = useFetch('/leader-options', { skip: !canEdit });
  const [editing, setEditing] = useState(false);
  // «تحضير الاجتماع المقبل»: a new meeting on next_date, same فرق, place and people
  const [preparingNext, setPreparingNext] = useState(false);
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  // { item } / { decision } — null = closed; null inside = a new one
  const [itemDialog, setItemDialog] = useState(null);
  const [decisionDialog, setDecisionDialog] = useState(null);
  const [busy, setBusy] = useState(null);

  if (loading) return <SkeletonPage detail rows={4} />;
  // The way back stays above the error: an installed app has no browser «back» to fall
  // back on. Minutes deleted since the link was shared, or out of this account's reach,
  // say so — «check your connection» and a retry would send the reader nowhere.
  if (error)
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={back} className="-ms-2">
          <IconBack className="rtl:rotate-180" />
          {t('meeting.title')}
        </Button>
        {/* The server's answers for minutes that are not there to show (404 / 403): no retry helps */}
        {errorStatus === 404 || errorStatus === 403 ? (
          <EmptyState icon={<IconInbox className="h-6 w-6" />} title={t('error.notFoundTitle')} headingAs="h1">
            {t('error.notFoundBody')}
          </EmptyState>
        ) : (
          <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
        )}
      </div>
    );

  const today = new Date().toISOString().slice(0, 10);
  const time = timeRange(m);
  // Upcoming: the convocation; held: what was decided — for the WhatsApp group
  const shareLabel = t(m.date >= today && !m.decisions.length ? 'meeting.convene' : 'meeting.share');

  async function removeMeeting() {
    if (
      !(await confirm({
        title: t('meeting.delete'),
        message: t('meeting.deleteConfirm', { title: m.title }),
        confirmLabel: t('common.delete'),
      }))
    )
      return;
    try {
      await api.del(`/meetings/${m.id}`);
      toast.success(t('meeting.deleted'));
      navigate('/meetings', { replace: true });
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  /**
   * Ticks a decision off, or opens it again — one of this meeting's, or one followed up
   * from an earlier meeting. On screen at once; a refusal puts it back.
   */
  async function toggle(d) {
    const next = d.status === 'done' ? 'open' : 'done';
    const key = d.meeting_id === m.id ? 'decisions' : 'followups';
    setBusy(d.id);
    setM((x) => ({
      ...x,
      [key]: x[key].map((y) => (y.id === d.id ? { ...y, status: next, status_at: next === 'done' ? today : null } : y)),
    }));
    try {
      const r = await api.put(`/meetings/${d.meeting_id}/decisions/${d.id}/status`, { status: next });
      setM((x) => ({ ...x, [key]: x[key].map((y) => (y.id === d.id ? { ...y, ...r.decision } : y)) }));
    } catch (err) {
      // This تكليف only: another ticked meanwhile was saved and stays ticked
      setM((x) => ({ ...x, [key]: x[key].map((y) => (y.id === d.id && y.status === next ? d : y)) }));
      toast.error(displayError(err));
    } finally {
      setBusy((b) => (b === d.id ? null : b));
    }
  }

  async function share() {
    const url = `${window.location.origin}/meetings/${m.id}`;
    const r = await shareText(meetingShareText(m, t, lng, url));
    if (r === 'copied') toast.success(t('meeting.shareCopied'));
    else if (r === 'failed') toast.error(t('meeting.shareFailed'));
  }

  // «تحضير الاجتماع المقبل»: its agenda opens on the follow-up of what is still to do —
  // this meeting's تكاليف and the earlier ones it followed up
  const openDecisions = [...(m.followups || []), ...m.decisions].filter((d) => d.status === 'open');
  const nextAgenda = openDecisions.length
    ? [
        t('meeting.suggestFollowup'),
        ...openDecisions.map((d) => t('meeting.followupItem', { text: d.owner ? `${d.text} (${d.owner})` : d.text })),
      ].join('\n')
    : '';

  const people = [
    m.chair && [gendered(t, 'meeting.chair', m.section), m.chair],
    m.secretary && [gendered(t, 'meeting.secretary', m.section), m.secretary],
  ].filter(Boolean);
  const ink = (text) => <span className="font-medium text-foreground">{text}</span>;
  // The cards of the first column: on a wide screen the presence runs beside them all
  const rows = 2 + (m.followups.length > 0) + !!(m.notes || m.next_date || canEdit);

  return (
    <div className="space-y-5">
      <DetailHeader
        backLabel={t('common.back')}
        onBack={back}
        actions={
          <>
            <HeaderAction icon={<IconWhatsApp />} label={shareLabel} onClick={share} />
            <ExportPdfButton kind="meeting" id={m.id} compact />
            {canEdit && <HeaderAction icon={<IconPencil />} label={t('common.edit')} onClick={() => setEditing(true)} />}
            {canDelete && (
              <Button
                variant="destructive-ghost"
                size="icon"
                onClick={removeMeeting}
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
          <IconTile className="size-14 self-start rounded-2xl sm:self-center [&_svg]:size-7">
            <IconMessages />
          </IconTile>
        }
        title={userText(m.title)}
        meta={
          <span>
            <MetaParts
              parts={[
                ink(fmtLongDate(m.date, lng)),
                // In the page's direction, as for date ranges: in Arabic the start reads first, on the right
                time && (
                  <span dir={i18n.dir()} className="tabular-nums">
                    {time}
                  </span>
                ),
                m.place,
              ]}
            />
          </span>
        }
      >
        <p className="text-[0.9375rem] leading-relaxed text-muted-foreground sm:-mt-2.5 sm:ps-18 sm:text-sm">
          <MetaParts
            parts={[
              t(`meeting.kind_${m.kind}`),
              ...(m.branches.length > 0 ? m.branches.map((b) => ink(branchName(b, lng))) : [ink(t('meeting.wholeGroup'))]),
              !section && t(`section.${m.section}`),
              ...people.map(([label, name]) => (
                <span className="whitespace-normal">
                  {label}{' '}
                  <bdi className={cn('font-medium text-foreground', name.length <= 24 && 'whitespace-nowrap')}>{name}</bdi>
                </span>
              )),
            ]}
          />
        </p>
        {m.purpose && (
          <div className="sm:ps-18">
            <p dir="auto" className={WRITTEN}>
              {userText(m.purpose)}
            </p>
          </div>
        )}
      </DetailHeader>

      <DetailSheet
        className="lg:grid lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] lg:items-start lg:gap-4.5 lg:space-y-0"
        style={{ gridTemplateRows: `repeat(${rows}, auto) 1fr` }}
      >
        <AttendanceCard
          m={m}
          t={t}
          upcoming={m.date > today}
          canEdit={canEdit}
          onEdit={() => setAttendanceOpen(true)}
          className="lg:col-start-2 lg:row-start-1 lg:row-end-[-1]"
        />

        <FollowupsCard m={m} t={t} today={today} canFollow={canFollow} busy={busy} onToggle={toggle} />

        <AgendaCard
          m={m}
          t={t}
          canEdit={canEdit}
          onAdd={() => setItemDialog({ item: null })}
          onEdit={(it) => setItemDialog({ item: it })}
        />

        <DecisionsCard
          m={m}
          t={t}
          today={today}
          canEdit={canEdit}
          canFollow={canFollow}
          busy={busy}
          onToggle={toggle}
          onAdd={() => setDecisionDialog({ decision: null })}
          onEdit={(d) => setDecisionDialog({ decision: d })}
        />

        {(m.notes || m.next_date || canEdit) && (
          <Card className="overflow-hidden pb-2">
            <CardHeader className="pb-1.5 sm:pb-1.5">
              <CardTitle>{t('meeting.closing')}</CardTitle>
            </CardHeader>
            {m.notes && (
              <div className="px-4 pt-1 pb-3 sm:px-5">
                <p dir="auto" className={WRITTEN}>
                  {userText(m.notes)}
                </p>
              </div>
            )}
            {m.next_date &&
              (m.next_meeting_id ? (
                <Link to={`/meetings/${m.next_meeting_id}`} className={cn(ENTRY_LINE, ENTRY_TAP)}>
                  <NextDate iso={m.next_date} lng={lng}>
                    {t('meeting.openNext')}
                  </NextDate>
                  <IconArrow className="shrink-0 text-muted-foreground rtl:rotate-180" />
                </Link>
              ) : canEdit && m.next_date >= today ? (
                <button type="button" onClick={() => setPreparingNext(true)} className={cn(ENTRY_LINE, ENTRY_TAP)}>
                  <NextDate iso={m.next_date} lng={lng}>
                    <span className="font-medium text-primary">{t('meeting.prepareNext')}</span>
                  </NextDate>
                  <IconPlus className="size-5 text-primary" />
                </button>
              ) : (
                <p className={ENTRY_LINE}>
                  <NextDate iso={m.next_date} lng={lng}>
                    {t('meeting.nextDate')}
                  </NextDate>
                </p>
              ))}
            {!m.notes && !m.next_date && (
              <ul>
                <AddLine onClick={() => setEditing(true)}>{t('meeting.addClosing')}</AddLine>
              </ul>
            )}
          </Card>
        )}

        {/* سطر الأرشيف: من كتب المحضر و متى، و آخر تعديل إن اختلف */}
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground sm:px-5">
          <MetaParts
            parts={[
              t('meeting.minutes'),
              m.created_by && t('meeting.createdBy', { name: m.created_by, date: stampDate(m.created_at) }),
              m.updated_at !== m.created_at &&
                (m.updated_by
                  ? t('meeting.updatedBy', { name: m.updated_by, date: stampDate(m.updated_at) })
                  : t('prep.updatedAt', { date: stampDate(m.updated_at) })),
            ]}
          />
        </p>
      </DetailSheet>

      {canEdit && (
        <>
          <MeetingFormDialog
            open={preparingNext}
            initial={null}
            seed={{
              kind: LEGACY_MEETING_KINDS.includes(m.kind) ? 'leaders' : m.kind,
              date: m.next_date,
              start_time: m.start_time || '',
              end_time: m.end_time || '',
              place: m.place || '',
              branch_ids: m.branch_ids || [],
              section: m.section,
              chair: { id: m.chair_id, name: m.chair || '' },
              secretary: { id: m.secretary_id, name: m.secretary || '' },
              agenda: nextAgenda,
            }}
            onClose={() => setPreparingNext(false)}
            onSaved={(payload) => {
              setPreparingNext(false);
              toast.success(t('meeting.created'));
              navigate(`/meetings/${payload.id}`);
            }}
          />
          <MeetingFormDialog
            open={editing}
            initial={m}
            onClose={() => setEditing(false)}
            onSaved={(payload) => {
              setEditing(false);
              setM(payload);
              toast.success(t('meeting.updated'));
            }}
          />
          <AttendanceDialog
            m={m}
            open={attendanceOpen}
            onClose={() => setAttendanceOpen(false)}
            onSaved={({ attendees }) => {
              setAttendanceOpen(false);
              setM((x) => ({ ...x, attendees }));
              toast.success(t('meeting.attendanceSaved'));
            }}
            leaders={leaders.data || []}
            leadersState={leaders}
            t={t}
          />
          <ItemDialog
            m={m}
            item={itemDialog?.item ?? null}
            open={!!itemDialog}
            onClose={() => setItemDialog(null)}
            onSaved={({ items }, msg) => {
              setItemDialog(null);
              setM((x) => ({ ...x, items }));
              toast.success(t(msg));
            }}
            t={t}
          />
          <DecisionDialog
            m={m}
            decision={decisionDialog?.decision ?? null}
            open={!!decisionDialog}
            onClose={() => setDecisionDialog(null)}
            onSaved={({ decisions }, msg) => {
              setDecisionDialog(null);
              setM((x) => ({ ...x, decisions }));
              toast.success(t(msg));
            }}
            leaders={leaders.data || []}
            t={t}
          />
        </>
      )}
    </div>
  );
}
