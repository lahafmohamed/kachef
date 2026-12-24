import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { displayError } from '../lib/errors';
import { useAuth, usePerms } from '../auth';
import { SECTIONS, useSection } from '../section';
import { useFetch, useUrlFilters } from '../hooks';
import { avatarName, branchName, fmtDate, fmtPhone, memberName } from '../utils';
import { personMatches } from '../lib/nameSearch';
import DatePicker from '../components/DatePicker';
import FilterSelect from '../components/FilterSelect';
import SearchInput from '../components/SearchInput';
import { PickBox, copyText } from '../components/MemberBulkBar';
import { UnderlineTabs, phoneNumbers, waHref } from '../components/MemberParts';
import {
  Avatar,
  Button,
  Card,
  CardTitle,
  ChipRow,
  DetailSheet,
  Dialog,
  EmptyState,
  ErrorState,
  ITEM_LINE,
  Input,
  Label,
  MetaParts,
  PageHeader,
  PageSheet,
  SegmentedControl,
  Select,
  Sep,
  SheetTabs,
  Skeleton,
  Textarea,
  cn,
  useConfirm,
  useToast,
  IconCheckAll,
  IconChevronDown,
  IconAlert,
  IconInbox,
  IconLink,
  IconPlus,
  IconUsers,
  IconWhatsApp,
} from '../components/ui';

/*
 * Fiches à compléter (server/memberForms.js). «À compléter»: each active عنصر (or, for the
 * admin, each قائد) whose file lacks something, with what was last sent; one tap prepares
 * the personal link and hands it to WhatsApp. «Réponses à valider»: what came back, field
 * by field, to correct, keep or leave out before it lands on the file.
 */

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const PHONE_KEYS = ['member_phone', 'father_phone', 'mother_phone', 'emergency_phone', 'phone'];
const NUMBER_KEYS = ['join_year', 'years_ghadir', 'years_total'];
const LONG_KEYS = ['allergies', 'treatment', 'education'];
// The two kinds of file: an عنصر's (his family answers) and a قائد's (he answers himself,
// the admin reviews — the قادة's files are the admin's alone)
const KINDS = {
  members: {
    api: '/member-forms',
    fk: 'member_id',
    profile: (id) => `/members/${id}`,
    recipients: [
      ['father', 'recipientFather'],
      ['mother', 'recipientMother'],
      ['member', 'recipientMember'],
    ],
    message: 'memberForms.waMessage',
    sendTitle: 'memberForms.sendTitle',
  },
  leaders: {
    api: '/leader-forms',
    fk: 'leader_id',
    profile: (id) => `/leaders/${id}`,
    recipients: [['self', 'recipientSelf']],
    message: 'memberForms.waMessageLeader',
    sendTitle: 'memberForms.sendTitleLeader',
  },
};
const LIVE = ['draft', 'sent', 'opened'];

// The tabs rest on a white sheet: with little on it, it still runs down the phone
const SHEET = 'max-sm:min-h-[calc(100dvh-12rem)]';
// A name at the head of a row, as in the members' list
const ROW_NAME = 'text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]';

// Where a link stands, in a word: coloured when it says something to know or to do
const statusTone = {
  sent: 'font-semibold text-info',
  opened: 'font-semibold text-info',
  submitted: 'font-semibold text-warning',
  applied: 'font-semibold text-success',
  confirmed: 'font-semibold text-success',
};

function FormStatus({ form, prefix = 'memberForms.status' }) {
  const { t } = useTranslation();
  const when = { opened: form.opened_at, applied: form.reviewed_at, confirmed: form.reviewed_at }[form.status] ?? form.sent_at;
  const date = fmtDate(when?.slice(0, 10));
  return (
    <span className={statusTone[form.status]}>
      {t([`${prefix}.${form.status}`, `memberForms.status.${form.status}`], { date })}
    </span>
  );
}

export default function MemberForms() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [sp, patch] = useUrlFilters();
  const isAdmin = user?.role === 'admin';
  const who = isAdmin && sp.get('who') === 'leaders' ? 'leaders' : 'members';
  // Fetched up here, one list per kind and only the one on screen: the header counts them too
  const lists = {
    members: useFetch(KINDS.members.api, { skip: who !== 'members' }),
    leaders: useFetch(KINDS.leaders.api, { skip: who !== 'leaders' }),
  };
  const people = lists[who].data?.people;
  return (
    <div className="space-y-3.5 sm:space-y-4">
      <PageHeader
        title={t('memberForms.title')}
        description={
          people?.length
            ? t('memberForms.completeOf', { count: people.filter((m) => !m.missing.length).length, total: people.length })
            : '\u00a0'
        }
        // On a phone the switch sits at the end of the figures' line, not on a row of its own
        className="max-sm:[&>p]:col-span-1 max-sm:[&>p]:self-center max-sm:*:last:col-span-1 max-sm:*:last:mt-0"
      >
        {isAdmin && (
          <SegmentedControl
            label={t('memberForms.whoLabel')}
            options={[
              { value: 'members', label: t('memberForms.whoMembers') },
              { value: 'leaders', label: t('memberForms.whoLeaders') },
            ]}
            value={who}
            onChange={(v) => patch({ who: v === 'leaders' ? 'leaders' : '', tab: '', branch: '', show: '' })}
          />
        )}
      </PageHeader>
      {/* Keyed: each kind fetches its own answers and demandes */}
      <FormsPanel key={who} kind={KINDS[who]} who={who} overview={lists[who]} />
    </div>
  );
}

function FormsPanel({ kind, who, overview }) {
  const { t } = useTranslation();
  const { has } = usePerms();
  const [sp, patch] = useUrlFilters();
  // Demandes d'inscription: a new عنصر, so the right to register one; a new قائد, the
  // admin's (the only one who sees this panel for the قادة)
  const sk = SIGNUPS[who];
  const canSignup = who === 'leaders' || has('members.create');
  const tab = ['review', 'signups'].includes(sp.get('tab')) && (sp.get('tab') !== 'signups' || canSignup) ? sp.get('tab') : 'send';
  const pending = useFetch(`${kind.api}/pending`);
  const signups = useFetch(sk.api, { skip: !canSignup });
  const sharedLinks = useFetch(sk.linkApi, { skip: !canSignup });
  const signupsPending = useFetch(`${sk.api}/pending`, { skip: !canSignup });

  const reloadAll = () => {
    overview.reload({ quiet: true });
    pending.reload({ quiet: true });
    if (canSignup) {
      signups.reload({ quiet: true });
      sharedLinks.reload({ quiet: true });
      signupsPending.reload({ quiet: true });
    }
  };

  const tabs = [
    { id: 'send', label: t('memberForms.tabSend'), count: overview.data?.people.filter((m) => m.missing.length).length },
    { id: 'review', label: t('memberForms.tabReview'), count: pending.data?.length ?? overview.data?.pending },
    ...(canSignup ? [{ id: 'signups', label: t('memberForms.tabSignups'), count: signupsPending.data?.length }] : []),
  ];

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <UnderlineTabs
        items={tabs}
        value={tab}
        onChange={(id) => patch({ tab: id === 'send' ? '' : id })}
        label={t('memberForms.title')}
        idPrefix="mf-tab"
        panelId="mf-panel"
        sticky={false}
      />
      <div id="mf-panel" role="tabpanel" aria-labelledby={`mf-tab-${tab}`}>
        {tab === 'send' ? (
          <SendList kind={kind} who={who} overview={overview} onChanged={reloadAll} onReview={() => patch({ tab: 'review' })} />
        ) : tab === 'signups' ? (
          <Signups sk={sk} list={signups} pending={signupsPending} shared={sharedLinks} onChanged={reloadAll} />
        ) : (
          <ReviewList kind={kind} pending={pending} onChanged={reloadAll} />
        )}
      </div>
    </div>
  );
}

// ---------- À compléter ----------

const isLive = (m) => !!m.form && LIVE.includes(m.form.status) && m.form.status !== 'draft';
// «Tous» takes in complete files too: a family can still check and correct them
function isIn(show, m) {
  const waiting = isLive(m) || m.form?.status === 'submitted';
  return show === 'all' || (show === 'waiting' ? waiting : m.missing.length > 0 && !waiting);
}

function SendList({ kind, who, overview, onChanged, onReview }) {
  const { t, i18n } = useTranslation();
  const [sp, patch] = useUrlFilters();
  // قادة have no فرقة: the filter is for عناصر only
  const branches = useFetch('/branches', { skip: who === 'leaders' });
  const [q, setQ] = useState('');
  const [sending, setSending] = useState(null);
  const branch = sp.get('branch') || '';
  const show = ['todo', 'waiting', 'all'].includes(sp.get('show')) ? sp.get('show') : 'todo';

  const people = overview.data?.people;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (people || []).filter(
      (m) => isIn(show, m) && (!branch || String(m.branch_id) === branch) && (!needle || personMatches(needle, m))
    );
  }, [people, branch, show, q]);

  const branchById = useMemo(() => new Map((branches.data || []).map((b) => [b.id, b])), [branches.data]);
  // How many each choice would list, whatever the search holds
  const countIn = (value, id) => people?.filter((m) => isIn(value, m) && (!id || String(m.branch_id) === id)).length;

  if (overview.error) return <ErrorState message={overview.error} onRetry={() => overview.reload()} retryLabel={t('error.retry')} />;

  const manyBranches = who === 'members' && (branches.data?.length || 0) > 1;
  const filtered = !!(q.trim() || branch);

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <div className="flex items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder={t('member.name')} className="min-w-0" autoFocusHotkey={false} />
        {manyBranches && (
          <FilterSelect
            value={branch}
            onChange={(v) => patch({ branch: v })}
            allLabel={t('member.allBranches')}
            ariaLabel={t('member.branch')}
            options={branches.data.map((b) => ({ value: String(b.id), label: branchName(b, i18n.language) }))}
            className="hidden w-auto min-w-52 rounded-xl sm:flex sm:h-10.5"
          />
        )}
      </div>
      {manyBranches && (
        <ChipRow
          className="sm:hidden"
          label={t('member.branch')}
          value={branch}
          onChange={(v) => patch({ branch: v })}
          // The فرق with nobody to list wait at the end of the row
          options={[
            { value: '', label: t('member.tabAll'), count: countIn(show) },
            ...branches.data
              .map((b) => ({ value: String(b.id), label: branchName(b, i18n.language), count: countIn(show, String(b.id)) }))
              .sort((a, b) => (a.count === 0) - (b.count === 0)),
          ]}
        />
      )}

      <PageSheet className="relative overflow-hidden" aria-busy={!people || undefined}>
        <SheetTabs
          label={t('memberForms.show')}
          options={[
            { value: 'todo', label: t('memberForms.toSend'), title: t('memberForms.showTodo'), count: countIn('todo', branch) },
            { value: 'waiting', label: t('memberForms.awaited'), title: t('memberForms.showWaiting'), count: countIn('waiting', branch) },
            { value: 'all', label: t('memberForms.showAll'), count: countIn('all', branch) },
          ]}
          value={show}
          onChange={(v) => patch({ show: v === 'todo' ? '' : v })}
        />
        {!people ? (
          <RowsSkeleton />
        ) : show === 'todo' && !people.some((m) => m.missing.length) ? (
          <EmptyState icon={<IconCheckAll className="h-6 w-6" />} title={t('memberForms.noneMissingTitle')}>
            {t(who === 'leaders' ? 'memberForms.noneMissingBodyLeaders' : 'memberForms.noneMissingBody')}
          </EmptyState>
        ) : !rows.length ? (
          <EmptyState
            icon={<IconUsers className="h-6 w-6" />}
            title={t('memberForms.noMatch')}
            action={
              filtered && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setQ('');
                    patch({ branch: '' });
                  }}
                >
                  {t('common.clearFilters')}
                </Button>
              )
            }
          >
            {/* Nothing sent yet: the place to say how it goes */}
            {!filtered &&
              show === 'waiting' &&
              t(who === 'leaders' ? 'memberForms.descriptionLeaders' : 'memberForms.description')}
          </EmptyState>
        ) : (
          <ul>
            {rows.map((m) => (
              <MemberRow
                key={m.id}
                kind={kind}
                m={m}
                // Inside one فرقة its name goes without saying
                branch={!branch && branchById.get(m.branch_id)}
                onSend={() => setSending(m)}
                onReview={onReview}
              />
            ))}
          </ul>
        )}
      </PageSheet>

      <SendDialog
        kind={kind}
        member={sending}
        onClose={() => setSending(null)}
        onChanged={onChanged}
      />
    </div>
  );
}

function RowsSkeleton() {
  return (
    <div aria-hidden="true" className="divide-y divide-border">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
          <Skeleton className="size-10.5 rounded-full sm:size-9" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-9 w-20" />
        </div>
      ))}
    </div>
  );
}

function MemberRow({ kind, m, branch, onSend, onReview }) {
  const { t, i18n } = useTranslation();
  const submitted = m.form?.status === 'submitted';
  const live = isLive(m);
  const status = m.form && <FormStatus form={m.form} />;
  const place = branch && branchName(branch, i18n.language);
  const missing = m.missing.length ? t('memberForms.missingShort', { count: m.missing.length }) : t('memberForms.complete');
  const fields = m.missing.map((k) => t(`fiche.fields.${k}`)).join(i18n.language === 'ar' ? '، ' : ', ');
  // Two lines at most under the name on a phone: where the link stands when there is one,
  // then what is missing, cut short — the dialog names every field
  const rest = status ? [missing, fields].filter(Boolean).join('\u00a0— ') : fields;
  return (
    <li className={cn(ITEM_LINE, 'group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent/40 sm:px-5')}>
      <Avatar photo={m.photo} name={avatarName(m)} className="size-10.5 sm:size-9 sm:text-xs" />
      <div className="min-w-0 flex-1">
        {/* The name is the link, and its ::after takes in the whole row, up to the button */}
        <Link
          to={kind.profile(m.id)}
          dir="auto"
          className={cn(ROW_NAME, "focus-ring rounded-sm after:absolute after:inset-0 after:content-[''] group-hover:text-primary")}
        >
          {memberName(m)}
        </Link>
        <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground sm:line-clamp-1">
          <MetaParts parts={status ? [status, place] : [place, missing]} />
          {rest && (
            <>
              <span className="max-sm:hidden">{status ? <Sep /> : '\u00a0— '}</span>
              <span className="max-sm:mt-0.5 max-sm:line-clamp-1">{rest}</span>
            </>
          )}
        </p>
      </div>
      <Button size="sm" variant="ghost" className="relative -me-2 shrink-0 text-primary" onClick={submitted ? onReview : onSend}>
        {!submitted && <IconWhatsApp className="h-4 w-4 max-sm:hidden" />}
        {t(submitted ? 'memberForms.review' : live ? 'memberForms.resend' : 'memberForms.send')}
      </Button>
    </li>
  );
}

// ---------- What the three sending dialogs share ----------

/** The message goes, and the form opens, in the language of the family. */
function LangPicker({ value, onChange }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1.5">
      <Label>{t('memberForms.language')}</Label>
      <SegmentedControl
        label={t('memberForms.language')}
        size="sm"
        options={[
          { value: 'ar', label: 'العربية' },
          { value: 'fr', label: 'Français' },
        ]}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

function MessagePreview({ lang, message, children }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1.5">
      <Label>{t('memberForms.preview')}</Label>
      <p
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        lang={lang}
        className="whitespace-pre-line break-words rounded-xl bg-field px-4 py-3 text-sm leading-relaxed"
      >
        {message}
      </p>
      {children}
    </div>
  );
}

/** Copy the message, or open it in WhatsApp — a plain link, which no popup blocker stops. */
function SendActions({ href, onCopy, onOpen }) {
  const { t } = useTranslation();
  return (
    <div className="flex justify-end gap-2">
      <Button variant="outline" onClick={onCopy} className="max-sm:flex-1 max-sm:px-3">
        <IconLink />
        {t('memberForms.copyLink')}
      </Button>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          onClick={onOpen}
          className="focus-ring ring-inset-light inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-4 text-[0.9375rem] font-semibold text-primary-foreground shadow-brand transition-[background-color,scale] duration-150 hover:bg-primary-hover active:scale-[0.97] max-sm:flex-1 max-sm:px-3 sm:h-10 sm:text-sm"
        >
          <IconWhatsApp className="h-4 w-4" />
          {t('memberForms.openWhatsApp')}
        </a>
      )}
    </div>
  );
}

/** Until when the link opens, and the way to close it before. */
function LinkLife({ expiresAt, onRevoke }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 text-[0.8125rem] text-muted-foreground">
      <span>{t('memberForms.validUntil', { date: fmtDate(expiresAt.slice(0, 10)) })}</span>
      <Button variant="destructive-ghost" size="sm" onClick={onRevoke} className="-me-3">
        {t('memberForms.revoke')}
      </Button>
    </div>
  );
}

/** The recipient the link goes to first: a parent for a child, the عنصر himself from 16. */
function defaultRecipient(m) {
  const has = (k) => phoneNumbers(m.phones[k] || '').length > 0;
  if ('self' in m.phones) return has('self') ? 'self' : null;
  const age = m.birth_date ? (Date.now() - new Date(`${m.birth_date}T00:00:00`)) / 3.15576e10 : null;
  if (age !== null && age >= 16 && has('member')) return 'member';
  return ['father', 'mother', 'member'].find(has) || null;
}

function SendDialog({ kind, member, onClose, onChanged }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [recipient, setRecipient] = useState(null);
  const [lang, setLang] = useState(i18n.language === 'fr' ? 'fr' : 'ar');
  const open = !!member;

  // Opening the dialog prepares the link (or finds the one still valid): the WhatsApp
  // button can then be a plain link, which no popup blocker stops
  useEffect(() => {
    if (!member) return;
    setForm(null);
    setError(null);
    setRecipient(member.form && LIVE.includes(member.form.status) && member.form.recipient ? member.form.recipient : defaultRecipient(member));
    setLang(member.form?.lang || (['FR', 'FRF'].includes(member.section) ? 'fr' : 'ar'));
    let alive = true;
    api
      .post(kind.api, { [kind.fk]: member.id })
      .then((f) => alive && setForm(f))
      .catch((err) => alive && setError(err));
    return () => {
      alive = false;
    };
  }, [member]); // eslint-disable-line react-hooks/exhaustive-deps -- one kind per panel

  if (!member) return <Dialog open={false} onClose={onClose} title="" />;

  const url = form?.token ? `${window.location.origin}/fiche/${form.token}` : '';
  const T = i18n.getFixedT(lang);
  const message = form
    ? T(kind.message, {
        org: T('memberForms.org'),
        name: member.first_name,
        url,
        date: new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR', { day: 'numeric', month: 'long' }).format(new Date(`${form.expires_at.slice(0, 10)}T12:00:00`)),
      })
    : '';
  const phone = recipient ? phoneNumbers(member.phones[recipient] || '')[0] : null;
  const recipients = kind.recipients.filter(([k]) => phoneNumbers(member.phones[k] || '').length);

  const markSent = (via) =>
    api
      .post(`${kind.api}/${form.id}/sent`, { recipient: via === 'whatsapp' ? recipient : null, lang })
      .then(() => onChanged())
      .catch(() => {});

  async function copy() {
    try {
      await copyText(message);
      toast.success(t('memberForms.copied'));
      markSent('copy');
    } catch {
      toast.error(t('memberForms.copyFailed'));
    }
  }

  async function revoke() {
    if (!(await confirm({ title: t('memberForms.revoke'), message: t('memberForms.revokeConfirm'), confirmLabel: t('memberForms.revoke') }))) return;
    try {
      await api.post(`${kind.api}/${form.id}/revoke`);
      toast.success(t('memberForms.revoked'));
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err.message);
    }
  }

  const errorText =
    error?.code === 'pending_review' ? t('memberForms.pendingReview')
      : error?.code === 'nothing_missing' ? t('memberForms.nothingMissing')
        : error ? error.message : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(kind.sendTitle)}
      description={
        // bdi: an Arabic name inside a French line keeps the count where it belongs
        <>
          <bdi>{memberName(member)}</bdi><Sep />
          {member.missing.length ? t('memberForms.missingCount', { count: member.missing.length }) : t('memberForms.complete')}
        </>
      }
      footer={
        form && (
          <SendActions
            href={phone && `${waHref(phone)}?text=${encodeURIComponent(message)}`}
            onCopy={copy}
            onOpen={() => markSent('whatsapp')}
          />
        )
      }
    >
      {errorText ? (
        <p role="alert" className="rounded-xl bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive">{errorText}</p>
      ) : !form ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <Label>{t('memberForms.recipient')}</Label>
            {recipients.length ? (
              <SegmentedControl
                label={t('memberForms.recipient')}
                options={recipients.map(([k, key]) => ({
                  value: k,
                  label: (
                    <span className="flex flex-col items-center leading-tight">
                      <span>{t(`memberForms.${key}`)}</span>
                      <span dir="ltr" className="whitespace-nowrap text-xs font-normal tabular-nums">
                        {fmtPhone(phoneNumbers(member.phones[k])[0])}
                      </span>
                    </span>
                  ),
                }))}
                value={recipient}
                onChange={setRecipient}
                // Three numbers side by side on a small phone: the room goes to the digits
                className="flex w-full max-sm:[&>button]:px-1"
              />
            ) : (
              <p className="text-sm text-muted-foreground">{t('memberForms.noPhone')}</p>
            )}
          </div>

          <LangPicker value={lang} onChange={setLang} />

          <MessagePreview lang={lang} message={message}>
            {member.missing.length > 0 && (
              <p className="text-[0.8125rem] leading-snug text-muted-foreground">
                {t('memberForms.asked')} : {member.missing.map((k) => t(`fiche.fields.${k}`)).join(i18n.language === 'ar' ? '، ' : ', ')}
              </p>
            )}
          </MessagePreview>

          <LinkLife expiresAt={form.expires_at} onRevoke={revoke} />
        </div>
      )}
    </Dialog>
  );
}

// ---------- Réponses à valider ----------

function ReviewList({ kind, pending, onChanged }) {
  const { t } = useTranslation();
  if (pending.error) return <ErrorState message={pending.error} onRetry={() => pending.reload()} retryLabel={t('error.retry')} />;
  return (
    <DetailSheet className={SHEET} aria-busy={!pending.data || undefined}>
      {!pending.data ? (
        <Skeleton className="h-64 w-full" />
      ) : !pending.data.length ? (
        <Card>
          <EmptyState icon={<IconInbox className="h-6 w-6" />} title={t('memberForms.noPendingTitle')}>
            {t('memberForms.noPendingBody')}
          </EmptyState>
        </Card>
      ) : (
        pending.data.map((f) => <ReviewCard key={f.id} kind={kind} f={f} onDone={onChanged} />)
      )}
    </DetailSheet>
  );
}

const blank = (v) => v === null || v === undefined || v === '';

function ReviewCard({ kind, f, onDone }) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  // Everything starts ticked — a correction was asked for on purpose; its current value
  // stands beside it, and unticking keeps the file as it is
  const [picked, setPicked] = useState(() => new Set(f.answers.map((a) => a.key)));
  const [values, setValues] = useState(() => Object.fromEntries(f.answers.map((a) => [a.key, a.value])));
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const toggle = (key) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const setValue = (key, v) => setValues((s) => ({ ...s, [key]: v }));

  async function apply() {
    if (!picked.size) {
      setError(t('memberForms.pickOne'));
      return;
    }
    setBusy('apply');
    setError(null);
    try {
      const fields = [...picked];
      await api.post(`${kind.api}/${f.id}/apply`,{ fields, values: Object.fromEntries(fields.map((k) => [k, values[k]])) });
      toast.success(t('memberForms.applied'));
      onDone();
    } catch (err) {
      setBusy(null);
      setError(err.code === 'invalid_value' ? `${t(`fiche.fields.${err.body?.field}`)} : ${t('fiche.errInvalid')}` : err.message);
    }
  }

  async function reject() {
    if (!(await confirm({ title: t('memberForms.reject'), message: t('memberForms.rejectConfirm'), confirmLabel: t('memberForms.reject') }))) return;
    setBusy('reject');
    try {
      await api.post(`${kind.api}/${f.id}/reject`);
      toast.success(t('memberForms.rejected'));
      onDone();
    } catch (err) {
      setBusy(null);
      toast.error(err.message);
    }
  }

  const show = (key, v) =>
    key === 'can_swim' ? t(v ? 'fiche.yes' : 'fiche.no')
      : key === 'marital_status' ? t(`leader.${v}`)
        : PHONE_KEYS.includes(key) ? fmtPhone(v)
          : key === 'birth_date' ? fmtDate(v)
            : v;

  return (
    // On a phone the first one starts where the sheet does, the next ones under their hairline
    <Card className="max-sm:not-first:pt-6">
      <div className="flex items-center gap-3 px-4 sm:px-5 sm:pt-5">
        <Avatar photo={f.person.photo} name={avatarName(f.person)} className="size-10.5" />
        <div className="min-w-0 flex-1">
          <Link
            to={kind.profile(f.person.id)}
            dir="auto"
            className="focus-ring relative rounded-sm text-[1.0625rem] font-semibold leading-snug [overflow-wrap:anywhere] before:absolute before:-inset-y-3 before:inset-x-0 before:content-[''] hover:text-primary"
          >
            {memberName(f.person)}
          </Link>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
            {t('memberForms.filledBy', {
              who: t(kind.fk === 'leader_id' ? 'memberForms.who.leader' : `memberForms.who.${f.respondent}`),
              date: fmtDate(f.submitted_at.slice(0, 10)),
            })}
          </p>
        </div>
      </div>

      {/* The boxes stand under the face, the answers under the name */}
      <ul className="space-y-5 px-4 pt-5 sm:px-5">
        {f.answers.map((a) => {
          const on = picked.has(a.key);
          const id = `mf${f.id}-${a.key}`;
          return (
            <li key={a.key} className="flex gap-3">
              <span className="flex w-10.5 shrink-0 justify-center self-start">
                {/* Named by the label beside it */}
                <PickBox id={`${id}-pick`} checked={on} onChange={() => toggle(a.key)} />
              </span>
              <div className="min-w-0 max-w-xl flex-1 space-y-1.5">
                <label
                  htmlFor={`${id}-pick`}
                  className={cn('flex cursor-pointer flex-wrap items-baseline gap-x-2 text-sm font-medium', !on && 'text-muted-foreground')}
                >
                  {t(`fiche.fields.${a.key}`)}
                  {!blank(a.current) && (
                    <span className="text-[0.8125rem] font-semibold text-warning">{t('memberForms.correction')}</span>
                  )}
                </label>
                <ValueEditor id={id} k={a.key} value={values[a.key]} onChange={(v) => setValue(a.key, v)} disabled={!on} />
                {!blank(a.current) && (
                  <p className="text-[0.8125rem] leading-snug text-muted-foreground">
                    {t('memberForms.current', { value: '' })}
                    <bdi className="line-through">{show(a.key, a.current)}</bdi>
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {f.hidden > 0 && (
        <p className="px-4 pt-4 text-[0.8125rem] text-muted-foreground sm:px-5">{t('memberForms.hidden', { count: f.hidden })}</p>
      )}

      {/* As wide as the answers: the buttons end where the fields do */}
      <div className="flex flex-wrap items-center justify-end gap-2 px-4 pt-5 pb-1 sm:max-w-2xl sm:px-5 sm:pb-5">
        {error && (
          <p role="alert" className="me-auto text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <Button variant="destructive-ghost" onClick={reject} loading={busy === 'reject'} disabled={!!busy}>
          {t('memberForms.reject')}
        </Button>
        <Button variant="brand" onClick={apply} loading={busy === 'apply'} disabled={!!busy}>
          {t('memberForms.apply', { count: picked.size })}
        </Button>
      </div>
    </Card>
  );
}

/** The family's answer, editable by the قائد before it lands (same rules as the server). */
function ValueEditor({ id, k, value, onChange, disabled }) {
  const { t } = useTranslation();
  if (k === 'sex')
    return (
      <SegmentedControl
        label={t('member.sex')}
        size="sm"
        options={[
          { value: 'M', label: t('member.male') },
          { value: 'F', label: t('member.female') },
        ]}
        value={value || ''}
        onChange={(v) => !disabled && onChange(v)}
      />
    );
  if (k === 'can_swim')
    return (
      <SegmentedControl
        label={t('fiche.fields.can_swim')}
        size="sm"
        options={[
          { value: 'no', label: t('fiche.no') },
          { value: 'yes', label: t('fiche.yes') },
        ]}
        value={value ? 'yes' : 'no'}
        onChange={(v) => !disabled && onChange(v === 'yes')}
        // «لا» alone is 27px wide: too little for a thumb
        className={cn('[&>button]:min-w-14', disabled && 'pointer-events-none opacity-60')}
      />
    );
  if (k === 'blood_type')
    return (
      <Select id={id} value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} className="max-w-40">
        {BLOOD_TYPES.map((b) => (
          <option key={b} value={b}>
            {b}
          </option>
        ))}
      </Select>
    );
  if (k === 'birth_date')
    return <DatePicker id={id} toYear={new Date().getFullYear()} value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} />;
  if (LONG_KEYS.includes(k))
    return <Textarea id={id} rows={1} value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} maxLength={1000} />;
  if (k === 'marital_status')
    return (
      <SegmentedControl
        label={t('fiche.fields.marital_status')}
        size="sm"
        options={[
          { value: 'single', label: t('leader.single') },
          { value: 'married', label: t('leader.married') },
        ]}
        value={value || ''}
        onChange={(v) => !disabled && onChange(v)}
        className={cn(disabled && 'pointer-events-none opacity-60')}
      />
    );
  if (NUMBER_KEYS.includes(k))
    return (
      <Input
        id={id}
        inputMode="numeric"
        dir="ltr"
        maxLength={k === 'join_year' ? 4 : 2}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
        disabled={disabled}
        className="max-w-32"
      />
    );
  return (
    <Input
      id={id}
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      {...(PHONE_KEYS.includes(k) ? { type: 'tel', inputMode: 'tel', dir: 'ltr' } : {})}
    />
  );
}

// ---------- Inscriptions ----------
// A عنصر not on the books yet: a link tied to a فرقة, the family fills the whole file,
// and a قائد checks it, picks the فرقة and registers him (server: member_signups).

const SIGNUP_LIVE = ['draft', 'sent', 'opened'];

// Who a demande registers and where it is tied: an عنصر to a فرقة, a قائد (who fills his
// own file, the admin registers him) to a قسم (server: member_signups / leader_signups)
const SIGNUPS = {
  members: { api: '/member-signups', linkApi: '/signup-links', scope: 'branch_id', createdKey: 'member_id', profile: (id) => `/members/${id}`, suffix: '' },
  leaders: { api: '/leader-signups', linkApi: '/leader-signup-links', scope: 'section', createdKey: 'leader_id', profile: (id) => `/leaders/${id}`, suffix: 'Leader' },
};
// The قائد's wording where it differs, the عنصر's otherwise
const tk = (sk, name) => (sk.suffix ? [`memberForms.${name}${sk.suffix}`, `memberForms.${name}`] : `memberForms.${name}`);

/** Where a demande can be tied, as { value, name(lang) }: the فرق I see, or the أقسام. */
function useScopes(sk) {
  const { i18n } = useTranslation();
  const { section } = useSection();
  const branches = useFetch('/branches', { skip: sk.scope !== 'branch_id' });
  return useMemo(() => {
    const list =
      sk.scope === 'branch_id'
        ? (branches.data || []).map((b) => ({ value: String(b.id), name: (lang) => branchName(b, lang) }))
        : (section ? [section] : SECTIONS).map((c) => ({ value: c, name: (lang) => i18n.getFixedT(lang)(`section.name${c}`) }));
    return { list, get: (v) => list.find((x) => x.value === String(v)) };
  }, [branches.data, section, sk.scope, i18n]);
}
const scopeBody = (sk, v) => ({ [sk.scope]: sk.scope === 'branch_id' ? Number(v) : v });

function signupMessage(T, sk, f, where, lang) {
  const url = `${window.location.origin}/fiche/${f.token}`;
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR', { day: 'numeric', month: 'long' }).format(
    new Date(`${f.expires_at.slice(0, 10)}T12:00:00`)
  );
  return T(tk(sk, f.label ? 'waSignup' : 'waSignupNoName'), {
    org: T('memberForms.org'),
    name: f.label,
    branch: where?.name(lang) ?? '',
    url,
    date,
  });
}

function Signups({ sk, list, pending, shared, onChanged }) {
  const { t, i18n } = useTranslation();
  const scopes = useScopes(sk);
  const [dialog, setDialog] = useState(null);
  const [sharedDialog, setSharedDialog] = useState(null);

  if (list.error || pending.error)
    return <ErrorState message={list.error || pending.error} onRetry={() => (list.reload(), pending.reload())} retryLabel={t('error.retry')} />;
  if (!list.data || !pending.data)
    return (
      <DetailSheet className={SHEET} aria-busy="true">
        <Skeleton className="h-64 w-full" />
      </DetailSheet>
    );
  const links = list.data.filter((f) => f.status !== 'submitted' && !f.link_id);
  const sharedById = new Map((shared.data || []).map((l) => [l.id, l]));

  return (
    <DetailSheet className={SHEET}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">{t(tk(sk, 'signupsIntro'))}</p>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          <Button variant="outline" onClick={() => setSharedDialog({ link: null })} className="max-sm:flex-1 max-sm:px-3">
            <IconLink />
            {t('memberForms.newShared')}
          </Button>
          <Button variant="brand" onClick={() => setDialog({ form: null })} className="max-sm:flex-1 max-sm:px-3">
            <IconPlus />
            {t('memberForms.newSignup')}
          </Button>
        </div>
      </div>

      {shared.data?.length > 0 && (
        <LinksCard title={t('memberForms.sharedTitle')}>
          {shared.data.map((l) => (
            <SharedLinkRow
              key={l.id}
              sk={sk}
              l={l}
              where={scopes.get(l[sk.scope])}
              onShare={() => setSharedDialog({ link: l })}
              onChanged={onChanged}
            />
          ))}
        </LinksCard>
      )}

      {/* One row per demande, opened to check it: a permanent link can bring fifty */}
      {pending.data.length > 0 && (
        <LinksCard
          title={
            <>
              {t('memberForms.pendingTitle')}{' '}
              <span className="font-medium tabular-nums text-muted-foreground">{pending.data.length}</span>
            </>
          }
          className="[--line-start:4.375rem] sm:[--line-start:4.625rem]"
        >
          {pending.data.map((f) => (
            <SignupReviewCard key={f.id} sk={sk} f={f} via={f.link_id ? sharedById.get(f.link_id) : null} scopes={scopes} onDone={onChanged} />
          ))}
        </LinksCard>
      )}

      {links.length > 0 ? (
        <LinksCard title={(shared.data?.length > 0 || pending.data.length > 0) && t('memberForms.personalTitle')}>
          {links.map((f) => {
            const where = scopes.get(f[sk.scope]);
            const name = f.label || t(tk(sk, 'signupNoName'));
            return (
              <li key={f.id} className={cn(ITEM_LINE, 'flex items-center gap-3 px-4 py-3 sm:px-5')}>
                <div className="min-w-0 flex-1">
                  {f[sk.createdKey] ? (
                    <Link
                      to={sk.profile(f[sk.createdKey])}
                      dir="auto"
                      className={cn(ROW_NAME, "focus-ring relative rounded-sm before:absolute before:-inset-y-3 before:inset-x-0 before:content-[''] hover:text-primary")}
                    >
                      {name}
                    </Link>
                  ) : (
                    <span dir="auto" className={ROW_NAME}>{name}</span>
                  )}
                  <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
                    <MetaParts
                      parts={[
                        <FormStatus form={f} prefix={`memberForms.signupStatus${sk.suffix}`} />,
                        where?.name(i18n.language),
                        f.phone && fmtPhone(f.phone),
                        t('memberForms.createdOn', { date: fmtDate(f.created_at.slice(0, 10)) }),
                      ]}
                    />
                  </p>
                </div>
                {SIGNUP_LIVE.includes(f.status) && (
                  <Button size="sm" variant="ghost" className="-me-2 shrink-0 text-primary" onClick={() => setDialog({ form: f })}>
                    <IconWhatsApp className="h-4 w-4 max-sm:hidden" />
                    {t('memberForms.resend')}
                  </Button>
                )}
              </li>
            );
          })}
        </LinksCard>
      ) : (
        !pending.data.length && !shared.data?.length && (
          <Card>
            <EmptyState icon={<IconInbox className="h-6 w-6" />} title={t('memberForms.noSignupsTitle')}>
              {t(tk(sk, 'noSignupsBody'))}
            </EmptyState>
          </Card>
        )
      )}

      <SharedLinkDialog
        sk={sk}
        open={!!sharedDialog}
        initial={sharedDialog?.link || null}
        scopes={scopes}
        onClose={() => setSharedDialog(null)}
        onChanged={onChanged}
      />

      <SignupDialog
        sk={sk}
        open={!!dialog}
        initial={dialog?.form || null}
        scopes={scopes}
        onClose={() => setDialog(null)}
        onChanged={onChanged}
      />
    </DetailSheet>
  );
}

function LinksCard({ title, className, children }) {
  return (
    <Card>
      {title && <CardTitle className="px-4 pt-4 pb-1 sm:px-5">{title}</CardTitle>}
      <ul className={cn('pb-1.5 [--line-start:1rem] sm:[--line-start:1.25rem]', className)}>{children}</ul>
    </Card>
  );
}

/** New link (فرقة or قسم, the first name, the number to send to), then the message to send. */
function SignupDialog({ sk, open, initial, scopes, onClose, onChanged }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const [form, setForm] = useState(null);
  const [draft, setDraft] = useState({ scope: '', label: '', phone: '' });
  const [lang, setLang] = useState(i18n.language === 'fr' ? 'fr' : 'ar');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setForm(initial);
    setError(null);
    setBusy(false);
    setDraft({ scope: scopes.list.length === 1 ? scopes.list[0].value : '', label: '', phone: '' });
    if (initial) setLang(initial.lang);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- reset on each opening

  async function create(e) {
    e.preventDefault();
    if (!draft.scope) {
      setError(t(tk(sk, 'pickBranch')));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const f = await api.post(sk.api, { label: draft.label, phone: draft.phone, ...scopeBody(sk, draft.scope), lang });
      setForm(f);
      onChanged();
    } catch (err) {
      setError(err.code === 'invalid phone' ? t('member.errPhone') : err.message);
    } finally {
      setBusy(false);
    }
  }

  const T = i18n.getFixedT(lang);
  const message = form?.token ? signupMessage(T, sk, form, scopes.get(form[sk.scope]), lang) : '';
  const phone = form?.phone ? phoneNumbers(form.phone)[0] : null;
  const markSent = () => api.post(`${sk.api}/${form.id}/sent`, { lang }).then(onChanged).catch(() => {});

  async function copy() {
    try {
      await copyText(message);
      toast.success(t('memberForms.copied'));
      markSent();
    } catch {
      toast.error(t('memberForms.copyFailed'));
    }
  }

  async function revoke() {
    if (!(await confirm({ title: t('memberForms.revoke'), message: t('memberForms.revokeConfirm'), confirmLabel: t('memberForms.revoke') }))) return;
    try {
      await api.post(`${sk.api}/${form.id}/revoke`);
      toast.success(t('memberForms.revoked'));
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('memberForms.newSignup')}
      description={t(tk(sk, 'newSignupHint'))}
      footer={
        form ? (
          <SendActions href={phone && `${waHref(phone)}?text=${encodeURIComponent(message)}`} onCopy={copy} onOpen={markSent} />
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} className="max-sm:flex-1">
              {t('common.cancel')}
            </Button>
            <Button variant="brand" type="submit" form="signup-form" loading={busy} className="max-sm:flex-1">
              {t('memberForms.createLink')}
            </Button>
          </div>
        )
      }
    >
      {!form ? (
        <form id="signup-form" onSubmit={create} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="sg-branch">{t(tk(sk, 'scopeLabel'))}</Label>
            <Select id="sg-branch" value={draft.scope} onChange={(e) => setDraft((d) => ({ ...d, scope: e.target.value }))}>
              <option value="" disabled>
                {t(tk(sk, 'pickBranch'))}
              </option>
              {scopes.list.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.name(i18n.language)}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sg-label">{t(tk(sk, 'signupLabel'))}</Label>
            <Input id="sg-label" autoComplete="off" maxLength={80} value={draft.label} onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sg-phone">{t(tk(sk, 'signupPhone'))}</Label>
            <Input
              id="sg-phone"
              type="tel"
              inputMode="tel"
              dir="ltr"
              placeholder="07 00 00 00 00"
              value={draft.phone}
              onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">{t('memberForms.signupPhoneHint')}</p>
          </div>
          <LangPicker value={lang} onChange={setLang} />
          {error && (
            <p role="alert" className="rounded-xl bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive">
              {error}
            </p>
          )}
        </form>
      ) : (
        <div className="space-y-5">
          <LangPicker value={lang} onChange={setLang} />
          <MessagePreview lang={lang} message={message}>
            {!phone && <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('memberForms.noPhone')}</p>}
          </MessagePreview>
          <LinkLife expiresAt={form.expires_at} onRevoke={revoke} />
        </div>
      )}
    </Dialog>
  );
}

/** A demande: every answer editable, the فرقة (or قسم) to pick, then «Inscrire». */
function SignupReviewCard({ sk, f, via, scopes, onDone }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const answers = Object.fromEntries(f.answers.map((a) => [a.key, a.value]));
  const [values, setValues] = useState(answers);
  const [scope, setScope] = useState(String(f[sk.scope]));
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  // Folded to one row until opened to check it
  const [open, setOpen] = useState(false);
  const name = [values.first_name, values.father_name, values.last_name].filter(Boolean).join(' ');
  const bodyId = `sg${f.id}-body`;

  async function apply() {
    setBusy('apply');
    setError(null);
    try {
      const r = await api.post(`${sk.api}/${f.id}/apply`, { ...scopeBody(sk, scope), values });
      toast.success(t(tk(sk, 'registered')));
      onDone();
      return r;
    } catch (err) {
      setBusy(null);
      setError(
        err.code === 'member_duplicate'
          ? t('memberForms.duplicateRefused')
          : err.code === 'leader_duplicate'
            ? t('leader.errDuplicate')
            : err.code === 'sex_outside_section'
            ? t('memberForms.sexOutside')
            : err.code === 'invalid_value'
              ? `${t(`fiche.fields.${err.body?.field}`)} : ${t('fiche.errInvalid')}`
              : err.message
      );
    }
  }

  async function reject() {
    if (!(await confirm({ title: t('memberForms.reject'), message: t(tk(sk, 'rejectSignupConfirm')), confirmLabel: t('memberForms.reject') }))) return;
    setBusy('reject');
    try {
      await api.post(`${sk.api}/${f.id}/reject`);
      toast.success(t('memberForms.rejected'));
      onDone();
    } catch (err) {
      setBusy(null);
      toast.error(err.message);
    }
  }

  return (
    <li className={ITEM_LINE}>
      <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
        <Avatar name={`${values.first_name || ''} ${values.last_name || ''}`} className="size-10.5" />
        <div className="min-w-0 flex-1">
          <span dir="auto" className={ROW_NAME}>{name}</span>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts
              parts={[
                f.duplicates.length > 0 && <span className="font-semibold text-warning">{t('memberForms.possibleDuplicate')}</span>,
                answers.birth_date && fmtDate(answers.birth_date),
                sk.suffix
                  ? t('memberForms.sentOn', { date: fmtDate(f.submitted_at.slice(0, 10)) })
                  : t('memberForms.filledBy', { who: t(`memberForms.who.${f.respondent}`), date: fmtDate(f.submitted_at.slice(0, 10)) }),
                f.link_id && (
                  <>
                    <IconLink className="me-1 inline-block size-3 align-[-0.0625rem]" />
                    {via?.label || t('memberForms.viaShared')}
                  </>
                ),
              ]}
            />
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="-me-2 shrink-0 text-primary"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
        >
          {t(open ? 'memberForms.fold' : 'memberForms.review')}
          <IconChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </Button>
      </div>

      {open && (
        // Under the name, not under the face
        <div id={bodyId} className="space-y-5 px-4 pt-1 pb-5 sm:max-w-2xl sm:ps-18.5 sm:pe-5">
          {f.duplicates.length > 0 && (
            <div className="flex gap-2.5 rounded-xl bg-warning-soft px-4 py-3 text-sm">
              <IconAlert className="mt-0.5 shrink-0 text-warning" />
              <div className="min-w-0">
                <p className="font-medium">{t(tk(sk, 'duplicateTitle'))}</p>
                <ul className="mt-1 max-sm:-mb-2">
                  {f.duplicates.map((d) => (
                    <li key={d.id}>
                      <Link
                        to={sk.profile(d.id)}
                        className="focus-ring inline-flex min-h-11 items-center rounded underline underline-offset-2 sm:min-h-0"
                      >
                        <bdi>{memberName(d)}</bdi>
                      </Link>
                      {d.birth_date && <span className="text-muted-foreground"><Sep />{fmtDate(d.birth_date)}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor={`sg${f.id}-branch`}>{t(tk(sk, 'scopeLabel'))}</Label>
            <Select id={`sg${f.id}-branch`} value={scope} onChange={(e) => setScope(e.target.value)} className="max-w-72">
              {scopes.list.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.name(i18n.language)}
                </option>
              ))}
            </Select>
          </div>

          <ul className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            {f.answers.map((a) => (
              <li key={a.key} className={cn('min-w-0 space-y-1.5', LONG_KEYS.includes(a.key) && 'sm:col-span-2')}>
                <label htmlFor={`sg${f.id}-${a.key}`} className="block text-sm font-medium">
                  {t(`fiche.fields.${a.key}`)}
                </label>
                <ValueEditor
                  id={`sg${f.id}-${a.key}`}
                  k={a.key}
                  value={values[a.key]}
                  onChange={(v) => setValues((s) => ({ ...s, [a.key]: v }))}
                />
              </li>
            ))}
          </ul>

          {f.hidden > 0 && <p className="text-[0.8125rem] text-muted-foreground">{t('memberForms.hidden', { count: f.hidden })}</p>}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {error && (
              <p role="alert" className="me-auto text-sm font-medium text-destructive">
                {error}
              </p>
            )}
            <Button variant="destructive-ghost" onClick={reject} loading={busy === 'reject'} disabled={!!busy}>
              {t('memberForms.reject')}
            </Button>
            <Button variant="brand" onClick={apply} loading={busy === 'apply'} disabled={!!busy}>
              {t(tk(sk, 'register'))}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

// ---------- Liens permanents ----------
// One link for a whole فرقة, posted in the parents' WhatsApp group: every send makes its
// own demande. Switched off and on at will (server: signup_links).

const sharedUrl = (l) => `${window.location.origin}/fiche/${l.token}`;

function sharedMessage(T, sk, l, where, lang) {
  return T(tk(sk, 'waShared'), { org: T('memberForms.org'), branch: where?.name(lang) ?? '', url: sharedUrl(l) });
}

function SharedLinkRow({ sk, l, where, onShare, onChanged }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (l.active && !(await confirm({ title: t('memberForms.disableShared'), message: t(tk(sk, 'disableSharedConfirm')), confirmLabel: t('memberForms.disableShared') })))
      return;
    setBusy(true);
    try {
      await api.put(`${sk.linkApi}/${l.id}`, { active: !l.active });
      toast.success(t(l.active ? 'memberForms.sharedDisabled' : 'memberForms.sharedEnabled'));
      onChanged();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={cn(ITEM_LINE, 'flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3 sm:px-5')}>
      <div className="min-w-0 flex-1 basis-56">
        <span dir="auto" className={cn(ROW_NAME, !l.active && 'text-muted-foreground')}>
          {l.label || where?.name(i18n.language) || t('memberForms.sharedTitle')}
        </span>
        <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
          <MetaParts
            parts={[
              <span className={cn(l.active && 'font-semibold text-success')}>
                {t(l.active ? 'memberForms.sharedActive' : 'memberForms.sharedInactive')}
              </span>,
              // Without a name of its own, the link already goes by its فرقة
              l.label && where?.name(i18n.language),
              t(tk(sk, 'sharedCounts'), { count: l.requests, registered: l.registered }),
              l.pending > 0 && (
                <span className="font-semibold text-warning">{t('memberForms.sharedPending', { count: l.pending })}</span>
              ),
            ]}
          />
        </p>
      </div>
      <div className="flex gap-2">
        {l.active && (
          <Button size="sm" variant="secondary" onClick={onShare}>
            <IconWhatsApp className="h-4 w-4 text-whatsapp" />
            {t('memberForms.share')}
          </Button>
        )}
        <Button size="sm" variant={l.active ? 'destructive-ghost' : 'secondary'} onClick={toggle} loading={busy}>
          {t(l.active ? 'memberForms.disableShared' : 'memberForms.enableShared')}
        </Button>
      </div>
    </li>
  );
}

/** New permanent link (فرقة or قسم, a name for it), then the message to post in the group. */
function SharedLinkDialog({ sk, open, initial, scopes, onClose, onChanged }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [link, setLink] = useState(null);
  const [draft, setDraft] = useState({ scope: '', label: '' });
  const [lang, setLang] = useState(i18n.language === 'fr' ? 'fr' : 'ar');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setLink(initial);
    setError(null);
    setBusy(false);
    setDraft({ scope: scopes.list.length === 1 ? scopes.list[0].value : '', label: '' });
    if (initial) setLang(initial.lang);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- reset on each opening

  async function create(e) {
    e.preventDefault();
    if (!draft.scope) {
      setError(t(tk(sk, 'pickBranch')));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setLink(await api.post(sk.linkApi, { label: draft.label, ...scopeBody(sk, draft.scope), lang }));
      onChanged();
    } catch (err) {
      // Shown inline, not through a toast: a raw server code needs the same wording
      setError(displayError(err));
    } finally {
      setBusy(false);
    }
  }

  const T = i18n.getFixedT(lang);
  const message = link ? sharedMessage(T, sk, link, scopes.get(link[sk.scope]), lang) : '';
  // The form opens in the language of the message
  const saveLang = () => link && link.lang !== lang && api.put(`${sk.linkApi}/${link.id}`, { lang }).catch(() => {});

  async function copy() {
    try {
      await copyText(message);
      toast.success(t('memberForms.copied'));
      saveLang();
    } catch {
      toast.error(t('memberForms.copyFailed'));
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('memberForms.newShared')}
      description={t(tk(sk, 'newSharedHint'))}
      footer={
        link ? (
          // No number: WhatsApp asks which chat — the parents' group
          <SendActions href={`https://wa.me/?text=${encodeURIComponent(message)}`} onCopy={copy} onOpen={saveLang} />
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} className="max-sm:flex-1">
              {t('common.cancel')}
            </Button>
            <Button variant="brand" type="submit" form="shared-form" loading={busy} className="max-sm:flex-1">
              {t('memberForms.createLink')}
            </Button>
          </div>
        )
      }
    >
      {!link ? (
        <form id="shared-form" onSubmit={create} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="sl-branch">{t(tk(sk, 'scopeLabel'))}</Label>
            <Select id="sl-branch" value={draft.scope} onChange={(e) => setDraft((d) => ({ ...d, scope: e.target.value }))}>
              <option value="" disabled>
                {t(tk(sk, 'pickBranch'))}
              </option>
              {scopes.list.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.name(i18n.language)}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-label">{t('memberForms.sharedLabel')}</Label>
            <Input
              id="sl-label"
              autoComplete="off"
              maxLength={80}
              placeholder={t(tk(sk, 'sharedLabelHint'))}
              value={draft.label}
              onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
            />
          </div>
          <LangPicker value={lang} onChange={setLang} />
          {error && (
            <p role="alert" className="rounded-xl bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive">
              {error}
            </p>
          )}
        </form>
      ) : (
        <div className="space-y-5">
          <LangPicker value={lang} onChange={setLang} />
          <MessagePreview lang={lang} message={message}>
            <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t(tk(sk, 'sharedNote'))}</p>
          </MessagePreview>
        </div>
      )}
    </Dialog>
  );
}
