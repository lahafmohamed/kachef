import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { displayError } from '../lib/errors';
import { useFetch } from '../hooks';
import { participantName, staffRoleLabel } from '../lib/events';
import { contactPhones } from '../lib/campFile';
import { avatarName, fmtDate, fmtPhone, memberName, todayISO } from '../utils';
import DatePicker from './DatePicker';
import { Fact, telHref } from './MemberParts';
import { DayBar, PresenceTick } from './RollCall';
import {
  AddLine,
  Avatar,
  Badge,
  Button,
  Card,
  ChipRow,
  cn,
  Dialog,
  ErrorState,
  Field,
  Input,
  ITEM_LINE,
  MetaParts,
  SegmentedControl,
  Select,
  SheetTabs,
  Skeleton,
  Textarea,
  useConfirm,
  useToast,
  IconAlert,
  IconArrow,
  IconDroplet,
  IconFileText,
  IconImage,
  IconPencil,
  IconPhone,
  IconShield,
  IconTrash,
  IconUsers,
} from './ui';

// ---------- Camp prêt à partir (E1) ----------
// La fiche santé de l'عنصر, l'autorisation parentale par participant et la check-list
// sécurité du camp. Le serveur décide qui lit la santé : ce qui n'arrive pas ne s'affiche pas.

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const SCAN_MAX = 1.8 * 1024 * 1024;

/** Ce qu'un قائد doit savoir avant de partir : allergie, traitement, contre-indication, ne nage pas */
export const healthAlert = (h) => !!h && !!(h.allergies || h.treatment || h.medical_notes || h.can_swim === false);

/** Les عناصر du camp dont la fiche porte une alerte — personne pour un compte qui ne lit pas la santé */
export const campHealthAlerts = (ev) =>
  ev.health_visible ? ev.participants.filter((p) => p.consent_needed && healthAlert(p.health)) : [];

/**
 * «Prêt» ou ce qui manque : autorisations parentales et points de sécurité.
 * Rien quand le camp n'a ni عنصر inscrit ni check-list.
 */
export function readinessFacts(t, r) {
  if (!r || (!r.consent_total && !r.safety_total)) return null;
  const parts = [];
  if (r.consent_missing > 0) parts.push(t('safety.consentMissing', { count: r.consent_missing }));
  if (r.safety_total && r.safety_done < r.safety_total)
    parts.push(t('safety.safetyScore', { done: r.safety_done, total: r.safety_total }));
  return { ready: parts.length === 0, parts };
}

export function ReadinessBadge({ r, className }) {
  const { t } = useTranslation();
  const f = readinessFacts(t, r);
  if (!f) return null;
  return f.ready ? (
    <Badge variant="success" className={className}>
      <IconShield className="h-3.5 w-3.5" aria-hidden="true" />
      {t('safety.ready')}
    </Badge>
  ) : (
    <Badge variant="warning" className={cn('max-w-full whitespace-normal', className)}>
      <IconAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="first-letter:uppercase"><MetaParts parts={f.parts} /></span>
    </Badge>
  );
}

const swimLabel = (t, v) => (v === true ? t('safety.swimYes') : v === false ? t('safety.swimNo') : null);

// Ce qui fait l'alerte, dans l'ordre où on en a besoin : [libellé, texte]
const alertFacts = (t, h) =>
  [
    [t('safety.allergies'), h.allergies],
    [t('safety.treatment'), h.treatment],
    [t('safety.medicalNotes'), h.medical_notes],
  ].filter(([, v]) => v);

// Un numéro dans une ligne de texte : son bleu, et tout un pouce pour le toucher
function PhoneLink({ number }) {
  return (
    <a
      href={telHref(number)}
      dir="ltr"
      className="focus-ring relative rounded-sm font-medium whitespace-nowrap tabular-nums text-primary after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:underline"
    >
      {fmtPhone(number)}
    </a>
  );
}

/* ============================================================
   Fiche عنصر : onglet الصحة
   ============================================================ */

export function MemberHealthCard({ member }) {
  const { t } = useTranslation();
  const res = useFetch(`/members/${member.id}/health`);
  const [editing, setEditing] = useState(false);
  if (res.loading)
    return (
      <Card className="space-y-3 p-4 sm:p-5">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-16 w-full" />
      </Card>
    );
  if (res.error) return <ErrorState message={res.error} onRetry={res.errorStatus === 403 ? undefined : res.reload} />;
  const h = res.data;
  const alert = healthAlert(h);
  return (
    <Card className="space-y-4.5 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[1.0625rem] font-semibold">{t('safety.healthTitle')}</h3>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
            {h.updated_at
              ? t('safety.healthUpdated', { date: fmtDate(h.updated_at.slice(0, 10)), name: h.updated_by || '' })
              : t('safety.healthNever')}
          </p>
        </div>
        {h.can_edit && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)} className="shrink-0">
            <IconPencil />
            {t('common.edit')}
          </Button>
        )}
      </div>
      {/* L'alerte d'abord, en toutes lettres : c'est elle qu'on vient lire */}
      {alert && (
        <div className="rounded-xl bg-destructive-soft px-4 py-3.5">
          <p className="flex items-start gap-2.5 text-sm font-medium text-destructive">
            <IconAlert className="size-5 shrink-0" />
            {t('safety.alertHint')}
          </p>
          <dl className="mt-3 space-y-2.5">
            {alertFacts(t, h).map(([label, value]) => (
              <div key={label}>
                <dt className="text-[0.8125rem] text-destructive">{label}</dt>
                <dd className="mt-0.5 text-base leading-snug font-semibold break-words whitespace-pre-line">{value}</dd>
              </div>
            ))}
            {h.can_swim === false && (
              <div>
                <dt className="text-[0.8125rem] text-destructive">{t('safety.canSwim')}</dt>
                <dd className="mt-0.5 text-base leading-snug font-semibold">{t('safety.swimNo')}</dd>
              </div>
            )}
          </dl>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:gap-x-6">
        <Fact label={t('member.bloodType')}>{h.blood_type && <span dir="ltr">{h.blood_type}</span>}</Fact>
        {h.can_swim !== false && <Fact label={t('safety.canSwim')}>{swimLabel(t, h.can_swim)}</Fact>}
        {!h.allergies && <Fact label={t('safety.allergies')} />}
        {!h.treatment && <Fact label={t('safety.treatment')} />}
        {!h.medical_notes && <Fact label={t('safety.medicalNotes')} />}
        <Fact label={t('safety.emergencyName')}>{h.emergency_name && <bdi>{h.emergency_name}</bdi>}</Fact>
        <Fact label={t('safety.emergencyPhone')}>{h.emergency_phone && <PhoneLink number={h.emergency_phone} />}</Fact>
      </dl>
      {h.can_edit && (
        <HealthDialog
          open={editing}
          onClose={() => setEditing(false)}
          member={member}
          health={h}
          onSaved={(next) => res.setData(next)}
        />
      )}
    </Card>
  );
}

function HealthDialog({ open, onClose, member, health, onSaved }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [wasOpen, setWasOpen] = useState(false);
  // Reset on every opening, from what is stored
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm({
        blood_type: health.blood_type || '',
        allergies: health.allergies || '',
        treatment: health.treatment || '',
        medical_notes: health.medical_notes || '',
        can_swim: health.can_swim === true ? 'yes' : health.can_swim === false ? 'no' : 'unknown',
        emergency_name: health.emergency_name || '',
        emergency_phone: health.emergency_phone || '',
      });
      setError('');
    }
  }
  if (!form) return null;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const saved = await api.put(`/members/${member.id}/health`, {
        ...form,
        blood_type: form.blood_type || null,
        can_swim: form.can_swim === 'yes' ? true : form.can_swim === 'no' ? false : null,
      });
      toast.success(t('safety.healthSaved'));
      onSaved(saved);
      onClose();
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
      title={t('safety.healthEdit')}
      description={<bdi>{memberName(member)}</bdi>}
      size="md"
      footer={<FormFooter form="member-health-form" error={error} saving={saving} onCancel={onClose} />}
    >
      <form id="member-health-form" onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <Field label={t('member.bloodType')}>
            {(p) => (
              <Select {...p} value={form.blood_type} onChange={set('blood_type')}>
                <option value="">—</option>
                {BLOOD_TYPES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('safety.canSwim')}>
            {() => (
              <SegmentedControl
                className="flex w-full"
                label={t('safety.canSwim')}
                value={form.can_swim}
                onChange={(v) => setForm((f) => ({ ...f, can_swim: v }))}
                options={[
                  { value: 'yes', label: t('safety.swimYes') },
                  { value: 'no', label: t('safety.swimNo') },
                  { value: 'unknown', label: t('safety.swimUnknown') },
                ]}
              />
            )}
          </Field>
        </div>
        <Field label={t('safety.allergies')} hint={t('safety.allergiesHint')}>
          {(p) => <Textarea {...p} rows={2} maxLength={1000} value={form.allergies} onChange={set('allergies')} />}
        </Field>
        <Field label={t('safety.treatment')} hint={t('safety.treatmentHint')}>
          {(p) => <Textarea {...p} rows={2} maxLength={1000} value={form.treatment} onChange={set('treatment')} />}
        </Field>
        <Field label={t('safety.medicalNotes')} hint={t('safety.medicalNotesHint')}>
          {(p) => <Textarea {...p} rows={2} maxLength={2000} value={form.medical_notes} onChange={set('medical_notes')} />}
        </Field>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <Field label={t('safety.emergencyName')}>
            {(p) => <Input {...p} maxLength={120} value={form.emergency_name} onChange={set('emergency_name')} />}
          </Field>
          <Field label={t('safety.emergencyPhone')}>
            {(p) => (
              <Input
                {...p}
                type="tel"
                dir="ltr"
                inputMode="tel"
                maxLength={40}
                value={form.emergency_phone}
                onChange={set('emergency_phone')}
              />
            )}
          </Field>
        </div>
      </form>
    </Dialog>
  );
}

/** Le bas des fenêtres du dossier de camp : l'erreur, puis Annuler et Enregistrer (`save`) ; `start`, ce qui retire, à l'autre bout */
export function FormFooter({ form, error, saving, disabled, onCancel, start, save }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        {start || <span className="max-sm:hidden" />}
        <div className="flex flex-1 gap-2 sm:flex-none">
          <Button variant="outline" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={form} loading={saving} disabled={disabled}>
            {save || t('common.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Fiche camp : onglet «الجاهزية»
   ============================================================ */

const staffName = (st) => (st.leader_id ? memberName(st) : st.name);

// ---------- Appel du car : départ et retour ----------

const LEGS = ['out', 'back'];

// The chip a participant falls under: his طليعة, «sans طليعة», or the قادة and guests together
const chipOf = (p) => (p.member_id ? (p.group_id ? `g${p.group_id}` : 'none') : 'others');

// «14:32», from the server's UTC datetime('now')
function clockOf(v) {
  const d = new Date(`${String(v).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 5);
}

/** Appeler, au bout d'une ligne : l'icône seule, le nom et le numéro lus à voix haute */
function CallTile({ number, name }) {
  const { t } = useTranslation();
  return (
    <a
      href={telHref(number)}
      aria-label={t('safety.callFor', { name, number: fmtPhone(number) })}
      title={fmtPhone(number)}
      className="focus-ring relative flex size-11 shrink-0 items-center justify-center rounded-full bg-field text-primary transition-colors hover:bg-secondary"
    >
      <IconPhone className="size-4.5" />
    </a>
  );
}

/**
 * L'appel au car, téléphone en main, comme l'appel d'une séance : un tap par enfant qui
 * monte, n'importe où sur sa ligne, le compteur «32/35 à bord», la طليعة à l'écran, et les
 * manquants avec le numéro des parents à appeler. Le pointage part tout de suite au
 * serveur ; un refus le reprend.
 */
function HeadcountDialog({ ev, setEv, people, canMark, open, onClose }) {
  const { t } = useTranslation();
  const toast = useToast();
  // From the camp's last day on, the call is the return one
  const [leg, setLeg] = useState(() => (todayISO() >= ev.end_date ? 'back' : 'out'));
  const [chip, setChip] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const at = `${leg}_at`;
  const by = `${leg}_by`;

  const groups = new Map();
  for (const p of people) {
    const key = chipOf(p);
    if (!groups.has(key))
      groups.set(key, {
        value: key,
        label: key === 'none' ? t('campFile.noGroup') : key === 'others' ? t('campFile.leadersGuests') : p.group_name,
        people: [],
      });
    groups.get(key).people.push(p);
  }
  const ordered = [...groups.values()].sort(
    (x, y) =>
      (x.value[0] === 'g' ? 0 : x.value === 'none' ? 1 : 2) - (y.value[0] === 'g' ? 0 : y.value === 'none' ? 1 : 2) ||
      String(x.label).localeCompare(String(y.label), undefined, { numeric: true })
  );
  const aboardOf = (list) => list.filter((p) => p[at]).length;
  const chips =
    ordered.length > 1
      ? [
          { value: '', label: t('safety.chipAll'), count: `${aboardOf(people)}/${people.length}` },
          ...ordered.map((g) => ({ value: g.value, label: g.label, count: `${aboardOf(g.people)}/${g.people.length}` })),
        ]
      : null;
  const scope = chip && groups.has(chip) ? groups.get(chip).people : people;
  const aboard = aboardOf(scope);
  const missing = scope.filter((p) => !p[at]);
  const rows = missingOnly ? missing : scope;

  const patch = (id, fields) =>
    setEv((e) => ({ ...e, participants: e.participants.map((x) => (x.id === id ? { ...x, ...fields } : x)) }));

  async function toggle(p) {
    const done = !p[at];
    const before = { [at]: p[at], [by]: p[by] };
    patch(p.id, { [at]: done ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null, [by]: null });
    try {
      const { participant } = await api.put(`/events/${ev.id}/participants/${p.id}/checkin`, { leg, done });
      patch(p.id, { [at]: participant[at], [by]: participant[by] });
    } catch (err) {
      patch(p.id, before);
      toast.error(err.message);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('safety.headcountTitle')} size="lg" autoFocus={false}>
      {/* --gutter: the row of chips slides to the edges of the sheet, as it does on a page */}
      <div className="space-y-3 [--gutter:1rem] sm:[--gutter:0px]">
        {/* Here rather than under the title: read once, it leaves its three lines to the names */}
        <p className="-mt-3 pb-1 text-[0.8125rem] leading-snug text-muted-foreground">{t('safety.headcountHint')}</p>
        <SegmentedControl
          className="flex w-full"
          label={t('safety.headcountTitle')}
          value={leg}
          onChange={setLeg}
          options={LEGS.map((l) => ({ value: l, label: t(`safety.leg_${l}`) }))}
        />
        {/* The count stays in view while the names go by, stuck to the very top of the sheet:
            under its padding the names would show again above the count */}
        <div className="sticky -top-[1.0625rem] z-10 -mx-4 bg-card px-4 pt-3 pb-3 sm:-top-[1.3125rem] sm:-mx-5 sm:px-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-[1.625rem] font-semibold tracking-[-0.025em] tabular-nums" aria-live="polite">
              {t('safety.onBoard', { done: aboard, total: scope.length })}
            </p>
            {aboard === scope.length && scope.length > 0 && (
              <span className="text-sm font-semibold text-success">{t('safety.allAboard')}</span>
            )}
          </div>
          <DayBar value={scope.length ? (100 * aboard) / scope.length : 0} label={t('safety.headcountTitle')} className="mt-3" />
        </div>
        {chips && <ChipRow label={t('safety.chipGroup')} value={chip} onChange={setChip} options={chips} className="[&>button[aria-pressed=false]]:bg-field" />}
        <SheetTabs
          className="px-0 pt-0 sm:px-0"
          label={t('safety.headcountShow')}
          value={missingOnly ? 'missing' : ''}
          onChange={(v) => setMissingOnly(v === 'missing')}
          options={[
            { value: '', label: t('safety.chipAll'), count: scope.length },
            { value: 'missing', label: t('safety.missingShort'), count: missing.length },
          ]}
        />
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('safety.allAboard')}</p>
        ) : (
          <ul className="[--line-start:3.25rem]">
            {rows.map((p) => {
              const on = !!p[at];
              const phone = on ? null : contactPhones(p)[0];
              const name = participantName(p);
              return (
                <li
                  key={p.id}
                  title={(on && p[by]) || undefined}
                  className={cn(ITEM_LINE, 'flex min-h-14.5 items-center gap-3 py-1.5 before:inset-e-0 sm:before:inset-e-0')}
                >
                  {canMark && (
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={name}
                      onClick={() => toggle(p)}
                      className="focus-ring absolute -inset-x-2 inset-y-0.5 cursor-pointer rounded-xl transition-colors active:bg-field pointer-fine:hover:bg-accent/50"
                    />
                  )}
                  {/* The face lights up once its child is on board */}
                  <Avatar
                    photo={p.photo}
                    name={p.guest_name || avatarName(p)}
                    className={cn(
                      'pointer-events-none relative transition-[background-color,color,filter] duration-200',
                      !on && (p.photo ? 'opacity-70 grayscale' : 'bg-field text-muted-foreground')
                    )}
                  />
                  <span className="pointer-events-none relative min-w-0 flex-1">
                    <span
                      aria-hidden={canMark || undefined}
                      className="block text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-base"
                    >
                      <bdi>{name}</bdi>
                    </span>
                    {/* The طليعة on screen is already named by its chip */}
                    {!chip && (p.group_name || !p.member_id) && (
                      <span className="block text-[0.8125rem] leading-snug text-muted-foreground">
                        <bdi>{p.group_name || t('campFile.leadersGuests')}</bdi>
                      </span>
                    )}
                  </span>
                  {on && (
                    <span className="pointer-events-none relative shrink-0 text-[0.8125rem] tabular-nums text-muted-foreground">{clockOf(p[at])}</span>
                  )}
                  {phone && <CallTile number={phone.number} name={name} />}
                  <PresenceTick on={on} className="pointer-events-none" />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** Le titre d'une carte de l'onglet, où on en est au bout, et à quoi elle sert */
function CardHead({ title, count, left = false, children }) {
  return (
    <div className="px-4 pt-4 pb-1.5 sm:px-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[1.0625rem] font-semibold">{title}</h3>
        {count && (
          <span dir="ltr" className={cn('shrink-0 text-[1.0625rem] font-semibold tabular-nums', left && 'text-warning')}>
            {count}
          </span>
        )}
      </div>
      <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">{children}</p>
    </div>
  );
}

export function EventSafetyTab({ ev, setEv, canEdit, canMark, links }) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const [consentFor, setConsentFor] = useState(null);
  const [counting, setCounting] = useState(false);
  // Who boards the car: the list, without whoever was taken off it
  const headcount = ev.participants.filter((p) => !p.withdrawn_at);
  const [itemDialog, setItemDialog] = useState(null);
  const [busy, setBusy] = useState(null);
  const canAct = !!ev.can_safety;
  // Ce qui manque passe en tête, figé à l'ouverture de l'onglet : cocher un point ne fait pas
  // sauter la ligne sous le doigt
  const [doneBefore] = useState(() => new Set(ev.checklist.filter((i) => i.done_at).map((i) => i.id)));
  const checklist = [...ev.checklist].sort((a, b) => doneBefore.has(a.id) - doneBefore.has(b.id));
  const done = ev.checklist.filter((i) => i.done_at).length;
  // العلياء (18 ans et plus) n'ont pas d'autorisation parentale à fournir
  const members = ev.participants.filter((p) => p.consent_needed);
  // The list holds the فرق of this account; the count is the whole camp's
  const asked = ev.readiness?.consent_total ?? members.length;
  const received = asked - (ev.readiness?.consent_missing ?? members.filter((p) => !p.consent_at).length);
  // Missing first: the list is the one to go through before leaving
  const consentRows = [...members].sort((a, b) => !!a.consent_at - !!b.consent_at);
  // Un camp fini n'attend plus rien : ses manques se lisent, ils n'appellent plus
  const over = ev.end_date < todayISO();
  const live = !over && ev.start_date <= todayISO();

  const apply = (out) => setEv((e) => ({ ...e, ...out }));

  async function toggle(item) {
    setBusy(item.id);
    try {
      apply(await api.put(`/events/${ev.id}/checklist/${item.id}`, { done: !item.done_at }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(item) {
    const ok = await confirm({
      title: t('safety.removeItemTitle'),
      message: t('safety.removeItemMessage', { label: itemLabel(t, item) }),
      confirmLabel: t('common.delete'),
    });
    if (!ok) return;
    try {
      apply(await api.del(`/events/${ev.id}/checklist/${item.id}`));
      setItemDialog(null);
    } catch (err) {
      toast.error(err.message);
    }
  }

  const healthRows = ev.health_visible ? members.filter((p) => p.health) : [];
  const alerts = campHealthAlerts(ev);
  const blank = healthRows.filter(
    (p) => !p.health.updated_at && !p.health.blood_type && !p.health.emergency_phone
  ).length;
  // Une fiche jamais remplie n'est pas une fiche sans alerte
  const blankWord = blank > 0 && (
    <span className={cn('inline-block', !over && 'font-medium text-warning')}>{t('safety.healthBlank', { count: blank })}</span>
  );

  return (
    <>
      {!over && readinessFacts(t, ev.readiness)?.ready && (
        <p className="flex items-center gap-2.5 rounded-xl bg-success-soft px-4 py-3 text-sm font-medium text-success">
          <IconShield className="h-5 w-5 shrink-0" />
          {t('safety.ready')}
        </p>
      )}

      {/* ----- Santé : members.health ou قادة du camp. En tête : c'est ce qu'on doit savoir en premier ----- */}
      {ev.health_visible && members.length > 0 && (
        <Card className="overflow-hidden pb-2">
          <CardHead title={t('safety.healthCampTitle')}>
            {alerts.length > 0 ? (
              <MetaParts parts={[t('safety.healthAlerts', { count: alerts.length }), blankWord]} />
            ) : (
              <>
                {t('safety.noAlerts')} {blankWord}
              </>
            )}
          </CardHead>
          {alerts.length > 0 && (
            <ul className="[--line-start:4.25rem] sm:[--line-start:4.5rem]">
              {alerts.map((p) => (
                <li key={p.id} className={cn(ITEM_LINE, 'flex items-start gap-3 px-4 py-3 sm:px-5')}>
                  <Avatar photo={p.photo} name={avatarName(p)} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[1.0625rem] leading-snug font-medium sm:text-[0.9375rem]">
                      <FileLink to={links?.members && `/members/${p.member_id}`}>{memberName(p)}</FileLink>
                    </p>
                    {/* The words of the alert whole on their line, in their own direction */}
                    <dl className="mt-0.5 space-y-0.5 text-[0.9375rem] leading-snug sm:text-sm">
                      {alertFacts(t, p.health).map(([label, value]) => (
                        <div key={label} className="flex flex-wrap items-baseline gap-x-1.5">
                          <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
                          <dd dir="auto" className="min-w-0 font-semibold break-words whitespace-pre-line text-destructive">
                            {value}
                          </dd>
                        </div>
                      ))}
                      {p.health.can_swim === false && (
                        <div>
                          <dt className="sr-only">{t('safety.canSwim')}</dt>
                          <dd className="font-semibold text-destructive">{t('safety.swimNo')}</dd>
                        </div>
                      )}
                    </dl>
                    <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground">
                      <MetaParts
                        parts={[
                          p.group_name,
                          p.health.blood_type && (
                            <span title={t('member.bloodType')}>
                              <IconDroplet className="me-1 inline size-3.5 -translate-y-px" />
                              <span className="sr-only">{t('member.bloodType')} </span>
                              <span dir="ltr" className="font-medium text-foreground">
                                {p.health.blood_type}
                              </span>
                            </span>
                          ),
                          p.health.emergency_phone && (
                            <>
                              {t('safety.emergencyPhone')} <span dir="ltr">{fmtPhone(p.health.emergency_phone)}</span>
                            </>
                          ),
                        ]}
                      />
                    </p>
                  </div>
                  {p.health.emergency_phone && <CallTile number={p.health.emergency_phone} name={memberName(p)} />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* ----- Appel départ / retour ----- */}
      {headcount.length > 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4 sm:px-5">
          <div className="min-w-0">
            <h3 className="text-[1.0625rem] font-semibold">{t('safety.headcountTitle')}</h3>
            <p className="mt-0.5 text-[0.8125rem] leading-snug tabular-nums text-muted-foreground">
              <MetaParts
                parts={LEGS.map((leg) =>
                  t('safety.legCount', {
                    leg: t(`safety.leg_${leg}`),
                    done: headcount.filter((p) => p[`${leg}_at`]).length,
                    total: headcount.length,
                  })
                )}
              />
            </p>
          </div>
          {/* Pendant le camp, c'est le geste du jour */}
          <Button variant={live && canMark ? 'default' : 'secondary'} onClick={() => setCounting(true)}>
            <IconUsers />
            {t(canMark ? 'safety.headcountOpen' : 'safety.headcountView')}
          </Button>
        </Card>
      )}

      {/* ----- Check-list sécurité ----- */}
      <Card className="overflow-hidden pb-2">
        <CardHead
          title={t('safety.checklistTitle')}
          count={checklist.length > 0 && `${done}/${checklist.length}`}
          left={!over && done < checklist.length}
        >
          {t(checklist.length ? 'safety.checklistHint' : 'safety.checklistEmpty')}
        </CardHead>
        {(checklist.length > 0 || canEdit) && (
          <ul className="[--line-start:4.375rem] sm:[--line-start:4.625rem]">
            {checklist.map((item) => {
              const on = !!item.done_at;
              const label = itemLabel(t, item);
              return (
                <li key={item.id} className={cn(ITEM_LINE, 'flex min-h-14.5 items-center gap-3 px-4 py-2 sm:px-5')}>
                  {canAct && (
                    <button
                      type="button"
                      disabled={busy === item.id}
                      onClick={() => toggle(item)}
                      aria-pressed={on}
                      aria-label={label}
                      className="focus-ring absolute inset-x-1 inset-y-0.5 cursor-pointer rounded-xl transition-colors active:bg-field pointer-fine:hover:bg-accent/50"
                    />
                  )}
                  <span className="pointer-events-none relative flex w-10.5 shrink-0 justify-center">
                    <PresenceTick on={on} className={cn(!on && !over && 'ring-warning')} />
                  </span>
                  <div className="pointer-events-none relative min-w-0 flex-1">
                    <p aria-hidden={canAct || undefined} className={cn('text-[1.0625rem] leading-snug sm:text-[0.9375rem]', on ? 'text-muted-foreground' : 'font-medium')}>
                      <bdi>{label}</bdi>
                    </p>
                    <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
                      <MetaParts
                        parts={[
                          item.staff_id
                            ? t('safety.responsible', {
                                name: item.staff_name,
                                role: staffRoleLabel(t, item.staff_role, item.staff_title, ev.section),
                              })
                            : t('safety.noResponsible'),
                          on && t('safety.doneBy', { name: item.done_by, date: fmtDate(item.done_at.slice(0, 10)) }),
                        ]}
                      />
                    </p>
                  </div>
                  {canEdit && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="relative -me-2 shrink-0 text-muted-foreground"
                      aria-haspopup="dialog"
                      aria-label={`${t('common.edit')} — ${label}`}
                      title={t('common.edit')}
                      onClick={() => setItemDialog({ item })}
                    >
                      <IconPencil />
                    </Button>
                  )}
                </li>
              );
            })}
            {canEdit && <AddLine onClick={() => setItemDialog({ item: null })}>{t('safety.addItem')}</AddLine>}
          </ul>
        )}
      </Card>

      {/* ----- Autorisations parentales ----- */}
      <Card className="overflow-hidden pb-2">
        <CardHead
          title={t('safety.consentTitle')}
          count={asked > 0 && `${received}/${asked}`}
          left={!over && received < asked}
        >
          {t(asked ? 'safety.consentHint' : 'safety.consentEmpty')}
          {asked > members.length && <span className="mt-1 block">{t('event.ownBranchesOnly', { count: asked - members.length })}</span>}
        </CardHead>
        {consentRows.length > 0 && (
          <ul className="[--line-start:4.25rem] sm:[--line-start:4.5rem]">
            {consentRows.map((p) => {
              const on = !!p.consent_at;
              const name = memberName(p);
              return (
                <li key={p.id} className={cn(ITEM_LINE, 'flex min-h-14.5 items-center gap-3 px-4 py-1.5 sm:px-5')}>
                  {/* La ligne ouvre l'autorisation ; pour qui ne peut que lire, la fiche de l'عنصر */}
                  {canAct ? (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`${t('safety.consentEdit', { name })} — ${t(on ? 'safety.consentOk' : 'safety.consentNone')}`}
                      onClick={() => setConsentFor(p)}
                      className="focus-ring absolute inset-x-1 inset-y-0.5 cursor-pointer rounded-xl transition-colors active:bg-field pointer-fine:hover:bg-accent/50"
                    />
                  ) : null}
                  <Avatar photo={p.photo} name={avatarName(p)} className="pointer-events-none relative" />
                  <div className={cn('relative min-w-0 flex-1', canAct && 'pointer-events-none')}>
                    <p aria-hidden={canAct || undefined} className="text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                      <FileLink to={!canAct && links?.members && `/members/${p.member_id}`}>{name}</FileLink>
                    </p>
                    {(on || p.group_name) && (
                      <p className="text-[0.8125rem] leading-snug text-muted-foreground">
                        <MetaParts
                          parts={
                            on
                              ? [
                                  t('safety.consentReceived', { date: fmtDate(p.consent_at), name: p.consent_by || '' }),
                                  p.consent_has_scan && t('safety.scanAttached'),
                                ]
                              : [p.group_name]
                          }
                        />
                      </p>
                    )}
                  </div>
                  <PresenceTick on={on} className={cn('pointer-events-none', !on && !over && 'ring-warning')} />
                  {!canAct && <span className="sr-only">{t(on ? 'safety.consentOk' : 'safety.consentNone')}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <HeadcountDialog
        ev={ev}
        setEv={setEv}
        people={headcount}
        canMark={!!canMark}
        open={counting}
        onClose={() => setCounting(false)}
      />
      {canAct && (
        <ConsentDialog
          ev={ev}
          participant={consentFor}
          file={links?.members}
          onClose={() => setConsentFor(null)}
          onSaved={({ participant, readiness }) =>
            setEv((e) => ({
              ...e,
              readiness,
              participants: e.participants.map((x) => (x.id === participant.id ? { ...x, ...participant, consent_has_scan: !!participant.consent_has_scan } : x)),
            }))
          }
        />
      )}
      {canEdit && (
        <ChecklistItemDialog ev={ev} state={itemDialog} onClose={() => setItemDialog(null)} onSaved={apply} onRemove={remove} />
      )}
    </>
  );
}

/** Un nom qui mène à sa fiche, pour qui peut l'ouvrir ; sinon le nom seul */
function FileLink({ to, children }) {
  if (!to) return <bdi>{children}</bdi>;
  return (
    <Link to={to} className="focus-ring relative rounded-sm after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-primary hover:underline">
      <bdi>{children}</bdi>
    </Link>
  );
}

export const itemLabel = (t, item) => (item.item ? t(`safety.item.${item.item}`) : item.label);

function ConsentDialog({ ev, participant: p, file, onClose, onSaved }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [current, setCurrent] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const scanInput = useRef(null);
  if (p && current !== p.id) {
    setCurrent(p.id);
    setForm({ consent_at: p.consent_at || todayISO(), consent_by: p.consent_by || '', scan: undefined, scanName: '' });
    setError('');
  }
  if (!p && current !== null) setCurrent(null);
  if (!form) return null;

  async function send(body) {
    setSaving(true);
    setError('');
    try {
      const out = await api.put(`/events/${ev.id}/participants/${p.id}/consent`, body);
      toast.success(t('safety.consentSaved'));
      onSaved(out);
      onClose();
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  function pickScan(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > SCAN_MAX) return setError(t('safety.scanTooBig'));
    const reader = new FileReader();
    reader.onload = () => setForm((f) => ({ ...f, scan: reader.result, scanName: file.name }));
    reader.readAsDataURL(file);
  }

  async function viewScan() {
    const tab = window.open('', '_blank');
    try {
      const { scan } = await api.get(`/events/${ev.id}/participants/${p.id}/consent-scan`);
      const blob = await (await fetch(scan)).blob();
      if (tab) tab.location.href = URL.createObjectURL(blob);
    } catch (err) {
      tab?.close();
      toast.error(err.message);
    }
  }

  return (
    <Dialog
      open={!!p}
      onClose={onClose}
      title={t('safety.consentDialog')}
      description={p && <bdi>{memberName(p)}</bdi>}
      size="sm"
      footer={
        <FormFooter
          form="event-consent-form"
          error={error}
          saving={saving}
          onCancel={onClose}
          start={
            p?.consent_at && (
              <Button
                variant="destructive-ghost"
                size="icon"
                disabled={saving}
                aria-label={t('safety.consentRemove')}
                title={t('safety.consentRemove')}
                onClick={() => send({ consent_at: null })}
              >
                <IconTrash />
              </Button>
            )
          }
        />
      }
    >
      {p && (
        <form
          id="event-consent-form"
          onSubmit={(e) => {
            e.preventDefault();
            const body = { consent_at: form.consent_at, consent_by: form.consent_by || null };
            if (form.scan !== undefined) body.scan = form.scan;
            send(body);
          }}
          className="space-y-4"
        >
          <Field label={t('safety.consentDate')}>
            {(props) => (
              <DatePicker
                {...props}
                value={form.consent_at}
                onChange={(v) => setForm((f) => ({ ...f, consent_at: v?.target ? v.target.value : v }))}
                clearable={false}
                required
              />
            )}
          </Field>
          <Field label={t('safety.consentBy')} hint={t('safety.consentByHint')}>
            {(props) => (
              <Input
                {...props}
                maxLength={120}
                value={form.consent_by}
                onChange={(e) => setForm((f) => ({ ...f, consent_by: e.target.value }))}
              />
            )}
          </Field>
          <Field label={t('safety.scan')} hint={t('safety.scanHint')}>
            {(props) => (
              <div className="space-y-2">
                {/* Le champ du navigateur parle la langue du téléphone, pas celle du site :
                    un bouton l'ouvre, le nom du fichier choisi se lit à côté */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <Button
                    {...props}
                    variant="secondary"
                    aria-label={`${t('safety.scan')} — ${t('safety.pickScan')}`}
                    onClick={() => scanInput.current?.click()}
                  >
                    <IconImage />
                    {t('safety.pickScan')}
                  </Button>
                  <p role="status" className="min-w-0 flex-1 basis-32 text-sm [overflow-wrap:anywhere]">
                    <bdi>{form.scanName}</bdi>
                  </p>
                </div>
                <input ref={scanInput} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" hidden onChange={pickScan} />
                {p.consent_has_scan && form.scan === undefined && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={viewScan}>
                      <IconFileText />
                      {t('safety.viewScan')}
                    </Button>
                    <Button type="button" variant="destructive-ghost" size="sm" onClick={() => setForm((f) => ({ ...f, scan: null }))}>
                      <IconTrash />
                      {t('safety.removeScan')}
                    </Button>
                  </div>
                )}
                {form.scan === null && <p className="text-xs text-muted-foreground">{t('safety.scanWillGo')}</p>}
              </div>
            )}
          </Field>
          {file && (
            <Link
              to={`/members/${p.member_id}`}
              className="focus-ring flex min-h-12 items-center justify-between gap-3 rounded-xl bg-field px-3.5 text-sm font-semibold transition-colors hover:bg-secondary"
            >
              {t('session.openFile')}
              <IconArrow className="text-muted-foreground rtl:-scale-x-100" />
            </Link>
          )}
        </form>
      )}
    </Dialog>
  );
}

function ChecklistItemDialog({ ev, state, onClose, onSaved, onRemove }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [key, setKey] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const k = state ? state.item?.id ?? 'new' : null;
  if (k !== key) {
    setKey(k);
    if (state) {
      setForm({ label: state.item ? (state.item.item ? '' : state.item.label) : '', staff_id: state.item?.staff_id ?? '' });
      setError('');
    }
  }
  if (!form) return null;
  const item = state?.item;

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    const body = { staff_id: form.staff_id === '' ? null : Number(form.staff_id) };
    if (!item || !item.item) body.label = form.label;
    try {
      const out = item
        ? await api.put(`/events/${ev.id}/checklist/${item.id}`, body)
        : await api.post(`/events/${ev.id}/checklist`, body);
      toast.success(t('safety.itemSaved'));
      onSaved(out);
      onClose();
    } catch (err) {
      setError(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={!!state}
      onClose={onClose}
      title={item ? t('safety.editItem') : t('safety.addItem')}
      description={item?.item ? itemLabel(t, item) : undefined}
      size="sm"
      footer={
        <FormFooter
          form="event-checklist-form"
          error={error}
          saving={saving}
          onCancel={onClose}
          start={
            item && (
              <Button
                variant="destructive-ghost"
                size="icon"
                aria-label={t('safety.removeItemTitle')}
                title={t('safety.removeItemTitle')}
                onClick={() => onRemove(item)}
              >
                <IconTrash />
              </Button>
            )
          }
        />
      }
    >
      <form id="event-checklist-form" onSubmit={save} className="space-y-4">
        {(!item || !item.item) && (
          <Field label={t('safety.itemLabel')}>
            {(p) => (
              <Input
                {...p}
                required
                maxLength={200}
                value={form.label}
                onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              />
            )}
          </Field>
        )}
        <Field label={t('safety.itemResponsible')} hint={ev.staff.length ? null : t('safety.noStaffHint')}>
          {(p) => (
            <Select {...p} value={String(form.staff_id ?? '')} onChange={(e) => setForm((f) => ({ ...f, staff_id: e.target.value }))}>
              <option value="">{t('safety.noResponsible')}</option>
              {ev.staff.map((st) => (
                <option key={st.id} value={st.id}>
                  {`${staffName(st)} — ${staffRoleLabel(t, st.role, st.title, ev.section)}`}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}
