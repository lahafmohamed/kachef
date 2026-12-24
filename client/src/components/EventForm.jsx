import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, leaderFits } from '../api';
import { displayError } from '../lib/errors';
import { usePerms } from '../auth';
import { useFetch } from '../hooks';
import { useSection } from '../section';
import { branchName, memberName, todayISO } from '../utils';
import { EVENT_KINDS, chiefLabel } from '../lib/events';
import AmountInput from './AmountInput';
import { FormFooter } from './CampSafety';
import DatePicker from './DatePicker';
import SearchSelect from './SearchSelect';
import SectionField from './SectionField';
import { ChoiceChip, Dialog, ErrorState, Input, Label, SegmentedControl, Skeleton, Textarea, cn } from './ui';

const HINT = 'text-[0.8125rem] leading-snug text-muted-foreground';

const emptyEvent = () => ({
  kind: 'camp',
  title: '',
  start_date: todayISO(),
  end_date: todayISO(),
  place: '',
  fee: '',
  plan: '',
  leader_id: '',
  branch_ids: [],
  // طلائع الفرق المختارة. لا طليعة لفرقة = الفرقة كاملةً.
  group_ids: [],
  // '' = not picked yet: the قسم on screen, else الفتيان. Its فرق win once picked.
  section: '',
});

const fromEvent = (e) => ({
  kind: e.kind,
  title: e.title,
  start_date: e.start_date,
  end_date: e.end_date,
  place: e.place || '',
  fee: e.fee === null || e.fee === undefined ? '' : String(e.fee),
  plan: e.plan || '',
  leader_id: e.leader_id ? String(e.leader_id) : '',
  branch_ids: e.branch_ids || [],
  group_ids: e.group_ids || [],
  section: e.section,
});

// The server's refusals that the قائد can act on, in words
const ERRORS = {
  mixed_sections: 'section.mixed',
  sessions_outside_dates: 'event.errSessionsOutside',
  'invalid dates': 'event.errDates',
  forbidden: 'event.errForbiddenBranch',
};

/**
 * المخيم أو الدورة: إنشاء (initial = null) أو تعديل، في نافذة أزرارها ثابتة أسفلها —
 * النموذج طويل، و الحفظ يبقى في متناول الإبهام. The money field shows only to who may
 * see amounts; the server keeps the fee untouched for anyone else. The قسم is settled at
 * creation: participants come from it, so an edit never moves it.
 */
export default function EventFormDialog({ open, initial, onClose, onSaved }) {
  const { t, i18n } = useTranslation();
  const { has } = usePerms();
  const canFees = has('events.read.fees');
  const { section: onScreen } = useSection();
  const branches = useFetch('/branches', { skip: !open });
  const leaders = useFetch('/leader-options', { skip: !open });
  const [form, setForm] = useState(emptyEvent);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // Every opening starts from the saved event, or from a blank one dated today
  useEffect(() => {
    if (!open) return;
    setForm(initial ? fromEvent(initial) : emptyEvent());
    setError(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const branchList = branches.data || [];
  const firstBranchSection = branchList.find((b) => b.id === form.branch_ids[0])?.section;
  const formSection = initial?.section || onScreen || firstBranchSection || form.section || 'M';
  const sectionBranches = branchList.filter((b) => b.section === formSection);
  // Only the picked فرق that were split into طلائع offer them
  const groupedBranches = sectionBranches.filter((b) => form.branch_ids.includes(b.id) && (b.groups || []).length > 0);
  const shownGroupIds = new Set(branchList.flatMap((b) => (b.groups || []).map((g) => g.id)));
  const leaderOptions = (leaders.data || [])
    .filter((l) => leaderFits(l, formSection) && (l.status === 'active' || l.id === Number(form.leader_id)))
    .map((l) => ({ value: l.id, label: memberName(l) }));
  const loadFailed = branches.error || leaders.error;
  // First opening only: the lists are kept between openings. Saved before the فرق
  // arrive, an event would silently go to the whole فوج.
  const loadingLists = !loadFailed && (!branches.data || !leaders.data);
  const labelGroups = groupedBranches.length > 1;
  // Editing the fee of an event with people on its list: those on the standard amount (no
  // amount of their own, not a guest) will owe the new one
  const feeChanged = !!initial && (form.fee === '' ? null : Number(form.fee)) !== (initial.fee ?? null);
  const feeChangeCount = feeChanged
    ? (initial.participants || []).filter((p) => !p.guest_name && (p.amount_due === null || p.amount_due === undefined)).length
    : 0;

  function pickSection(s) {
    if (s === formSection) return;
    setForm((f) => ({ ...f, section: s, branch_ids: [], group_ids: [], leader_id: '' }));
  }

  // Un-ticking a فرقة drops its طلائع with it: the server refuses a طليعة of a فرقة not picked
  function toggleBranch(id) {
    setForm((f) => {
      if (!f.branch_ids.includes(id)) return { ...f, branch_ids: [...f.branch_ids, id] };
      const dropped = new Set((branchList.find((b) => b.id === id)?.groups || []).map((g) => g.id));
      return {
        ...f,
        branch_ids: f.branch_ids.filter((x) => x !== id),
        group_ids: f.group_ids.filter((g) => !dropped.has(g)),
      };
    });
  }

  function toggleGroup(id) {
    setForm((f) => ({
      ...f,
      group_ids: f.group_ids.includes(id) ? f.group_ids.filter((x) => x !== id) : [...f.group_ids, id],
    }));
  }

  // The last day follows the first until it is picked on its own: most events are
  // set up starting from the first day
  function pickStart(e) {
    const v = e.target.value;
    setForm((f) => ({ ...f, start_date: v, end_date: !f.end_date || f.end_date < v ? v : f.end_date }));
  }

  async function save(e) {
    e.preventDefault();
    setError(null);
    if (form.end_date < form.start_date) {
      setError(t('event.errDates'));
      return;
    }
    setSaving(true);
    try {
      const body = {
        kind: form.kind,
        title: form.title,
        start_date: form.start_date,
        end_date: form.end_date,
        place: form.place || null,
        plan: form.plan || null,
        leader_id: form.leader_id === '' ? null : Number(form.leader_id),
        branch_ids: form.branch_ids.map(Number),
        // Those of a فرقة this account cannot see are not sent: the server keeps them as they were
        group_ids: form.group_ids.filter((g) => shownGroupIds.has(g)).map(Number),
        // Read by the server only when the event has no فرقة to take it from
        section: formSection,
        ...(canFees ? { fee: form.fee === '' ? null : Number(form.fee) } : {}),
      };
      const saved = initial ? await api.put(`/events/${initial.id}`, body) : await api.post('/events', body);
      onSaved(saved);
    } catch (err) {
      setError(ERRORS[err.message] ? t(ERRORS[err.message]) : displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(initial ? 'common.edit' : 'event.new')}
      description={initial && <bdi>{initial.title}</bdi>}
      size="lg"
      footer={<FormFooter form="event-form" error={error} saving={saving} disabled={!!loadFailed || loadingLists} onCancel={onClose} />}
    >
      {loadFailed ? (
        <ErrorState
          message={t('error.loadFailed')}
          onRetry={() => {
            if (branches.error) branches.reload();
            if (leaders.error) leaders.reload();
          }}
          retryLabel={t('error.retry')}
        />
      ) : (
        // What, when and where, who leads it and what it costs — then who may take part,
        // then the plan
        <form
          id="event-form"
          onSubmit={save}
          className="space-y-7 [&>section+section]:border-t [&>section+section]:border-border [&>section+section]:pt-6"
        >
          <section className="space-y-4">
            {/* Both أقسام on screen: settled first, it decides which فرق and قادة follow */}
            {!initial && !onScreen && <SectionField value={formSection} onChange={pickSection} />}

            <div className="space-y-1.5">
              <Label>{t('event.kind')}</Label>
              <SegmentedControl
                label={t('event.kind')}
                value={form.kind}
                onChange={(v) => setForm((f) => ({ ...f, kind: v }))}
                options={EVENT_KINDS.map((k) => ({ value: k, label: t(`event.kind_${k}`) }))}
                className="flex w-full"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ev_title">{t('event.name')}</Label>
              <Input
                id="ev_title"
                required
                maxLength={200}
                autoComplete="off"
                placeholder={t(`event.namePlaceholder_${form.kind}`)}
                value={form.title}
                onChange={set('title')}
              />
            </div>

            {/* The two days share a row even on a phone */}
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ev_start">{t('event.startDate')}</Label>
                <DatePicker id="ev_start" required clearable={false} value={form.start_date} onChange={pickStart} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ev_end">{t('event.endDate')}</Label>
                <DatePicker id="ev_end" required clearable={false} value={form.end_date} onChange={set('end_date')} />
              </div>
              <div className="col-span-2 space-y-1.5 sm:col-span-1">
                <Label htmlFor="ev_place">{t('session.place')}</Label>
                <Input id="ev_place" maxLength={200} autoComplete="off" value={form.place} onChange={set('place')} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-3">
              <div className={cn('space-y-1.5', canFees ? 'sm:col-span-2' : 'sm:col-span-3')}>
                <Label htmlFor="ev_leader">{chiefLabel(t, form.kind, formSection)}</Label>
                <SearchSelect
                  id="ev_leader"
                  value={form.leader_id}
                  onChange={set('leader_id')}
                  options={leaderOptions}
                  clearLabel={t('event.noLeader')}
                  placeholder={t('event.noLeader')}
                  searchPlaceholder={t('session.searchLeader')}
                  emptyLabel={t('member.noListValue')}
                  ariaLabel={chiefLabel(t, form.kind, formSection)}
                />
              </div>
              {canFees && (
                <div className="space-y-1.5">
                  <Label htmlFor="ev_fee">{t('event.fee')}</Label>
                  <AmountInput id="ev_fee" placeholder={t('event.free')} value={form.fee} onChange={set('fee')} />
                  <p className={HINT}>{t('event.feeHint')}</p>
                </div>
              )}
              {/* A new fee changes at once what everyone on the standard amount owes,
                  those who already paid included: said before saving, not discovered after */}
              {canFees && feeChangeCount > 0 && (
                <p role="status" className="text-[0.8125rem] leading-snug font-medium text-warning sm:col-span-3">
                  {t('event.feeChangeWarn', { count: feeChangeCount })}
                </p>
              )}
            </div>
          </section>

          {/* Who may take part: the فرق, then the طلائع of those split into some */}
          {!branches.data && (
            <section className="space-y-3" aria-busy="true">
              <Skeleton className="h-5 w-40" />
              <div className="flex flex-wrap gap-2">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-11 w-24 rounded-xl sm:h-9.5" />
                ))}
              </div>
            </section>
          )}
          {sectionBranches.length > 0 && (
            <section className="space-y-5">
              <div className="space-y-3">
                <h3 className="text-base font-semibold">{t('event.branches')}</h3>
                <div className="flex flex-wrap gap-2" role="group" aria-label={t('event.branches')}>
                  {sectionBranches.map((b) => (
                    <ChoiceChip key={b.id} on={form.branch_ids.includes(b.id)} onClick={() => toggleBranch(b.id)}>
                      <bdi>{branchName(b, i18n.language)}</bdi>
                    </ChoiceChip>
                  ))}
                </div>
                <p className={HINT}>{form.branch_ids.length ? t('event.branchesHint') : t('event.wholeGroupHint')}</p>
              </div>

              {/* الطلائع: تظهر لكل فرقة مختارة قُسِّمت إليها. لا اختيار = الفرقة كاملةً. */}
              {groupedBranches.length > 0 && (
                <div className="space-y-3">
                  <Label>{t('event.groups')}</Label>
                  {/* Each فرقة's name over its طلائع on a phone; from sm up beside them, in
                      a column as wide as the longest name so the chips line up */}
                  <div
                    className={cn(
                      'space-y-3',
                      labelGroups && 'sm:grid sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-x-4 sm:gap-y-2 sm:space-y-0'
                    )}
                  >
                    {groupedBranches.map((b) => (
                      <div key={b.id} className="flex flex-col gap-1.5 sm:contents">
                        {labelGroups && (
                          <span className="text-[0.8125rem] text-muted-foreground sm:flex sm:min-h-9.5 sm:items-center">
                            <bdi>{branchName(b, i18n.language)}</bdi>
                          </span>
                        )}
                        <div
                          className="flex flex-wrap gap-2"
                          role="group"
                          aria-label={`${t('event.groups')} — ${branchName(b, i18n.language)}`}
                        >
                          {b.groups.map((g) => (
                            <ChoiceChip key={g.id} on={form.group_ids.includes(g.id)} onClick={() => toggleGroup(g.id)}>
                              <bdi>{g.name}</bdi>
                              <span className="text-[0.8125rem] tabular-nums">{g.member_count}</span>
                            </ChoiceChip>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className={HINT}>{t('event.groupsHint')}</p>
                </div>
              )}
            </section>
          )}

          {/* Empty, the plan keeps the page's direction: «auto» on nothing reads as LTR
              and set the Arabic hint against the left edge */}
          <section className="space-y-3">
            <Label htmlFor="ev_plan" className="text-base font-semibold">
              {t('event.plan')}
            </Label>
            <Textarea
              id="ev_plan"
              dir="auto"
              rows={4}
              maxLength={10000}
              placeholder={t('event.planHint')}
              value={form.plan}
              onChange={set('plan')}
            />
          </section>
        </form>
      )}
    </Dialog>
  );
}
