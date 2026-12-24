import { displayError } from '../lib/errors';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { useFetch } from '../hooks';
import { fmtAmount } from '../utils';
import { useAuth } from '../auth';
import NewBranchDialog, { AllAgesToggle } from '../components/NewBranchDialog';
import EvalFormsPanel from '../components/EvalForms';
import SectionField from '../components/SectionField';
import MatalibCatalogDialog from '../components/MatalibCatalog';
import {
  cn,
  Button,
  CardContent,
  ENTRY_LINE,
  ENTRY_TAP,
  EmptyState,
  ErrorState,
  HeaderAction,
  ITEM_LINE,
  IconTile,
  Input,
  Label,
  MetaParts,
  PageHeader,
  PageSheet,
  SegmentedControl,
  Select,
  SheetTabs,
  Skeleton,
  useConfirm,
  useTheme,
  useToast,
  IconAward,
  IconChevronDown,
  IconClipboard,
  IconCoins,
  IconMoon,
  IconPencil,
  IconPin,
  IconPlus,
  IconSettings,
  IconStar,
  IconSun,
  IconThemeAuto,
  IconTrash,
  IconUserCheck,
  IconUsers,
} from '../components/ui';

// A link may point at one section (/settings#leader-matalib): that one starts open
const hashTargets = (id) => !!id && typeof window !== 'undefined' && window.location.hash === `#${id}`;

/** The sections of one theme («Moi», «Le groupe»…), under its name. */
function SettingsGroup({ title, children }) {
  const titleId = useId();
  return (
    <div role="group" aria-labelledby={titleId}>
      <p id={titleId} className="px-4 pt-6 pb-1 text-sm font-semibold sm:px-5">
        {title}
      </p>
      <div className="sm:[--line-start:4.625rem]">{children}</div>
    </div>
  );
}

/**
 * One line of the settings that unfolds in place. Every section starts closed, so
 * the page opens as a short list of what can be configured instead of a wall of
 * forms. The body stays mounted while folded — its data loads once and a
 * half-typed value survives — and `inert` keeps it out of the tab order and
 * away from screen readers until it is opened again.
 * `value`: what is set today («Clair · Français»), said instead of `description` once known.
 */
function SettingsSection({ id, icon, tint, title, description, value, open: openProp, onOpenChange, children }) {
  const [openState, setOpenState] = useState(() => hashTargets(id));
  const open = openProp ?? openState;
  const setOpen = onOpenChange ?? setOpenState;
  const bodyId = useId();
  const titleId = useId();
  const descriptionId = useId();
  const headingRef = useRef(null);

  // Arrived from a link to this section (/settings#dues-rates): it opens, and comes
  // into view once the page has laid out
  useEffect(() => {
    if (!hashTargets(id)) return undefined;
    const frame = requestAnimationFrame(() => headingRef.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [id]);

  const line = value || description;
  return (
    <div className={ITEM_LINE}>
      <h2 id={id} ref={headingRef} className="scroll-mt-20">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          // The name is the title alone; the line under it describes
          aria-labelledby={titleId}
          aria-describedby={line ? descriptionId : undefined}
          onClick={() => setOpen(!open)}
          className={cn(ENTRY_LINE, ENTRY_TAP, 'group min-h-16.5')}
        >
          <IconTile tint={tint}>{icon}</IconTile>
          <span className="min-w-0 flex-1">
            <span id={titleId} className="block text-[1.0625rem] font-medium leading-snug sm:text-[0.9375rem]">
              {title}
            </span>
            {/* What it is set to, or what is inside: a closed list still says where each thing is */}
            {line && (
              <span id={descriptionId} className="mt-0.5 block text-[0.8125rem] font-normal leading-snug text-muted-foreground">
                {line}
              </span>
            )}
          </span>
          <IconChevronDown
            className={cn(
              'size-4.5 shrink-0 text-muted-foreground transition-[color,rotate] duration-200 ease-(--ease-out-soft) group-hover:text-foreground',
              open && 'rotate-180'
            )}
          />
        </button>
      </h2>
      {/* 0fr → 1fr folds to the body's real height without measuring it.
          Clipped with overflow: clip where supported — hidden would turn this
          wrapper into a scroll container and trap the branches' sticky Save
          bar inside it. Safari < 16 falls back to hidden. `relative` makes it
          the containing block of absolutely placed descendants (sr-only
          labels): otherwise they escape the clip and keep a folded page
          scrolling into blank space. */}
      <div
        id={bodyId}
        className={cn(
          'grid grid-cols-1 transition-[grid-template-rows] duration-200 ease-(--ease-out-soft)',
          open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
        )}
      >
        <div inert={!open} className="relative min-h-0 overflow-hidden supports-[overflow:clip]:overflow-clip">
          {children}
        </div>
      </div>
    </div>
  );
}

// The lists inside a section run to the sheet's edges; their hairlines start under the text
const BODY_LIST = '-mx-4 [--line-start:1rem] sm:-mx-5 sm:[--line-start:1.25rem]';
const BODY_ROW = cn(ITEM_LINE, 'flex min-h-13 items-center gap-1 ps-4 pe-1.5 sm:ps-5 sm:pe-2.5');

/**
 * لائحة مطالب فرقة القادة — the one followed on بطاقة تقدم القائد, year after year.
 * It lives in the base because its content is agreed with السيد علي and will change.
 */
function LeaderMatalibCard() {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useFetch('/leader-matalib');
  const [form, setForm] = useState({ number: '', label: '' });
  const [saving, setSaving] = useState(false);

  const list = data || [];
  const nextNumber = list.reduce((n, m) => Math.max(n, m.number), 0) + 1;

  async function add(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/leader-matalib', {
        number: Number(form.number || nextNumber),
        label: form.label,
      });
      setForm({ number: '', label: '' });
      reload({ quiet: true });
      toast.success(t('settings.matlabCreated'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(m) {
    if (!(await confirm({ confirmLabel: t('common.delete'), title: t('common.delete'), message: t('settings.confirmDeleteMatlab') }))) return;
    try {
      await api.del(`/leader-matalib/${m.id}`);
      reload({ quiet: true });
      toast.success(t('settings.matlabDeleted'));
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  return (
    <SettingsSection
      id="leader-matalib"
      icon={<IconAward />}
      tint={1}
      title={t('settings.leaderMatalib')}
      description={t('settings.summary.leaderMatalib')}
      value={data && (list.length ? t('settings.matalibCount', { count: list.length }) : t('settings.noLeaderMatalib'))}
    >
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('settings.leaderMatalibHint')}</p>
        {error ? (
          <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
        ) : loading ? (
          <Skeleton className="h-24 rounded-xl" />
        ) : list.length === 0 ? (
          <EmptyState title={t('settings.noLeaderMatalib')} className="gap-1 rounded-xl bg-field px-4 py-6">
            {t('settings.noLeaderMatalibHint')}
          </EmptyState>
        ) : (
          <ul className={BODY_LIST}>
            {list.map((m) => (
              <li key={m.id} className={BODY_ROW}>
                <span className="w-9 shrink-0 text-[0.9375rem] font-semibold tabular-nums text-muted-foreground">{m.number}</span>
                <span className="min-w-0 flex-1 py-2 text-[0.9375rem] leading-snug [overflow-wrap:anywhere] sm:text-sm">
                  <bdi>{m.label}</bdi>
                </span>
                <Button
                  variant="destructive-ghost"
                  size="icon"
                  onClick={() => remove(m)}
                  aria-label={`${t('common.delete')} — ${m.label}`}
                  title={t('common.delete')}
                  className="shrink-0"
                >
                  <IconTrash />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={add} className="flex flex-wrap items-end gap-x-2 gap-y-3 rounded-xl bg-field p-4">
          <div className="w-20 space-y-1.5">
            <Label htmlFor="lm_number">{t('settings.matlabNumber')}</Label>
            <Input
              id="lm_number"
              type="number"
              inputMode="numeric"
              min="1"
              placeholder={String(nextNumber)}
              value={form.number}
              onChange={(e) => setForm((f) => ({ ...f, number: e.target.value }))}
            />
          </div>
          <div className="min-w-48 flex-1 space-y-1.5">
            <Label htmlFor="lm_label">{t('settings.matlabLabel')}</Label>
            <Input
              id="lm_label"
              required
              autoComplete="off"
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
            />
          </div>
          <Button type="submit" variant="outline" loading={saving} className="max-sm:w-full">
            {!saving && <IconPlus />}
            {t('settings.newMatlab')}
          </Button>
        </form>
      </CardContent>
    </SettingsSection>
  );
}

/**
 * لوائح مكان السكن والمدارس — the values registration picks from. They live here
 * because a quartier typed by hand ends up spelled three ways, and each spelling
 * becomes its own filter entry holding a third of the people who live there.
 */
const LOOKUP_KINDS = [
  { key: 'residence_abidjan', label: 'settings.lookupAbidjan' },
  { key: 'residence_lebanon', label: 'settings.lookupLebanon' },
  { key: 'school', label: 'settings.lookupSchool' },
];

function LookupListsCard() {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useFetch('/lookups');
  const [kind, setKind] = useState(LOOKUP_KINDS[0].key);
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  // id of the row being renamed, plus its draft text
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');

  const list = data?.[kind] || [];

  async function add(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/lookups', { kind, label });
      setLabel('');
      reload({ quiet: true });
      toast.success(t('settings.lookupCreated'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  async function rename(v) {
    if (!draft.trim() || draft.trim() === v.label) return setEditing(null);
    try {
      await api.put(`/lookups/${v.id}`, { label: draft.trim() });
      setEditing(null);
      reload({ quiet: true });
      toast.success(t('settings.lookupRenamed'));
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  async function remove(v) {
    const message = v.usage_count
      ? t('settings.confirmDeleteLookupInUse', { count: v.usage_count })
      : t('settings.confirmDeleteLookup');
    if (!(await confirm({ confirmLabel: t('common.delete'), title: t('common.delete'), message }))) return;
    try {
      await api.del(`/lookups/${v.id}`);
      reload({ quiet: true });
      toast.success(t('settings.lookupDeleted'));
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  return (
    <SettingsSection
      id="lookups"
      icon={<IconPin />}
      tint={4}
      title={t('settings.lookups')}
      description={t('settings.summary.lookups')}
      value={
        data && (
          <MetaParts
            parts={[
              t('settings.addressCount', {
                count: (data.residence_abidjan || []).length + (data.residence_lebanon || []).length,
              }),
              t('settings.schoolCount', { count: (data.school || []).length }),
            ]}
          />
        )
      }
    >
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('settings.lookupsHint')}</p>
        <div>
          <SheetTabs
            label={t('settings.lookups')}
            options={LOOKUP_KINDS.map((k) => ({
              value: k.key,
              label: t(k.label),
              count: (data?.[k.key] || []).length,
            }))}
            value={kind}
            onChange={(v) => {
              setKind(v);
              setEditing(null);
            }}
            className="-mx-4 border-b border-border pt-0 sm:-mx-5"
          />

          {error ? (
            <div className="pt-4">
              <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
            </div>
          ) : loading ? (
            <Skeleton className="mt-4 h-24 rounded-xl" />
          ) : list.length === 0 ? (
            <EmptyState title={t('settings.noLookup')} className="gap-1 px-4 pt-8 pb-4">
              {t('settings.noLookupHint')}
            </EmptyState>
          ) : (
            <ul className={BODY_LIST}>
              {list.map((v) => (
                <li key={v.id} className={editing === v.id ? ITEM_LINE : cn(BODY_ROW, 'ps-0 sm:ps-0')}>
                  {editing === v.id ? (
                    <div className="flex flex-wrap items-center gap-2 bg-field px-4 py-3 sm:px-5">
                      <Input
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') rename(v);
                          if (e.key === 'Escape') setEditing(null);
                        }}
                        aria-label={t('settings.lookupLabel')}
                        className="min-w-40 flex-1"
                      />
                      <Button size="sm" onClick={() => rename(v)}>
                        {t('common.save')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                        {t('common.cancel')}
                      </Button>
                    </div>
                  ) : (
                    <>
                      {/* The line renames; what a delete would leave behind is said before it is tapped */}
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(v.id);
                          setDraft(v.label);
                        }}
                        aria-label={`${t('common.edit')} — ${v.label}`}
                        aria-describedby={v.usage_count > 0 ? `lookup-${v.id}-use` : undefined}
                        className={cn(ENTRY_LINE, ENTRY_TAP, 'min-h-13 py-2')}
                      >
                        <span className="min-w-0 flex-1 leading-snug">
                          {/* A long school name wraps instead of losing its end */}
                          <span className="block [overflow-wrap:anywhere] sm:text-sm">
                            <bdi>{v.label}</bdi>
                          </span>
                          {v.usage_count > 0 && (
                            <span id={`lookup-${v.id}-use`} className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                              {t('member.rosterCount', { count: v.usage_count })}
                            </span>
                          )}
                        </span>
                        <IconPencil className="size-4 shrink-0 text-muted-foreground" />
                      </button>
                      <Button
                        variant="destructive-ghost"
                        size="icon"
                        onClick={() => remove(v)}
                        aria-label={`${t('common.delete')} — ${v.label}`}
                        title={t('common.delete')}
                        className="shrink-0"
                      >
                        <IconTrash />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <form onSubmit={add} className="flex flex-wrap items-end gap-x-2 gap-y-3 rounded-xl bg-field p-4">
          <div className="min-w-48 flex-1 space-y-1.5">
            <Label htmlFor="lookup_label">{t('settings.lookupLabel')}</Label>
            <Input
              id="lookup_label"
              required
              autoComplete="off"
              placeholder={t('settings.lookupPlaceholder')}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" loading={saving} className="max-sm:w-full">
            {!saving && <IconPlus />}
            {t('settings.newLookup')}
          </Button>
        </form>
      </CardContent>
    </SettingsSection>
  );
}

/**
 * Suivi des absences (A2) : la série d'absences qui met un عنصر «للمتابعة» et envoie
 * l'alerte aux قادة de sa فرقة (deux fois la série : l'admin aussi).
 */
function AbsenceFollowupCard() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user, updateUser } = useAuth();
  const { data, loading, error, reload } = useFetch('/settings/followup');
  const [value, setValue] = useState(null);
  const [saving, setSaving] = useState(false);
  const current = value ?? data?.absence_threshold ?? '';

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put('/settings/followup', { absence_threshold: Number(current) });
      setValue(null);
      reload({ quiet: true });
      // Every badge of this session follows at once
      if (user) updateUser({ ...user, absence_threshold: res.absence_threshold });
      toast.success(t('followup.settingsSaved'));
    } catch (err) {
      toast.error(err.message === 'invalid_threshold' ? t('followup.settingsInvalid') : displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      id="absence-followup"
      icon={<IconUserCheck />}
      tint={3}
      title={t('followup.settingsTitle')}
      description={t('settings.summary.followup')}
      value={data && t('settings.absencesInRow', { count: data.absence_threshold })}
    >
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('followup.settingsHint')}</p>
        {loading ? (
          <Skeleton className="h-10 w-40" />
        ) : error ? (
          <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
        ) : (
          <form onSubmit={save} className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="absence_threshold">{t('followup.settingsLabel')}</Label>
              <Input
                id="absence_threshold"
                type="number"
                inputMode="numeric"
                min={2}
                max={10}
                required
                className="w-28 tabular-nums"
                value={current}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            <Button type="submit" variant="brand" loading={saving} disabled={value === null}>
              {t('common.save')}
            </Button>
          </form>
        )}
      </CardContent>
    </SettingsSection>
  );
}

/**
 * Tarifs des cotisations (G1), datés : un tarif vaut à partir de son mois jusqu'au
 * suivant, si bien qu'un changement ne touche jamais les mois déjà passés. Un pour les
 * عناصر, un pour les قادة ; le dernier d'un genre ne se supprime pas.
 */
function DuesRatesCard() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload, setData } = useFetch('/due-rates');
  const [kind, setKind] = useState('member');
  const [amount, setAmount] = useState('');
  const [month, setMonth] = useState('');
  const [saving, setSaving] = useState(false);
  const fmtMonth = (m) =>
    new Intl.DateTimeFormat(lng === 'ar' ? 'ar-LB-u-nu-latn' : 'fr-FR', { month: 'long', year: 'numeric' }).format(
      new Date(`${m}-01T12:00:00`)
    );
  const effective = month || data?.current_month || '';

  async function add(e) {
    e.preventDefault();
    setSaving(true);
    try {
      setData(await api.post('/due-rates', { kind, amount: Number(amount), effective_month: effective }));
      setAmount('');
      setMonth('');
      toast.success(t('arrears.rateAdded'));
    } catch (err) {
      toast.error(displayError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(r) {
    const ok = await confirm({
      title: t('arrears.rateDeleteTitle'),
      message: t('arrears.rateDeleteBody', { amount: fmtAmount(r.amount), month: fmtMonth(r.effective_month) }),
      confirmLabel: t('common.delete'),
    });
    if (!ok) return;
    try {
      setData(await api.del(`/due-rates/${r.id}`));
    } catch (err) {
      toast.error(err.message === 'last_rate' ? t('arrears.lastRate') : displayError(err));
    }
  }

  const list = (k) => {
    const rows = data?.[k] || [];
    return (
      <div className="space-y-1.5">
        <h3 className="text-sm font-semibold">{t(k === 'member' ? 'arrears.kindMember' : 'arrears.kindLeader')}</h3>
        <ul className="divide-y divide-border">
          {[...rows].reverse().map((r) => {
            const current = r.amount === data.current[k] && r.effective_month <= data.current_month &&
              !rows.some((x) => x.effective_month > r.effective_month && x.effective_month <= data.current_month);
            return (
              <li key={r.id} className="flex min-h-14 items-center gap-2 py-1.5">
                <span className="min-w-0 flex-1 leading-snug">
                  <span className={cn('block text-[0.9375rem] tabular-nums', current ? 'font-semibold' : 'font-medium')}>
                    {fmtAmount(r.amount)}
                  </span>
                  <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                    {t('arrears.rateFrom', { month: fmtMonth(r.effective_month) })}
                  </span>
                </span>
                {current && <span className="shrink-0 text-[0.8125rem] font-semibold text-success">{t('arrears.rateCurrent')}</span>}
                {r.effective_month > data.current_month && (
                  <span className="shrink-0 text-[0.8125rem] font-semibold text-info">{t('arrears.rateUpcoming')}</span>
                )}
                {rows.length > 1 && (
                  <Button
                    variant="destructive-ghost"
                    size="icon"
                    aria-label={`${t('common.delete')} — ${fmtAmount(r.amount)}, ${t('arrears.rateFrom', { month: fmtMonth(r.effective_month) })}`}
                    title={t('common.delete')}
                    onClick={() => remove(r)}
                    className="-me-2.5 shrink-0"
                  >
                    <IconTrash />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  return (
    <SettingsSection
      id="dues-rates"
      icon={<IconCoins />}
      tint={2}
      title={t('arrears.ratesTitle')}
      description={t('settings.summary.dues')}
      // What is asked each month today, one figure a kind
      value={
        data?.current && (
          <MetaParts
            parts={['member', 'leader'].map(
              (k) =>
                data.current[k] != null &&
                `${t(k === 'member' ? 'arrears.kindMember' : 'arrears.kindLeader')} ${fmtAmount(data.current[k])}`
            )}
          />
        )
      }
    >
      <CardContent className="space-y-5">
        <p className="text-sm text-muted-foreground">{t('arrears.ratesHint')}</p>
        {loading ? (
          <Skeleton className="h-32 w-full rounded-xl" />
        ) : error ? (
          <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
        ) : (
          <>
            <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
              {list('member')}
              {list('leader')}
            </div>
            <form onSubmit={add} className="grid grid-cols-2 items-end gap-x-3 gap-y-4 rounded-xl bg-field p-4 sm:flex sm:flex-wrap">
              {/* gap, not space-y: in a form the list box adds a hidden field after itself, and
                  space-y would push the visible one up, off the line of its neighbours */}
              <div className="col-span-2 flex flex-col gap-1.5">
                <Label htmlFor="rate_kind">{t('arrears.rateKind')}</Label>
                <Select id="rate_kind" value={kind} onChange={(e) => setKind(e.target.value)} className="sm:w-36">
                  <option value="member">{t('arrears.kindMember')}</option>
                  <option value="leader">{t('arrears.kindLeader')}</option>
                </Select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="rate_amount">{t('arrears.amountLabel')}</Label>
                <Input
                  id="rate_amount"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={500}
                  required
                  className="tabular-nums sm:w-32"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="rate_month">{t('arrears.fromLabel')}</Label>
                <Input
                  id="rate_month"
                  type="month"
                  required
                  className="sm:w-40"
                  value={effective}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </div>
              <Button type="submit" variant="outline" loading={saving} className="col-span-2 max-sm:mt-1">
                {!saving && <IconPlus />}
                {t('arrears.rateAdd')}
              </Button>
              {effective && data && effective < data.current_month && (
                <p className="col-span-2 text-[0.8125rem] font-semibold leading-snug text-warning sm:w-full">{t('arrears.pastWarning')}</p>
              )}
            </form>
          </>
        )}
      </CardContent>
    </SettingsSection>
  );
}

// An Arabic word in a French sentence, isolated: the comma and the figure that follow it
// («…et الأشبال, 70 pour les autres») otherwise swap places around it
const apart = (text) => text.replace(/[\u0600-\u06FF]+(?: [\u0600-\u06FF]+)*/g, '\u2067$&\u2069');

function agesLabel(b, t) {
  if (b.all_ages) return t('branch.allAges');
  return b.max_age ? `${b.min_age}–${b.max_age} ${t('branch.years')}` : `${b.min_age}+`;
}

/**
 * One فرقة: what it is set to, and its form once opened. Everything typed stays in the
 * page's list, so another line can be opened before the first is saved: `edited` says
 * which ones wait for it.
 */
function BranchRow({ b, open, onToggle, edited, anyEdited, setField, onRemove, onCatalog }) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === 'ar';
  const name = (ar ? b.name_ar : b.name_fr) || (ar ? b.name_fr : b.name_ar) || '—';
  const bodyId = `branch-${b.id}-form`;
  return (
    <li className={ITEM_LINE}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={onToggle}
        className={cn(ENTRY_LINE, ENTRY_TAP, 'group min-h-15.5')}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
            <bdi>{name}</bdi>
          </span>
          <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts
              parts={[
                t(`section.${b.section}`),
                agesLabel(b, t),
                Number(b.total_requirements) > 0 && t('settings.matalibCount', { count: Number(b.total_requirements) }),
                t('member.rosterCount', { count: b.member_count }),
              ]}
            />
          </span>
        </span>
        {edited && <span className="shrink-0 text-[0.8125rem] font-semibold text-warning">{t('branch.planChanged')}</span>}
        <IconChevronDown
          className={cn(
            'size-4.5 shrink-0 text-muted-foreground transition-[color,rotate] duration-200 group-hover:text-foreground',
            open && 'rotate-180'
          )}
        />
      </button>
      {open && (
        <div id={bodyId} className="space-y-4 bg-field px-4 py-4 sm:px-5 sm:py-5">
          <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`fr-${b.id}`}>{t('settings.nameFr')}</Label>
              <Input
                id={`fr-${b.id}`}
                dir="ltr"
                value={b.name_fr}
                onChange={(e) => setField(b.id, 'name_fr', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`ar-${b.id}`}>{t('settings.nameAr')}</Label>
              <Input
                id={`ar-${b.id}`}
                dir="rtl"
                value={b.name_ar}
                onChange={(e) => setField(b.id, 'name_ar', e.target.value)}
              />
            </div>
          </div>
          <SectionField value={b.section} onChange={(v) => setField(b.id, 'section', v)} hint={t('section.branchHint')} />
          {/* Its own field fades into this one: pulled out, its box lines up with the labels */}
          <div className="-mx-4">
            <AllAgesToggle checked={!!b.all_ages} onChange={(v) => setField(b.id, 'all_ages', v ? 1 : 0)} />
          </div>
          {!b.all_ages && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-x-3">
                <div className="space-y-1.5">
                  <Label htmlFor={`min-${b.id}`}>{t('settings.minAge')}</Label>
                  <Input
                    id={`min-${b.id}`}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={b.min_age}
                    onChange={(e) => setField(b.id, 'min_age', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`max-${b.id}`}>{t('settings.maxAge')}</Label>
                  <Input
                    id={`max-${b.id}`}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    aria-describedby={`max-${b.id}-hint`}
                    value={b.max_age ?? ''}
                    onChange={(e) => setField(b.id, 'max_age', e.target.value)}
                  />
                </div>
              </div>
              <p id={`max-${b.id}-hint`} className="text-xs text-muted-foreground">
                {t('settings.noLimit')}
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 items-end gap-x-3">
              <div className="space-y-1.5">
                <Label htmlFor={`reqs-${b.id}`}>{t('settings.totalRequirements')}</Label>
                <Input
                  id={`reqs-${b.id}`}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={b.total_requirements}
                  onChange={(e) => setField(b.id, 'total_requirements', e.target.value)}
                />
              </div>
              {!b.all_ages && (
                <div className="space-y-1.5">
                  <Label htmlFor={`thr-${b.id}`}>{t('matalib.threshold')}</Label>
                  <Input
                    id={`thr-${b.id}`}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max="100"
                    aria-describedby={`thr-${b.id}-hint`}
                    value={b.promotion_threshold ?? ''}
                    onChange={(e) => setField(b.id, 'promotion_threshold', e.target.value)}
                  />
                </div>
              )}
            </div>
            {!b.all_ages && (
              <p id={`thr-${b.id}-hint`} className="text-xs text-muted-foreground">
                {ar ? t('matalib.thresholdHint') : apart(t('matalib.thresholdHint'))}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {Number(b.total_requirements) > 0 && (
              <Button variant="outline" size="sm" onClick={() => onCatalog(b)} disabled={anyEdited}>
                <IconClipboard />
                {t('matalib.editCatalog')}
              </Button>
            )}
            <Button
              variant="destructive-ghost"
              size="sm"
              onClick={() => onRemove(b)}
              aria-label={`${t('common.delete')} — ${name}`}
              className="ms-auto"
            >
              <IconTrash />
              {t('common.delete')}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function Settings() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const { theme, pref, setPref } = useTheme();

  const { data, loading, error, reload, setData } = useFetch('/branches');
  const branches = data || [];

  // The فرق edited since the last save: only those go back to the server. Saving all
  // of them was one request per فرقة on a 3G line, and a failure halfway left the
  // ones before it saved and the ones after it not, with nothing to tell them apart.
  const [dirtyIds, setDirtyIds] = useState(() => new Set());
  const dirty = dirtyIds.size > 0;
  const [saving, setSaving] = useState(false);
  // Held here, not in the section: creating a branch opens it on the new one.
  const [branchesOpen, setBranchesOpen] = useState(() => hashTargets('branches'));
  // The فرقة whose form is unfolded, one at a time
  const [openBranch, setOpenBranch] = useState(null);
  const [creating, setCreating] = useState(false);
  // كتالوج المطالب: the فرقة whose list is open
  const [catalogOf, setCatalogOf] = useState(null);

  function setField(id, field, value) {
    setDirtyIds((s) => (s.has(id) ? s : new Set(s).add(id)));
    setData((bs) => bs.map((b) => (b.id === id ? { ...b, [field]: value } : b)));
  }

  async function save() {
    setSaving(true);
    // What is still to save: a failure keeps the فرقة that failed and those after it
    const left = new Set(dirtyIds);
    let current = null;
    try {
      for (const b of branches) {
        if (!left.has(b.id)) continue;
        current = b.id;
        await api.put(`/branches/${b.id}`, {
          name_fr: b.name_fr,
          name_ar: b.name_ar,
          min_age: Number(b.min_age),
          max_age: b.max_age === '' || b.max_age === null ? null : Number(b.max_age),
          total_requirements: Number(b.total_requirements) || 0,
          all_ages: !!b.all_ages,
          section: b.section,
          ...(b.promotion_threshold === '' || b.promotion_threshold === null || b.promotion_threshold === undefined
            ? {}
            : { promotion_threshold: Math.min(100, Math.max(0, Math.round(Number(b.promotion_threshold)) || 0)) }),
        });
        left.delete(b.id);
      }
      reload({ quiet: true });
      toast.success(t('common.saved'));
    } catch (err) {
      // Folded, the فرقة that was refused would not be told from the others
      if (left.has(current)) setOpenBranch(current);
      toast.error(err.message === 'branch_section_in_use' ? t('section.branchInUse') : displayError(err));
    } finally {
      // A فرقة first touched while the save ran stays to save too
      setDirtyIds((now) => new Set([...left, ...[...now].filter((id) => !dirtyIds.has(id))]));
      setSaving(false);
    }
  }

  function branchCreated(row) {
    setCreating(false);
    setBranchesOpen(true);
    setOpenBranch(row?.id ?? null);
    reload({ quiet: true });
  }

  async function removeBranch(b) {
    const name = i18n.language === 'ar' ? b.name_ar : b.name_fr;
    if (
      !(await confirm({ confirmLabel: t('common.delete'),
        title: t('common.delete'),
        message: `${t('settings.confirmDeleteBranch')} (${name})`,
      }))
    )
      return;
    try {
      await api.del(`/branches/${b.id}`);
      reload({ quiet: true });
      toast.success(t('settings.branchDeleted'));
    } catch (err) {
      toast.error(err.message === 'branch_in_use' ? t('settings.branchInUse') : displayError(err));
    }
  }

  const lang = i18n.language;
  return (
    // The header's action lines up with the sections' edge, not the far side of the page
    <div className="max-w-3xl space-y-3.5 sm:space-y-4">
      <PageHeader beside title={t('settings.title')} description={t('settings.subtitleAll')}>
        <HeaderAction
          variant="default"
          icon={<IconPlus strokeWidth={2.25} />}
          label={t('settings.newBranch')}
          onClick={() => setCreating(true)}
        />
      </PageHeader>

      {/* clip, not hidden: the branches' save bar sticks to the screen, not to the sheet */}
      <PageSheet className="overflow-clip">
        <SettingsGroup title={t('settings.group.me')}>
          {/* ---------- Appearance & language ---------- */}
          <SettingsSection
            id="appearance"
            icon={<IconSun />}
            tint={1}
            title={t('settings.appearance')}
            value={
              <MetaParts
                parts={[
                  t(pref === 'system' ? 'nav.systemMode' : pref === 'dark' ? 'nav.darkMode' : 'nav.lightMode'),
                  lang === 'ar' ? 'العربية' : 'Français',
                ]}
              />
            }
          >
            <CardContent className="space-y-6 pt-2 sm:space-y-5 sm:pt-2">
              <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div>
                  <p className="text-sm font-medium">{t('settings.theme')}</p>
                  {/* On Auto, say what the device is showing right now */}
                  <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
                    {pref === 'system'
                      ? t('settings.themeHintSystem', {
                          mode: t(theme === 'dark' ? 'nav.darkMode' : 'nav.lightMode').toLocaleLowerCase(),
                        })
                      : t('settings.themeHint')}
                  </p>
                </div>
                <SegmentedControl
                  label={t('settings.theme')}
                  value={pref}
                  onChange={setPref}
                  className="flex w-full sm:w-auto"
                  options={[
                    { value: 'system', Icon: IconThemeAuto, key: 'nav.systemMode' },
                    { value: 'light', Icon: IconSun, key: 'nav.lightMode' },
                    { value: 'dark', Icon: IconMoon, key: 'nav.darkMode' },
                  ].map(({ value, Icon, key }) => ({
                    value,
                    label: (
                      <span className="inline-flex items-center gap-2">
                        <Icon className="size-4" />
                        {t(key)}
                      </span>
                    ),
                  }))}
                />
              </div>

              <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div>
                  <p className="text-sm font-medium">{t('settings.language')}</p>
                  <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">{t('settings.languageHint')}</p>
                </div>
                <SegmentedControl
                  label={t('settings.language')}
                  value={lang}
                  onChange={(v) => i18n.changeLanguage(v)}
                  className="flex w-full sm:w-auto"
                  options={[
                    { value: 'fr', label: <span lang="fr">Français</span> },
                    { value: 'ar', label: <span lang="ar">العربية</span> },
                  ]}
                />
              </div>
            </CardContent>
          </SettingsSection>
        </SettingsGroup>

        <SettingsGroup title={t('settings.group.troop')}>
          {/* ---------- Branches ---------- */}
          <SettingsSection
            id="branches"
            icon={<IconUsers />}
            tint={6}
            title={t('settings.ageRanges')}
            description={t('settings.summary.ageRanges')}
            open={branchesOpen}
            onOpenChange={setBranchesOpen}
            value={
              data && (
                <MetaParts
                  parts={[
                    branches.length ? t('branch.count', { count: branches.length }) : t('settings.noBranches'),
                    // Folding the section must not hide that there is something to save; open,
                    // the save bar says it
                    dirty && !saving && !branchesOpen && (
                      <span className="font-semibold text-warning">{t('settings.unsaved')}</span>
                    ),
                  ]}
                />
              )
            }
          >
            <CardContent className="space-y-4">
              {error ? (
                <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
              ) : loading ? (
                <Skeleton className="h-64 rounded-xl" />
              ) : branches.length === 0 ? (
                <EmptyState
                  icon={<IconSettings className="h-6 w-6" />}
                  title={t('settings.noBranches')}
                  action={
                    // Outline: the header's «Nouvelle branche» stays the one filled action on screen
                    <Button variant="outline" onClick={() => setCreating(true)}>
                      <IconPlus />
                      {t('settings.newBranch')}
                    </Button>
                  }
                />
              ) : (
                <>
                  <ul className={BODY_LIST}>
                    {branches.map((b) => (
                      <BranchRow
                        key={b.id}
                        b={b}
                        open={openBranch === b.id}
                        onToggle={() => setOpenBranch(openBranch === b.id ? null : b.id)}
                        edited={dirtyIds.has(b.id)}
                        anyEdited={dirty}
                        setField={setField}
                        onRemove={removeBranch}
                        onCatalog={setCatalogOf}
                      />
                    ))}
                  </ul>
                  <p className="text-sm text-muted-foreground">{t('settings.hint')}</p>
                  {/* On a phone the bar takes the tab bar's place once there is something to save
                      (data-dock in index.css); on a wide screen it closes the list, and follows
                      it while something waits. Folded, the section says it on its own line */}
                  <div
                    data-dock={dirty && branchesOpen ? '' : undefined}
                    className={cn(
                      'pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:static lg:p-0',
                      dirty ? 'lg:sticky lg:bottom-4 lg:z-10' : 'max-lg:hidden',
                      !branchesOpen && 'max-lg:hidden'
                    )}
                  >
                    <div aria-hidden="true" className="absolute inset-x-0 -top-6 bottom-0 -z-10 bg-linear-to-t from-(--bar-fade) from-55% to-transparent lg:hidden" />
                    <div
                      className={cn(
                        'pointer-events-auto mx-auto flex max-w-md items-center gap-3 rounded-[1.5rem] bg-card p-2 ps-4 shadow-lg ring-1 ring-border/80 sm:max-w-2xl lg:max-w-none',
                        !dirty && 'lg:rounded-none lg:p-0 lg:shadow-none lg:ring-0'
                      )}
                    >
                      <p role="status" className="me-auto text-[0.8125rem] font-semibold leading-snug text-warning">
                        {dirty && !saving && t('settings.unsaved')}
                      </p>
                      <Button onClick={save} loading={saving} disabled={!dirty}>
                        {t('common.save')}
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </SettingsSection>

          {/* ---------- استمارات تقييم الأنشطة ---------- */}
          <SettingsSection
            id="evaluations"
            icon={<IconStar />}
            tint={5}
            title={t('eval.settingsTitle')}
            description={t('settings.summary.evaluations')}
          >
            <EvalFormsPanel />
          </SettingsSection>

          {/* ---------- متابعة الغياب: عتبة الغيابات المتتالية ---------- */}
          <AbsenceFollowupCard />
        </SettingsGroup>

        {/* ---------- tarifs des cotisations (G1) ---------- */}
        <SettingsGroup title={t('push.group.money')}>
          <DuesRatesCard />
        </SettingsGroup>

        <SettingsGroup title={t('settings.group.lists')}>
          {/* ---------- لوائح مكان السكن والمدارس ---------- */}
          <LookupListsCard />

          {/* ---------- مطالب القادة (بطاقة تقدم القائد) ---------- */}
          <LeaderMatalibCard />
        </SettingsGroup>
      </PageSheet>

      <MatalibCatalogDialog
        open={!!catalogOf}
        branch={catalogOf}
        branches={branches}
        onClose={() => setCatalogOf(null)}
      />

      <NewBranchDialog open={creating} onClose={() => setCreating(false)} onCreated={branchCreated} />
    </div>
  );
}
