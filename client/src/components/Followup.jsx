import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { displayError } from '../lib/errors';
import { useAuth, usePerms } from '../auth';
import { useFetch } from '../hooks';
import { avatarName, branchName, fmtDate, fmtPhone, memberName } from '../utils';
import DatePicker from './DatePicker';
import { phoneNumbers, telHref, waHref } from './MemberParts';
import { VisitDetails } from './VisitReport';
import {
  cn,
  Avatar,
  Button,
  Card,
  DayMark,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  ITEM_LINE,
  MetaParts,
  SegmentedControl,
  Select,
  Sep,
  Skeleton,
  Textarea,
  useConfirm,
  useToast,
  IconArrow,
  IconPencil,
  IconPhone,
  IconPlus,
  IconWhatsApp,
} from './ui';

// ---------- Suivi des absences (A2) ----------
// Le motif d'un absent ou d'un excusé, et le journal des contacts avec la famille
// (سجل المتابعة) : mêmes listes que le serveur (ABSENCE_REASONS, CONTACT_CHANNELS).

export const ABSENCE_REASONS = ['illness', 'travel', 'study', 'family', 'dropout', 'other'];
export const CONTACT_CHANNELS = ['call', 'whatsapp', 'visit', 'other'];

/** La série d'absences qui demande un appel : réglée par l'admin, 3 par défaut. */
export function useAbsenceThreshold() {
  const { user } = useAuth();
  return user?.absence_threshold ?? 3;
}

const todayISO = () => new Date().toISOString().slice(0, 10);
const daysSince = (iso) =>
  Math.max(0, Math.round((Date.parse(`${todayISO()}T12:00:00Z`) - Date.parse(`${String(iso).slice(0, 10)}T12:00:00Z`)) / 86400000));

/** Une relance prévue et pas encore échue : la ligne passe au second plan. */
export const contactSnoozed = (c) => !!c?.next_date && c.next_date > todayISO();

/** The next call: quiet while it is still to come, coloured from the day it is due. */
function NextContact({ contact }) {
  const { t } = useTranslation();
  const date = fmtDate(contact.next_date);
  return contactSnoozed(contact) ? (
    <span>{t('followup.nextOn', { date })}</span>
  ) : (
    <span className="font-semibold text-warning">{t('followup.nextDue', { date })}</span>
  );
}

/** «تواصل معه فلان قبل 3 أيام · المتابعة في 20/10» — ou «لم يُتّصل بأهله بعد». */
export function LastContactLine({ contact, className }) {
  const { t } = useTranslation();
  if (!contact)
    return <span className={cn('text-[0.8125rem] text-muted-foreground', className)}>{t('followup.notContacted')}</span>;
  const n = daysSince(contact.contacted_at);
  const when = n === 0 ? t('followup.today') : t('followup.daysAgo', { count: n });
  return (
    <span className={cn('text-[0.8125rem] text-muted-foreground', className)}>
      <MetaParts
        parts={[
          t('followup.contactedBy', { when, name: contact.contacted_by }),
          contact.next_date && <NextContact contact={contact} />,
        ]}
      />
    </span>
  );
}

/**
 * Dated rows under their year. A DayMark writes the day and the month only: this year goes
 * without saying, an older one is named above its first row.
 */
export function ByYear({ rows, dateOf = (r) => r.date, children }) {
  const years = [];
  for (const r of rows) {
    const year = dateOf(r).slice(0, 4);
    if (years.at(-1)?.year !== year) years.push({ year, rows: [] });
    years.at(-1).rows.push(r);
  }
  return years.map(({ year, rows: yrows }, i) => (
    <section key={i}>
      {year !== todayISO().slice(0, 4) && (
        <h3 className="px-4 pt-5 pb-1 text-sm font-semibold tabular-nums sm:px-5">{year}</h3>
      )}
      <ul>{yrows.map(children)}</ul>
    </section>
  ));
}

// A link standing beside Buttons of size sm: same height, same words
const linkButton =
  'focus-ring inline-flex h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-[0.8125rem] font-semibold transition-colors active:scale-[0.97] sm:h-8.5';

/** wa.me with a prefilled message to the family. */
export const waFollowupHref = (phone, text) => `${waHref(phone)}?text=${encodeURIComponent(text)}`;

export function followupMessage(t, m, absences) {
  return t('followup.waMessage', { name: m.first_name || memberName(m), count: absences || 0 });
}

/** The family's numbers, father and mother first; the عنصر's own only when neither has one. */
function familyPhones(m) {
  const parents = [
    ['father', phoneNumbers(m.father_phone)[0]],
    ['mother', phoneNumbers(m.mother_phone)[0]],
  ].filter(([, n]) => n);
  if (parents.length) return parents;
  const own = phoneNumbers(m.member_phone)[0];
  return own ? [['self', own]] : [];
}

// ---------- Saisie d'un contact ----------

const emptyContact = () => ({ contacted_at: todayISO(), channel: 'call', reason: '', note: '', next_date: '' });

/**
 * Note un contact avec la famille (ou le corrige, ou le supprime : `onDelete`). Le motif
 * «انقطاع» propose ensuite l'archivage, à qui peut archiver.
 */
export function ContactDialog({ open, member, contact, defaultChannel, onClose, onSaved, onDelete }) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const { has } = usePerms();
  const [form, setForm] = useState(emptyContact);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [openedFor, setOpenedFor] = useState(null);
  // Reset on each opening: a new contact starts from today, an edit from its line
  const key = open ? `${member?.id}:${contact?.id ?? 'new'}` : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    if (open) {
      setForm(
        contact
          ? {
              contacted_at: contact.contacted_at,
              channel: contact.channel,
              reason: contact.reason || '',
              note: contact.note || '',
              next_date: contact.next_date || '',
            }
          : { ...emptyContact(), channel: defaultChannel || 'call' }
      );
      setError('');
    }
  }
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));

  async function save(e) {
    e.preventDefault();
    if (form.next_date && form.next_date < form.contacted_at) return setError(t('followup.errNextDate'));
    setSaving(true);
    setError('');
    const body = { ...form, reason: form.reason || null, next_date: form.next_date || null };
    try {
      const saved = contact
        ? await api.put(`/members/${member.id}/contacts/${contact.id}`, body)
        : await api.post(`/members/${member.id}/contacts`, body);
      toast.success(t('followup.saved'));
      onSaved?.(saved);
      onClose();
      if (!contact && saved.reason === 'dropout' && has('members.delete') && member.status !== 'archived') {
        const ok = await confirm({
          title: t('followup.archiveTitle'),
          message: t('followup.archiveMessage', { name: memberName(member) }),
          confirmLabel: t('followup.archiveConfirm'),
        });
        if (ok) {
          // The dialog is closed by now: a refusal goes to a toast, not to its hidden error line
          try {
            await api.del(`/members/${member.id}`);
            toast.success(t('followup.archived'));
            onSaved?.(saved, { archived: true });
          } catch (err) {
            toast.error(err);
          }
        }
      }
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={contact ? t('followup.editTitle') : t('followup.newTitle')}
      description={member ? memberName(member) : ''}
      size="sm"
    >
      <form onSubmit={save} className="space-y-4">
        <Field label={t('followup.date')}>
          {(p) => <DatePicker {...p} value={form.contacted_at} onChange={set('contacted_at')} clearable={false} required />}
        </Field>
        <Field label={t('followup.channelLabel')}>
          {() => (
            <SegmentedControl
              className="w-full"
              columns={2}
              label={t('followup.channelLabel')}
              value={form.channel}
              onChange={(v) => setForm((f) => ({ ...f, channel: v }))}
              options={CONTACT_CHANNELS.map((c) => ({ value: c, label: t(`followup.channel.${c}`) }))}
            />
          )}
        </Field>
        <Field label={t('followup.reasonLabel')}>
          {(p) => (
            <Select {...p} value={form.reason} onChange={set('reason')}>
              <option value="">{t('followup.reasonNone')}</option>
              {ABSENCE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`followup.reason.${r}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('followup.note')}>
          {(p) => <Textarea {...p} rows={3} maxLength={1000} value={form.note} onChange={set('note')} />}
        </Field>
        <Field label={t('followup.nextDate')} hint={t('followup.nextDateHint')}>
          {(p) => <DatePicker {...p} value={form.next_date} onChange={set('next_date')} />}
        </Field>
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {contact && onDelete && (
            <Button type="button" variant="destructive-ghost" className="me-auto px-2.5 sm:px-3" onClick={() => onDelete(contact)}>
              {t('common.delete')}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="brand" loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------- Fil de la fiche عنصر ----------

/**
 * سجل المتابعة on the member's file: every contact with the family and every زيارة
 * الأهل, newest first, with a WhatsApp message ready to send.
 */
export function FollowupLog({ member, absences, onArchived }) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const { has } = usePerms();
  const res = useFetch(`/members/${member.id}/contacts`);
  const [dialog, setDialog] = useState(null);
  const canWrite = !!res.data?.can_write;
  const phones = has('members.contact') ? familyPhones(member) : [];

  async function remove(c) {
    if (!(await confirm({ title: t('common.delete'), message: t('followup.confirmDelete') }))) return;
    try {
      await api.del(`/members/${member.id}/contacts/${c.id}`);
      setDialog(null);
      res.reload({ quiet: true });
    } catch (err) {
      toast.error(err.message);
    }
  }

  const feed = [
    ...(res.data?.items || []).map((c) => ({ ...c, kind: 'contact', date: c.contacted_at })),
    ...(res.data?.visits || []).map((v) => ({ ...v, kind: 'visit', id: `v${v.session_id}` })),
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)));

  return (
    <Card className="overflow-hidden">
      {(canWrite || phones.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 pb-2 sm:px-5">
          {canWrite && (
            <Button variant="brand" size="sm" onClick={() => setDialog({})}>
              <IconPlus className="h-4 w-4" />
              {t('followup.add')}
            </Button>
          )}
          {phones.map(([who, n]) => {
            const label = t('followup.waTo', { who: t(`dashboard.followup.${who}`) });
            return (
              <a
                key={who}
                href={waFollowupHref(n, followupMessage(t, member, absences))}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                title={fmtPhone(n)}
                className={cn(linkButton, 'bg-field hover:bg-whatsapp/15')}
              >
                <IconWhatsApp className="h-4 w-4 text-whatsapp" />
                {/* On a phone the logo says «WhatsApp»: the three gestures then hold on one line */}
                <span className="max-sm:hidden">{label}</span>
                <span className="sm:hidden">{t(`dashboard.followup.${who}`)}</span>
              </a>
            );
          })}
        </div>
      )}
      {res.loading ? (
        <div className="space-y-5 px-4 pt-3 pb-5 sm:px-5">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-9 w-11" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : res.error ? (
        <div className="px-4 pt-2 pb-4 sm:px-5 sm:pb-5">
          <ErrorState message={res.error} onRetry={res.reload} retryLabel={t('error.retry')} />
        </div>
      ) : feed.length === 0 ? (
        <EmptyState icon={<IconPhone className="h-6 w-6" />} title={t('followup.empty')}>
          {t('followup.emptyHint')}
        </EmptyState>
      ) : (
        <div className="pb-2">
          <ByYear rows={feed}>
            {(e) => (
              <li key={e.id} className={cn(ITEM_LINE, 'flex items-start gap-3 px-4 py-3 sm:px-5')}>
                <DayMark iso={e.date} sub="month" className="pt-0.5" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
                    {e.kind === 'visit' ? (
                      <Link to={`/sessions/${e.session_id}`} className="focus-ring relative rounded before:absolute before:-inset-y-2.5 before:inset-x-0 hover:underline">
                        <bdi>{e.title}</bdi>
                      </Link>
                    ) : (
                      t(`followup.channel.${e.channel}`)
                    )}
                    {e.reason && (
                      <>
                        <Sep />
                        <span className={cn(e.reason === 'dropout' && 'text-destructive')}>{t(`followup.reason.${e.reason}`)}</span>
                      </>
                    )}
                  </p>
                  {e.note && (
                    <p className="text-[0.9375rem] leading-normal whitespace-pre-line [overflow-wrap:anywhere] sm:text-sm">
                      <bdi>{e.note}</bdi>
                    </p>
                  )}
                  <p className="text-[0.8125rem] text-muted-foreground">
                    <MetaParts
                      parts={[
                        e.kind === 'visit' && t('followup.channel.visit'),
                        e.kind === 'visit' ? e.leaders : e.contacted_by,
                        e.next_date && <NextContact contact={e} />,
                      ]}
                    />
                  </p>
                  {e.kind === 'visit' && <VisitDetails v={e} className="pt-1" />}
                </div>
                {e.can_edit && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="-me-2.5 -mt-1.5 text-muted-foreground"
                    aria-label={t('common.edit')}
                    onClick={() => setDialog({ contact: e })}
                  >
                    <IconPencil className="h-4 w-4" />
                  </Button>
                )}
              </li>
            )}
          </ByYear>
        </div>
      )}
      <ContactDialog
        open={!!dialog}
        member={member}
        contact={dialog?.contact}
        onDelete={remove}
        onClose={() => setDialog(null)}
        onSaved={(_, opts) => {
          res.reload({ quiet: true });
          if (opts?.archived) onArchived?.();
        }}
      />
    </Card>
  );
}

// ---------- Liste de suivi (tableau de bord, onglet متابعة de la فرقة) ----------

/**
 * عناصر whose absences reached the threshold: their streak, when they last came, who
 * last called the family — and the call, the WhatsApp message, the note of the call.
 * A row whose follow-up is planned and not yet due goes to the end, in the quiet ink.
 */
export function FollowupList({ items, initial = 5, onChanged, moreLink = '/members?follow=1' }) {
  const { t, i18n } = useTranslation();
  const { has } = usePerms();
  const [all, setAll] = useState(false);
  const [logging, setLogging] = useState(null);
  // Contacts noted here, shown at once without reading the whole list back
  const [noted, setNoted] = useState({});
  const listId = useId();
  if (!items?.length) return <p className="py-2 text-sm text-muted-foreground">{t('followup.none')}</p>;
  items = items.map((m) => (noted[m.id] ? { ...m, last_contact: noted[m.id] } : m));
  const ordered = [...items.filter((m) => !contactSnoozed(m.last_contact)), ...items.filter((m) => contactSnoozed(m.last_contact))];
  const shown = all ? ordered : ordered.slice(0, initial);
  const canLog = has('members.followup');

  return (
    <div>
      <ul id={listId} className="divide-y divide-border">
        {shown.map((m) => {
          const name = memberName(m);
          const phones = familyPhones(m);
          const snoozed = contactSnoozed(m.last_contact);
          return (
            <li key={m.id} className="flex items-start gap-3 py-3">
              <Avatar name={avatarName(m)} className="size-10.5 max-[359px]:hidden sm:size-9" />
              {/* The gestures fall under the words, not under the face, once there is no room beside them */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2.5">
                <Link
                  to={`/members/${m.id}?tab=followup`}
                  className="focus-ring min-w-0 flex-1 basis-48 rounded-md text-[0.8125rem] text-muted-foreground"
                >
                  <span
                    className={cn(
                      'mb-0.5 block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]',
                      !snoozed && 'text-foreground'
                    )}
                  >
                    <bdi>{name}</bdi>
                  </span>
                  <span className="block">
                    <MetaParts parts={[branchName(m, i18n.language), m.group_name]} />
                  </span>
                  <span className="block">
                    <MetaParts
                      parts={[
                        <span className={cn('font-semibold', !snoozed && 'text-destructive')}>
                          {t('member.consecutiveAbsences', { count: m.absences })}
                        </span>,
                        m.last_present !== undefined && (
                          <span>
                            {m.last_present
                              ? t('dashboard.followup.lastPresent', { date: fmtDate(m.last_present) })
                              : t('dashboard.followup.never')}
                          </span>
                        ),
                      ]}
                    />
                  </span>
                  <LastContactLine contact={m.last_contact} className="block" />
                </Link>
                <div className="flex flex-wrap gap-1.5">
                  {phones.map(([who, n]) => {
                    const label = t(`dashboard.followup.${who}`);
                    return (
                      <a
                        key={who}
                        href={telHref(n)}
                        aria-label={`${label} — ${t(`dashboard.followup.call${who === 'self' ? 'Self' : who === 'father' ? 'Father' : 'Mother'}`, { name })}`}
                        title={fmtPhone(n)}
                        className={cn(
                          linkButton,
                          'inset-ring inset-ring-border bg-card shadow-xs hover:bg-accent hover:text-accent-foreground'
                        )}
                      >
                        <IconPhone className="h-3.5 w-3.5 max-sm:hidden" />
                        {label}
                      </a>
                    );
                  })}
                  {phones[0] && (
                    <a
                      href={waFollowupHref(phones[0][1], followupMessage(t, m, m.absences))}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${t('member.whatsapp')} — ${name}`}
                      title={fmtPhone(phones[0][1])}
                      className={cn(
                        linkButton,
                        'inset-ring inset-ring-border w-11 bg-card px-0 text-whatsapp shadow-xs hover:bg-whatsapp/10 sm:w-8.5'
                      )}
                    >
                      <IconWhatsApp className="h-4 w-4" />
                    </a>
                  )}
                  {canLog && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`${t('followup.log')} — ${name}`}
                      onClick={() => setLogging(m)}
                    >
                      <IconPlus className="h-3.5 w-3.5 max-sm:hidden" />
                      {t('followup.log')}
                    </Button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
        {ordered.length > initial && (
          <Button
            variant="ghost"
            size="sm"
            className="-ms-3"
            aria-expanded={all}
            aria-controls={listId}
            onClick={() => setAll((v) => !v)}
          >
            {all ? t('dashboard.followup.showLess') : t('dashboard.followup.showAll', { count: ordered.length })}
          </Button>
        )}
        {moreLink && (
          <Link
            to={moreLink}
            className="focus-ring inline-flex min-h-11 items-center gap-1 rounded text-sm font-medium text-primary hover:underline sm:min-h-0"
          >
            {t('dashboard.followup.openMembers')}
            <IconArrow className="h-3.5 w-3.5 rtl:rotate-180" />
          </Link>
        )}
      </div>
      <ContactDialog
        open={!!logging}
        member={logging}
        onClose={() => setLogging(null)}
        onSaved={(c) => {
          setNoted((n) => ({ ...n, [c.member_id]: c }));
          onChanged?.();
        }}
      />
    </div>
  );
}

/** The «متابعة» tab of a فرقة: its عناصر to follow, as on the dashboard. */
export function BranchFollowup({ branchId }) {
  const { t } = useTranslation();
  const threshold = useAbsenceThreshold();
  const res = useFetch(`/members?follow=1&branch=${branchId}`);
  if (res.loading)
    return (
      <Card className="space-y-5 p-4 sm:p-5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-10.5 rounded-full sm:size-9" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ))}
      </Card>
    );
  if (res.error) return <ErrorState message={res.error} onRetry={res.reload} retryLabel={t('error.retry')} />;
  const items = (res.data || []).map((m) => ({
    ...m,
    absences: m.attendance?.absences,
    last_present: m.attendance?.last_present ?? null,
  }));
  return (
    <Card className="px-4 pt-4 pb-2 sm:px-5">
      <p className="text-sm text-muted-foreground">{t('followup.branchHint', { count: threshold })}</p>
      {items.length === 0 ? (
        <EmptyState icon={<IconPhone className="h-6 w-6" />} title={t('followup.branchEmpty')}>
          {t('followup.branchEmptyHint', { count: threshold })}
        </EmptyState>
      ) : (
        <FollowupList
          items={items}
          initial={50}
          moreLink={`/members?follow=1&branch=${branchId}`}
          onChanged={() => res.reload({ quiet: true })}
        />
      )}
    </Card>
  );
}
