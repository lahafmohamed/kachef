import { displayError } from '../lib/errors';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { usePerms } from '../auth';
import { useBack, useFetch } from '../hooks';
import { catalogMap, majalStats } from '../lib/matalib';
import { fmtMonth } from '../lib/treasury';
import { avatarName, birthdayWhen, branchName, fmtAmount, fmtDate, fmtPhone, memberName } from '../utils';
import EventParticipations from '../components/EventParticipations';
import ExportPdfButton from '../components/ExportPdfButton';
import { MemberDuesCard } from '../components/MemberDues';
import MemberFormDialog from '../components/MemberForm';
import { AttendanceStrip, CodeTag, Fact, FactGroup, FileGroup, RateValue, UnderlineTabs, WhatsAppTile, callLabel, contactsOf, telHref, waHref, whoLabel } from '../components/MemberParts';
import SearchInput from '../components/SearchInput';
import {
  Avatar,
  Badge,
  Button,
  Card,
  DayMark,
  DetailHeader,
  DetailSheet,
  EmptyState,
  ErrorState,
  Figure,
  Figures,
  HeaderAction,
  ITEM_LINE,
  IconTile,
  MetaParts,
  ProgressBar,
  RequirementGrid,
  MatalibLegend,
  Sep,
  SheetTabs,
  SkeletonPage,
  cn,
  useConfirm,
  useToast,
  IconAlert,
  IconArchive,
  IconArchiveRestore,
  IconTrash,
  IconArrow,
  IconAward,
  IconBack,
  IconCake,
  IconCalendar,
  IconChevronDown,
  IconDroplet,
  IconPencil,
  IconPhone,
  IconUsers,
  IconX,
} from '../components/ui';
import { RoleBadges, respLabel } from '../components/GroupResponsibilities';
import { ByYear, FollowupLog, useAbsenceThreshold } from '../components/Followup';
import { MemberHealthCard } from '../components/CampSafety';
import { VisitDetails } from '../components/VisitReport';

const STATUS_LABEL = { present: 'session.present', absent: 'session.absent', excused: 'session.excused' };

const TABS = ['attendance', 'followup', 'matalib', 'events', 'dues', 'health', 'profile', 'history'];

/** A mark as a small light and its word: a run of «présent» stays quiet, an absence is found at once. */
const MARK = {
  present: 'bg-primary',
  absent: 'bg-destructive',
  excused: 'bg-warning',
};

/** Présence lines grouped by month, newest first — each line opens its نشاط. */
function AttendanceList({ rows, lang, t }) {
  const months = [];
  for (const h of rows) {
    const key = h.date.slice(0, 7);
    if (months.at(-1)?.key !== key) months.push({ key, rows: [] });
    months.at(-1).rows.push(h);
  }
  return (
    <div>
      {months.map(({ key, rows: mrows }) => (
        <section key={key} aria-labelledby={`att-${key}`}>
          <div className="flex items-baseline justify-between gap-3 px-4 pt-5 pb-1 sm:px-5">
            <h3 id={`att-${key}`} className="text-sm font-semibold">
              {fmtMonth(key, lang)}
            </h3>
            <span className="text-[0.8125rem] tabular-nums text-muted-foreground">
              {mrows.filter((h) => h.status === 'present').length}/{mrows.length}
            </span>
          </div>
          <ul>
            {mrows.map((h) => {
              return (
                <li key={h.session_id} className={ITEM_LINE}>
                  <Link
                    to={`/sessions/${h.session_id}`}
                    className="focus-ring flex min-h-15 items-center gap-3 px-4 py-2 transition-colors hover:bg-accent/40 sm:px-5"
                  >
                    <DayMark iso={h.date} />
                    <span className="min-w-0 flex-1 text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                      <bdi>{h.title}</bdi>
                    </span>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-2 text-[0.8125rem]',
                        h.status === 'present' ? 'text-muted-foreground' : h.status === 'absent' ? 'font-medium text-destructive' : 'font-medium text-warning'
                      )}
                    >
                      <span aria-hidden="true" className={cn('size-2 rounded-full', MARK[h.status])} />
                      {t(STATUS_LABEL[h.status])}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** From one فرقة to the next: «الأشبال ← الكشافة». */
function BranchStep({ move, lang, quiet }) {
  const suffix = lang === 'ar' ? 'ar' : 'fr';
  return (
    <span
      className={cn(
        'flex flex-wrap items-center gap-x-2 text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]',
        quiet && 'text-muted-foreground'
      )}
    >
      <bdi>{move[`old_name_${suffix}`]}</bdi>
      <IconArrow className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
      <bdi>{move[`new_name_${suffix}`]}</bdi>
    </span>
  );
}

function PhoneValue({ value }) {
  if (!value) return null;
  return (
    <a
      href={telHref(value)}
      dir="ltr"
      className="focus-ring relative rounded-sm tabular-nums text-primary before:absolute before:-inset-x-2 before:-inset-y-3.5 before:content-[''] hover:underline sm:before:content-none"
    >
      {fmtPhone(value)}
    </a>
  );
}

/**
 * Keyed by the id: ‹ › and a link to another عنصر keep this route mounted, and the
 * last one's history search, status filter or open edit dialog must not carry over
 * to the next (a search the shorter history then had no box to clear).
 */
export default function MemberDetail() {
  const { id } = useParams();
  return <MemberProfile key={id} />;
}

function MemberProfile() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const back = useBack('/members');
  const navigate = useNavigate();
  const location = useLocation();
  // ‹ n/total ›: the عناصر the list last showed (Members.jsx writes them). The step
  // replaces this entry, so «back» still lands on the list, not on the previous profile.
  let navIds = [];
  try {
    navIds = (sessionStorage.getItem('members.nav') || '').split(',').filter(Boolean);
  } catch {
    /* private mode — no ‹ › */
  }
  const navAt = navIds.indexOf(String(id));
  const navTo = (i) => navigate(`/members/${navIds[i]}${location.search}`, { replace: true });
  const toast = useToast();
  const confirm = useConfirm();
  const { has } = usePerms();
  // A قائد with this permission may add a مطلب the عنصر earned outside a نشاط,
  // or cancel one that was credited by mistake.
  const canEditMatalib = has('members.matalib');
  const canModify = has('members.edit');
  const canContact = has('members.contact');
  // L'archivage se fait ici seulement, fiche ouverte : depuis une liste de 200
  // lignes, un clic de travers suffisait à sortir quelqu'un des activités.
  const canArchive = has('members.delete');
  // La suppression définitive, actif ou archivé : l'admin, ou qui a reçu members.purge
  const canPurge = has('members.purge');
  // المخيمات و الدورات: لمن يرى المخيمات
  const canEvents = has('events.read');
  // الاشتراك الشهري: لمن مُنح رؤيته
  const canDues = has('members.dues.read');
  // الصحة (E1): معطيات حساسة، لمن مُنح members.health وحده
  const canHealth = has('members.health');
  const absenceThreshold = useAbsenceThreshold();
  const [sp, setSp] = useSearchParams();
  const asked = sp.get('tab');
  const tab =
    TABS.includes(asked) && (asked !== 'events' || canEvents) && (asked !== 'dues' || canDues) && (asked !== 'health' || canHealth)
      ? asked
      : 'attendance';
  const setTab = (next) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        next === 'attendance' ? n.delete('tab') : n.set('tab', next);
        return n;
      },
      { replace: true }
    );
  const [editing, setEditing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [purging, setPurging] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  // '' | present | absent | excused — «which ones did he miss?» is the question parents ask
  const [historyStatus, setHistoryStatus] = useState('');
  const { data: member, setData: setMember, loading, error, errorStatus, reload } = useFetch(`/members/${id}`);
  const events = useFetch(`/members/${id}/events`, { skip: !canEvents });

  // state: 'granted' | 'revoked' | 'auto' (auto drops the manual correction)
  async function setMatlab(number, state) {
    try {
      const res = await api.post(`/members/${id}/matalib`, { number, state });
      setMember((m) => ({
        ...m,
        stats: { ...m.stats, earned_numbers: res.earned_numbers, requirements_earned: res.earned_numbers.length },
        manual_matalib: res.manual_matalib,
      }));
      toast.success(t('member.matalibUpdated'));
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  // عنصرٌ مؤرشف يعود كما كان، بفرقته و سجلّه: إن تجاوز سنّها عاد إلى قائمة الترفيعات
  async function restore() {
    setRestoring(true);
    try {
      const updated = await api.post(`/members/${id}/restore`);
      setMember((m) => ({ ...m, status: updated.status, archived_at: null, archived_by: null }));
      toast.success(t('member.restored'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setRestoring(false);
    }
  }

  async function archive() {
    if (!(await confirm({ title: t('member.archive'), message: t('member.archiveConfirm'), confirmLabel: t('member.archive') })))
      return;
    setArchiving(true);
    try {
      await api.del(`/members/${id}`);
      // Le bandeau «archivé le … par …» vient du serveur : on relit la fiche
      await reload({ quiet: true });
      toast.success(t('member.archived'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setArchiving(false);
    }
  }

  async function purge() {
    const ok = await confirm({
      title: t('member.purge'),
      message: t('member.purgeConfirm', { name: memberName(member) }),
      typeToConfirm: member.code,
      typeLabel: t('member.purgeType', { code: member.code }),
      confirmLabel: t('member.purge'),
    });
    if (!ok) return;
    setPurging(true);
    try {
      await api.post('/members/purge', { member_ids: [member.id] });
      toast.success(t('member.purged', { count: 1 }));
      navigate('/members', { replace: true });
    } catch (err) {
      toast.error(displayError(err));
      setPurging(false);
    }
  }

  if (loading) return <SkeletonPage detail rows={4} />;
  // A member that is not there to show — an old link, or one outside this account's قسم
  // (404 / 403): no retry brings him back, the way out does
  if (errorStatus === 404 || errorStatus === 403)
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={back} className="-ms-2">
          <IconBack className="rtl:rotate-180" />
          {t('member.title')}
        </Button>
        <Card>
          <EmptyState icon={<IconUsers className="h-6 w-6" />} title={t('error.notFoundTitle')} headingAs="h1">
            {t('error.notFoundBody')}
          </EmptyState>
        </Card>
      </div>
    );
  if (error) return <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />;

  const { stats } = member;
  const active = member.status === 'active';
  const name = memberName(member);
  const bday = birthdayWhen(member.birth_date);
  const total = member.branch_total_requirements || 0;
  const earned = Math.min(stats.requirements_earned, total);
  const reqPct = total ? Math.min(100, Math.round((stats.requirements_earned / total) * 100)) : 0;
  // كتالوج الفرقة: أسماء الأرقام، و النسبة في كل مجال. عتبة الترفيع 0 = بلا عتبة
  const catalog = member.matalib_catalog || [];
  const catalogByNumber = catalogMap(catalog);
  const byMajal = majalStats(catalog, stats.earned_numbers);
  const threshold = member.promotion_threshold || 0;
  // الاشتراكات المدفوعة تراكميًّا — يحسبها السيرفر من خانات الأنشطة. تصل NULL لمن
  // لا يملك صلاحية رؤية المبالغ، فيختفي كل ما يخصّها.
  const subs = member.subscriptions;
  const contacts = contactsOf(member);
  const lastPresent = stats.history.find((h) => h.status === 'present')?.date;
  const branchLabel = branchName(member, lang);
  const recent = stats.history.slice(0, 8).map((h) => ({ date: h.date, status: h.status }));

  // Search the présence log by نشاط title or date (typing "06/2026" narrows to a month)
  const hq = historyQuery.trim().toLowerCase();
  const history = stats.history.filter(
    (h) =>
      (!historyStatus || h.status === historyStatus) &&
      (!hq || [h.title, h.date, fmtDate(h.date)].some((v) => String(v || '').toLowerCase().includes(hq)))
  );
  // Each mark with its count; a mark he never got is not offered
  const historyStatuses = ['present', 'absent', 'excused']
    .map((s) => ({ value: s, count: stats.history.filter((h) => h.status === s).length }))
    .filter((s) => s.count > 0);
  const former = (member.former_attendance || []).filter((f) => f.total > 0);

  // Corrections by hand, gathered by what was done and by whom: forty numbers one قائد
  // ticked are one line, not forty
  const manual = [];
  for (const m of member.manual_matalib || []) {
    let group = manual.find((g) => g.state === m.state && g.by === m.updated_by);
    if (!group) manual.push((group = { state: m.state, by: m.updated_by, numbers: [] }));
    group.numbers.push(m.number);
  }

  const statCount = 1 + (total > 0 ? 1 : 0) + (subs ? 1 : 0);
  // Named, not only counted: «3 champs» sent the قائد hunting through four groups for the dashes
  const missingLabels = [
    [member.birth_date, 'member.birthDate'],
    [member.father_name, 'member.fatherName'],
    [member.school, 'member.school'],
    ...(canContact
      ? [
          [member.father_phone || member.mother_phone, 'member.parentPhone'],
          [member.address_abidjan, 'member.addressAbidjan'],
        ]
      : []),
  ]
    .filter(([v]) => !v)
    .map(([, key]) => t(key));
  const missing = missingLabels.length;

  return (
    <div className="space-y-5">
      <DetailHeader
        backLabel={t('member.title')}
        onBack={back}
        actions={
          <>
            {navAt >= 0 && navIds.length > 1 && (
              <nav aria-label={t('member.title')} className="flex items-center sm:gap-0.5">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={navAt === 0}
                  onClick={() => navTo(navAt - 1)}
                  aria-label={t('member.navPrev')}
                  title={t('member.navPrev')}
                  className="sm:h-11 sm:w-11"
                >
                  <IconChevronDown className="rotate-90 rtl:-rotate-90" />
                </Button>
                {/* On a phone it sits in the blank of the two arrows: with four actions, the row still holds in 360px */}
                <span className="pointer-events-none min-w-9 text-center text-xs tabular-nums text-muted-foreground max-sm:-mx-2.5">
                  <span className="sr-only">{t('member.navPosition', { n: navAt + 1, total: navIds.length })}</span>
                  <span aria-hidden="true">
                    {navAt + 1}/{navIds.length}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={navAt === navIds.length - 1}
                  onClick={() => navTo(navAt + 1)}
                  aria-label={t('member.navNext')}
                  title={t('member.navNext')}
                  className="sm:h-11 sm:w-11"
                >
                  <IconChevronDown className="-rotate-90 rtl:rotate-90" />
                </Button>
              </nav>
            )}
            <ExportPdfButton kind="members" id={member.id} compact />
            {canArchive && active && (
              <HeaderAction icon={!archiving && <IconArchive />} label={t('member.archive')} loading={archiving} onClick={archive} />
            )}
            {canModify && <HeaderAction icon={<IconPencil />} label={t('common.edit')} onClick={() => setEditing(true)} />}
            {/* Actif : on efface sans archiver d'abord — une icône discrète, le code à taper fait le reste */}
            {canPurge && active && member.code && (
              <Button
                variant="destructive-ghost"
                size="icon"
                loading={purging}
                onClick={purge}
                aria-label={t('member.purge')}
                title={t('member.purge')}
                className="sm:size-10"
              >
                {!purging && <IconTrash />}
              </Button>
            )}
          </>
        }
        lead={
          <Avatar
            photo={member.photo}
            name={avatarName(member)}
            eager
            className={cn('size-18 text-xl sm:size-20', !active && 'opacity-60 grayscale')}
          />
        }
        titleId="member-name"
        title={name}
        meta={
          <>
            <span>
              <MetaParts
                parts={[
                  branchLabel,
                  member.group_name,
                  member.age != null && t('common.age', { count: member.age }),
                  t(member.sex === 'M' ? 'member.male' : 'member.female'),
                ]}
              />
            </span>
            {/* Right under the name: on an outing it is what gets looked up first */}
            {member.blood_type && (
              <span title={t('member.bloodType')} className="inline-flex items-center gap-1 font-semibold text-foreground">
                <IconDroplet className="size-3.5 text-destructive" />
                <span className="sr-only">{t('member.bloodType')}</span>
                <span dir="ltr">{member.blood_type}</span>
              </span>
            )}
            <CodeTag code={member.code} className="text-[0.8125rem]" />
            {!active && <Badge variant="secondary">{t('member.inactive')}</Badge>}
            <RoleBadges items={member.responsibilities?.filter((r) => !r.end_date)} />
          </>
        }
      />

      <DetailSheet>
        {!active && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-xl bg-warning-soft px-4 py-3">
            <IconArchive className="size-5 shrink-0 text-warning max-sm:self-start" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {member.archived_at
                  ? t(member.archived_by ? 'member.archivedOnBy' : 'member.archivedOn', {
                      date: fmtDate(member.archived_at.slice(0, 10)),
                      name: member.archived_by,
                    })
                  : t('member.inactive')}
              </p>
              <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">{t('member.archivedHint')}</p>
            </div>
            {(canModify || (canPurge && member.code)) && (
              // On a phone, the two ways out share the line under the words
              <div className="flex flex-wrap items-center gap-x-1 max-sm:w-full">
                {canModify && (
                  <Button size="sm" variant="outline" loading={restoring} onClick={restore}>
                    <IconArchiveRestore />
                    {t('member.restore')}
                  </Button>
                )}
                {canPurge && member.code && (
                  <Button size="sm" variant="ghost" loading={purging} onClick={purge} className="text-destructive hover:text-destructive">
                    {!purging && <IconTrash />}
                    {t('member.purge')}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {/* One line per number: the digits whole, and the two ways to use them under the thumb */}
        {contacts.length > 0 && (
          <ul className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
            {contacts.flatMap((c) =>
              c.numbers.map((n, i) => (
                <li key={`${c.who}-${i}`} className="flex min-w-0 items-center gap-1 rounded-xl bg-field pe-1.5 sm:bg-card sm:shadow-sm">
                  <a
                    href={telHref(n)}
                    aria-label={`${callLabel(t, c.who, member.first_name)} — ${fmtPhone(n)}`}
                    className="focus-ring flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-accent sm:pe-3"
                  >
                    <IconTile tint={6} className="size-10 rounded-full">
                      <IconPhone className="size-4.5" />
                    </IconTile>
                    <span className="min-w-0 leading-tight">
                      <span className="block text-[0.8125rem] text-muted-foreground">{whoLabel(t, c.who)}</span>
                      <span dir="ltr" className="mt-0.5 block whitespace-nowrap text-[0.9375rem] font-medium tabular-nums rtl:text-right">
                        {fmtPhone(n)}
                      </span>
                    </span>
                  </a>
                  <WhatsAppTile href={waHref(n)} label={`${t('member.whatsapp')} — ${fmtPhone(n)}`} />
                </li>
              ))
            )}
          </ul>
        )}

        {bday && (
          <p role="status" className="flex items-center gap-2.5 rounded-xl bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
            <IconCake className="h-5 w-5 shrink-0" />
            {t(bday === 'today' ? 'birthday.isToday' : 'birthday.isTomorrow', {
              name: member.first_name,
              age: member.age + (bday === 'today' ? 0 : 1),
            })}
          </p>
        )}

        {active && stats.consecutive_absences >= absenceThreshold && (
          <p role="alert" className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive">
            <IconAlert className="h-5 w-5 shrink-0" />
            {t('member.consecutiveAbsences', { count: stats.consecutive_absences })}
            <span className="font-normal">
              <Sep />
              {lastPresent
                ? t('dashboard.followup.lastPresent', { date: fmtDate(lastPresent) })
                : t('dashboard.followup.never')}
            </span>
            {tab !== 'followup' && (
              <button
                type="button"
                onClick={() => setTab('followup')}
                className="focus-ring ms-auto inline-flex min-h-11 cursor-pointer items-center rounded text-sm font-medium underline underline-offset-2 sm:min-h-0"
              >
                {t('followup.open')}
              </button>
            )}
          </p>
        )}

        {/* ---------- The three figures a قائد checks, one glance ---------- */}
        <Figures>
          <Figure
            label={t('member.attendanceRate')}
            value={<RateValue rate={stats.rate} />}
            context={stats.total > 0 && t('member.presentOf', { present: stats.present, total: stats.total })}
            wide={statCount !== 2}
          >
            {recent.length > 0 && <AttendanceStrip recent={recent} size="md" />}
          </Figure>
          {total > 0 && (
            <Figure label={t('member.requirementsProgress')} value={earned} unit={`/ ${total}`}>
              <ProgressBar value={reqPct} label={t('member.requirementsProgress')} />
            </Figure>
          )}
          {subs && (
            <Figure
              label={t('member.subscriptionsPaid')}
              value={fmtAmount(subs.total)}
              context={subs.count > 0 ? t('member.subscriptionsCount', { count: subs.count }) : t('member.noSubscriptions')}
            />
          )}
        </Figures>

        <div className="space-y-4">
          <UnderlineTabs
            items={[
              { id: 'attendance', label: t('member.attendance') },
              { id: 'followup', label: t('followup.tab') },
              { id: 'matalib', label: t('member.matalib') },
              // A camp he was taken off the list of is in his file, but not among those he took part in
              ...(canEvents
                ? [{ id: 'events', label: t('nav.events'), count: events.data?.filter((e) => !e.withdrawn).length || null }]
                : []),
              ...(canDues ? [{ id: 'dues', label: t('member.duesTab') }] : []),
              ...(canHealth ? [{ id: 'health', label: t('safety.healthTab') }] : []),
              { id: 'profile', label: t('member.profile') },
              { id: 'history', label: t('member.history') },
            ]}
            value={tab}
            onChange={setTab}
            label={name}
            idPrefix="member-tab"
            panelId="member-panel"
          />

          <div id="member-panel" role="tabpanel" aria-labelledby={`member-tab-${tab}`} className="space-y-4">
            {tab === 'attendance' && (
              <>
                <Card className="overflow-hidden">
                  {stats.history.length === 0 ? (
                    <EmptyState icon={<IconCalendar className="h-6 w-6" />} title={t('member.noAttendance')} />
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5">
                        <p className="text-sm text-muted-foreground">
                          {t('member.sessionsAttended', { present: stats.present, total: stats.total })}
                        </p>
                        {stats.history.length > 8 && (
                          <SearchInput
                            value={historyQuery}
                            onChange={setHistoryQuery}
                            autoFocusHotkey={false}
                            placeholder={t('member.searchHistory')}
                            className="w-full flex-none sm:w-88 [&_input]:bg-field [&_input]:shadow-none [&_input]:inset-ring-0 lg:[&_input]:h-9.5"
                          />
                        )}
                      </div>
                      {stats.history.length > 8 && historyStatuses.length > 1 && (
                        <SheetTabs
                          options={[
                            { value: '', label: t('member.tabAll'), count: stats.history.length },
                            ...historyStatuses.map((s) => ({ ...s, label: t(STATUS_LABEL[s.value]) })),
                          ]}
                          value={historyStatus}
                          onChange={setHistoryStatus}
                          label={t('member.status')}
                        />
                      )}
                      {history.length === 0 ? (
                        <EmptyState
                          icon={<IconCalendar className="h-6 w-6" />}
                          title={t('common.noResults')}
                          action={
                            <Button
                              variant="outline"
                              onClick={() => {
                                setHistoryQuery('');
                                setHistoryStatus('');
                              }}
                            >
                              {t('common.clearFilters')}
                            </Button>
                          }
                        />
                      ) : (
                        <AttendanceList rows={history} lang={lang} t={t} />
                      )}
                    </>
                  )}
                </Card>

                {/* La promotion remet le taux à zéro ; chaque période passée garde son bloc */}
                {former.map((f) => (
                  <Card key={`${f.branch_id}-${f.until}`} className="overflow-hidden">
                    <details className="group">
                      <summary className="focus-ring flex cursor-pointer select-none list-none items-center gap-3 px-4 py-3.5 transition-colors hover:bg-accent/40 sm:px-5 [&::-webkit-details-marker]:hidden">
                        <span className="min-w-0 flex-1">
                          <span className="block text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                            {t('member.formerAttendance', {
                              branch: branchName({ name_fr: f.branch_name_fr, name_ar: f.branch_name_ar }, lang),
                            })}
                          </span>
                          <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                            <MetaParts
                              parts={[
                                t('member.formerUntil', { date: fmtDate(f.until) }),
                                t('member.sessionsAttended', { present: f.present, total: f.total }),
                              ]}
                            />
                          </span>
                        </span>
                        <RateValue rate={f.rate} />
                        <IconChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
                      </summary>
                      <AttendanceList rows={f.history} lang={lang} t={t} />
                    </details>
                  </Card>
                ))}
              </>
            )}

            {tab === 'matalib' &&
              (total > 0 ? (
                <Card className="space-y-6 p-4 sm:p-5">
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="text-[1.0625rem] font-semibold tabular-nums">
                        {t('member.requirementsOf', { earned, total })}
                      </p>
                      <p className="text-[0.8125rem] tabular-nums text-muted-foreground">
                        <MetaParts
                          parts={[
                            <span dir="ltr">{reqPct}%</span>,
                            threshold > 0 && (
                              <span className={reqPct >= threshold ? 'font-semibold text-success' : undefined}>
                                {t('matalib.thresholdOf', { pct: threshold })}
                              </span>
                            ),
                          ]}
                        />
                      </p>
                    </div>
                    <ProgressBar sun value={reqPct} label={t('member.requirementsProgress')} />
                    {canEditMatalib && <p className="text-[0.8125rem] text-muted-foreground">{t('member.matalibEditHint')}</p>}
                  </div>
                  <RequirementGrid
                    total={total}
                    selected={stats.earned_numbers}
                    label={t('member.requirementsProgress')}
                    labels={catalogByNumber}
                    onToggle={
                      canEditMatalib
                        ? (n) => setMatlab(n, stats.earned_numbers.includes(n) ? 'revoked' : 'granted')
                        : undefined
                    }
                  />
                  {byMajal.length > 0 && (
                    <section className="space-y-3">
                      <h3 className="text-sm font-semibold">{t('matalib.byMajal')}</h3>
                      <ul className="grid grid-cols-1 gap-x-8 gap-y-3.5 sm:grid-cols-2">
                        {byMajal.map((r) => (
                          <li key={r.majal} className="space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[0.9375rem] sm:text-sm">{t(`matalib.majal.${r.majal}`)}</span>
                              <span dir="ltr" className="text-[0.8125rem] tabular-nums text-muted-foreground">
                                {r.earned}/{r.total}<Sep />{r.pct}%
                              </span>
                            </div>
                            <ProgressBar sun value={r.pct} label={t(`matalib.majal.${r.majal}`)} className="h-1.5" />
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  <MatalibLegend
                    items={catalog}
                    selected={stats.earned_numbers}
                    summary={t('matalib.legend', { count: catalog.length })}
                    majalLabel={(k) => t(`matalib.majal.${k}`)}
                  />
                  {/* مطالب corrected by hand — shown apart so what came from أنشطة stays readable */}
                  {manual.length > 0 && (
                    <section className="space-y-3">
                      <h3 className="text-sm font-semibold">{t('member.matalibManual')}</h3>
                      {manual.map((g) => (
                        <div key={`${g.state}-${g.by}`} className="space-y-2">
                          <p className="text-[0.8125rem] text-muted-foreground">
                            <span className={cn('font-semibold', g.state === 'granted' ? 'text-success' : 'text-destructive')}>
                              {t(g.state === 'granted' ? 'member.matalibGranted' : 'member.matalibRevoked')}
                            </span>
                            {g.by && <> {t('member.matalibBy', { name: g.by })}</>}
                          </p>
                          <ul className="flex flex-wrap gap-1.5">
                            {g.numbers.map((n) => (
                              <li key={n}>
                                {canEditMatalib ? (
                                  <button
                                    type="button"
                                    onClick={() => setMatlab(n, 'auto')}
                                    aria-label={`${n} — ${t('member.matalibReset')}`}
                                    title={t('member.matalibReset')}
                                    className="focus-ring inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-md bg-field px-3 text-[0.8125rem] font-semibold tabular-nums transition-colors hover:bg-secondary sm:h-9"
                                  >
                                    {n}
                                    <IconX className="size-3.5 text-muted-foreground" />
                                  </button>
                                ) : (
                                  <span className="inline-flex h-9 items-center rounded-md bg-field px-3 text-[0.8125rem] font-semibold tabular-nums">
                                    {n}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </section>
                  )}
                </Card>
              ) : (
                <Card>
                  <EmptyState icon={<IconAward className="h-6 w-6" />} title={t('member.noMatalib')} />
                </Card>
              ))}

            {tab === 'profile' && (
              <Card className="py-1.5">
                {canModify && missing > 0 && (
                  <div className="mx-4 my-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-xl bg-field px-4 py-3 sm:mx-5">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="text-[0.9375rem] font-medium leading-snug">{t('member.missingFields', { count: missing })}</p>
                      <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{missingLabels.join(lang === 'ar' ? '، ' : ', ')}</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                      <IconPencil />
                      {t('member.complete')}
                    </Button>
                  </div>
                )}
                <FactGroup title={t('member.sectionIdentity')}>
                  <Fact label={t('member.birthDate')}>
                    {member.birth_date && (
                      <span className="tabular-nums">
                        {fmtDate(member.birth_date)}
                        {member.age != null && <><Sep />{t('common.age', { count: member.age })}</>}
                      </span>
                    )}
                  </Fact>
                  <Fact label={t('member.birthPlace')}>{member.birth_place}</Fact>
                  <Fact label={t('member.sex')}>{t(member.sex === 'M' ? 'member.male' : 'member.female')}</Fact>
                  <Fact label={t('member.bloodType')}>{member.blood_type && <span dir="ltr">{member.blood_type}</span>}</Fact>
                </FactGroup>
                <FactGroup title={t('member.sectionEnrolment')}>
                  <Fact label={t('member.branch')}>{branchLabel}</Fact>
                  <Fact label={t('member.group')}>{member.group_name}</Fact>
                  <Fact label={t('member.joinDate')}>
                    {member.join_date && <span className="tabular-nums">{fmtDate(member.join_date)}</span>}
                  </Fact>
                  <Fact label={t('member.status')}>{t(active ? 'member.active' : 'member.inactive')}</Fact>
                </FactGroup>
                {/* مسؤولياته في الطليعة، الجارية ثم المنتهية، بتواريخها (C1) */}
                {member.responsibilities?.length > 0 && (
                  <FileGroup title={t('resp.memberTitle')}>
                    <ul className="space-y-3">
                      {member.responsibilities.map((r) => (
                        <li key={r.id}>
                          <p className={cn('text-[0.9375rem] font-medium leading-snug', r.end_date && 'text-muted-foreground')}>
                            {respLabel(t, r)}
                          </p>
                          <p className="mt-0.5 text-[0.8125rem] tabular-nums text-muted-foreground">
                            <MetaParts
                              parts={[
                                r.group_name,
                                r.end_date
                                  ? t('resp.period', { from: fmtDate(r.start_date), to: fmtDate(r.end_date) })
                                  : t('resp.since', { date: fmtDate(r.start_date) }),
                              ]}
                            />
                          </p>
                        </li>
                      ))}
                    </ul>
                  </FileGroup>
                )}
                <FactGroup title={t(canContact ? 'member.sectionFamily' : 'member.sectionFamilyNoContact')}>
                  <Fact label={t('member.fatherName')}>{member.father_name}</Fact>
                  <Fact label={t('member.motherName')}>{member.mother_name}</Fact>
                  {canContact && (
                    <>
                      <Fact label={t('member.fatherPhone')}>
                        {member.father_phone && <PhoneValue value={member.father_phone} />}
                      </Fact>
                      <Fact label={t('member.motherPhone')}>
                        {member.mother_phone && <PhoneValue value={member.mother_phone} />}
                      </Fact>
                      <Fact label={t('member.memberPhone')}>
                        {member.member_phone && <PhoneValue value={member.member_phone} />}
                      </Fact>
                    </>
                  )}
                </FactGroup>
                <FactGroup title={t(canContact ? 'member.sectionHome' : 'member.school')}>
                  {canContact && (
                    <>
                      <Fact label={t('member.addressAbidjan')}>{member.address_abidjan}</Fact>
                      <Fact label={t('member.addressLebanon')}>{member.address_lebanon}</Fact>
                    </>
                  )}
                  <Fact label={t('member.school')}>{member.school}</Fact>
                </FactGroup>
              </Card>
            )}

            {tab === 'events' && canEvents && <EventParticipations state={events} feminine={member.sex === 'F'} />}

            {tab === 'dues' && canDues && <MemberDuesCard member={member} />}

            {tab === 'health' && canHealth && <MemberHealthCard member={member} />}

            {tab === 'followup' && (
              <FollowupLog
                member={member}
                absences={stats.consecutive_absences}
                onArchived={() => reload({ quiet: true })}
              />
            )}

            {tab === 'history' && (
              <>
                {member.promotions.length === 0 && !member.branch_moves?.length && !member.visits?.length && !subs?.count && (
                  <Card>
                    <EmptyState icon={<IconAward className="h-6 w-6" />} title={t('member.historyEmpty')} />
                  </Card>
                )}

                {member.promotions.length > 0 && (
                  <Card className="overflow-hidden pb-2">
                    <h2 className="px-4 pt-4 pb-1 text-[1.0625rem] font-semibold sm:px-5">{t('promotion.history')}</h2>
                    <ByYear rows={member.promotions} dateOf={(p) => p.promoted_at}>
                      {(p) => (
                        <li key={p.id} className={ITEM_LINE}>
                          <details className="group">
                            <summary className="focus-ring flex min-h-15 cursor-pointer select-none list-none items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent/40 sm:px-5 [&::-webkit-details-marker]:hidden">
                              <DayMark iso={p.promoted_at.slice(0, 10)} sub="month" />
                              <span className="min-w-0 flex-1">
                                <BranchStep move={p} lang={lang} quiet={!!p.reversed_at} />
                                <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                                  <MetaParts
                                    parts={[
                                      !!p.reversed_at && (
                                        <span className="font-semibold text-destructive">{t('promotion.reversed')}</span>
                                      ),
                                      !!p.override && (
                                        <span className="font-semibold text-warning">{t('matalib.override')}</span>
                                      ),
                                      <span className="tabular-nums">
                                        {t('member.requirementsOf', { earned: p.matalib.length, total: p.old_total_requirements })}
                                      </span>,
                                    ]}
                                  />
                                </span>
                              </span>
                              <IconChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
                            </summary>
                            <div className="space-y-3 px-4 pt-1 pb-4 sm:px-5">
                              {!!p.reversed_at && (
                                <p className="text-sm text-muted-foreground">
                                  {t('promotion.reversedOn', { date: fmtDate(p.reversed_at.slice(0, 10)) })}
                                  {p.reversed_by && <> {t('promotion.reversedBy', { name: '' })}<bdi>{p.reversed_by}</bdi></>}
                                  {p.reversal_reason && <><Sep /><bdi>{p.reversal_reason}</bdi></>}
                                </p>
                              )}
                              {!!p.override && p.override_reason && (
                                <p className="text-sm text-muted-foreground">
                                  {t('matalib.overrideReason')} — <bdi>{p.override_reason}</bdi>
                                </p>
                              )}
                              <RequirementGrid total={p.old_total_requirements} selected={p.matalib} />
                            </div>
                          </details>
                        </li>
                      )}
                    </ByYear>
                  </Card>
                )}

                {/* Bug 5 : mutations et corrections de فرقة, hors ترفيع */}
                {member.branch_moves?.length > 0 && (
                  <Card className="overflow-hidden pb-2">
                    <h2 className="px-4 pt-4 pb-1 text-[1.0625rem] font-semibold sm:px-5">{t('member.branchMoves')}</h2>
                    <ByYear rows={member.branch_moves} dateOf={(h) => h.effective_date}>
                      {(h) => (
                        <li key={h.id} className={cn(ITEM_LINE, 'flex min-h-15 items-center gap-3 px-4 py-2.5 sm:px-5')}>
                          <DayMark iso={h.effective_date.slice(0, 10)} sub="month" />
                          <div className="min-w-0 flex-1">
                            <BranchStep move={h} lang={lang} />
                            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                              <MetaParts
                                parts={[
                                  t(h.reason === 'correction' ? 'member.moveCorrection' : 'member.moveTransfer'),
                                  h.changed_by && (
                                    <span>
                                      {t('member.moveBy', { name: '' })}
                                      <bdi>{h.changed_by}</bdi>
                                    </span>
                                  ),
                                ]}
                              />
                            </p>
                          </div>
                        </li>
                      )}
                    </ByYear>
                  </Card>
                )}

                {/* الاشتراكات المدفوعة: المجموع التراكمي و تفصيله نشاطًا نشاطًا */}
                {subs?.count > 0 && (
                  <Card className="overflow-hidden pb-2">
                    <div className="px-4 pt-4 pb-1 sm:px-5">
                      <h2 className="flex items-baseline justify-between gap-3 text-[1.0625rem] font-semibold">
                        {t('member.subscriptions')}
                        <span className="shrink-0 tabular-nums">{fmtAmount(subs.total)}</span>
                      </h2>
                      <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                        <MetaParts
                          parts={[t('member.subscriptionsTotal'), t('member.subscriptionsCount', { count: subs.count })]}
                        />
                      </p>
                    </div>
                    <ByYear rows={subs.history}>
                      {(r) => (
                        <li key={r.session_id} className={ITEM_LINE}>
                          <Link
                            to={`/sessions/${r.session_id}`}
                            className="focus-ring flex min-h-15 items-center gap-3 px-4 py-2 transition-colors hover:bg-accent/40 sm:px-5"
                          >
                            <DayMark iso={r.date} sub="month" />
                            <span className="min-w-0 flex-1 text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                              <bdi>{r.title}</bdi>
                            </span>
                            <span className="shrink-0 text-[0.9375rem] tabular-nums sm:text-sm">{fmtAmount(r.amount)}</span>
                          </Link>
                        </li>
                      )}
                    </ByYear>
                  </Card>
                )}

                {/* زيارات الأهل — apart from présence on purpose: a visit is not an
                    activity the عنصر attended, it is something the قادة did for the family */}
                {member.visits?.length > 0 && (
                  <Card className="overflow-hidden pb-2">
                    <h2 className="px-4 pt-4 pb-1 text-[1.0625rem] font-semibold sm:px-5">{t('session.familyVisits')}</h2>
                    <ByYear rows={member.visits}>
                      {(v) => (
                        <li key={v.session_id} className={ITEM_LINE}>
                          <Link
                            to={`/sessions/${v.session_id}`}
                            className="focus-ring flex min-h-15 items-center gap-3 px-4 py-2 transition-colors hover:bg-accent/40 sm:px-5"
                          >
                            <DayMark iso={v.date} sub="month" />
                            <span className="min-w-0 flex-1">
                              <span className="block text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                                <bdi>{v.title}</bdi>
                              </span>
                              {v.leaders && (
                                <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                                  <bdi>{v.leaders}</bdi>
                                </span>
                              )}
                            </span>
                          </Link>
                          {/* Ce qui s'est passé chez cette famille — sous la ligne, pas dans le lien */}
                          <VisitDetails v={v} className="ps-18 pe-4 pb-3 sm:ps-19 sm:pe-5" />
                        </li>
                      )}
                    </ByYear>
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      </DetailSheet>

      <MemberFormDialog
        open={editing}
        member={member}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          reload({ quiet: true });
        }}
      />
    </div>
  );
}
