import { displayError } from '../lib/errors';
import ExportPdfButton from '../components/ExportPdfButton';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, leaderFits } from '../api';
import { useAuth, usePerms } from '../auth';
import LeaderDues from '../components/LeaderDues';
import { AmanaPresenceButton, AmanaPresenceDialog } from '../components/AmanaPresence';
import { useFetch, useLocalStorage, useUrlField, useUrlFilters } from '../hooks';
import { SECTIONS, isFeminine, useSection } from '../section';
import SectionField from '../components/SectionField';
import {
  LEADER_FILTER_KEYS,
  avatarName,
  branchName,
  filterLeaders,
  fmtPhone,
  memberName,
} from '../utils';
import Combobox from '../components/Combobox';
import DatePicker from '../components/DatePicker';
import FilterChips from '../components/FilterChips';
import FilterSelect from '../components/FilterSelect';
import SearchInput from '../components/SearchInput';
import SearchSelect from '../components/SearchSelect';
import PhotoPicker from '../components/PhotoPicker';
import Credentials from '../components/Credentials';
import PermsEditor, { PermPresets } from '../components/PermsEditor';
import { presetPerms } from '../lib/perms';
import { CodeTag, RateValue, UnderlineTabs, phoneNumbers, telHref } from '../components/MemberParts';
import { Popover, PopoverContent, PopoverTrigger } from '../components/shadcn/popover';
import { USERNAME_PATTERN, USERNAME_RE } from '../lib/username';
import {
  Avatar,
  Badge,
  Button,
  Card,
  ChipRow,
  ChoiceChip,
  DetailSheet,
  Dialog,
  EmptyState,
  ErrorState,
  FilterButton,
  HeaderAction,
  ITEM_LINE,
  Input,
  Label,
  MetaParts,
  PageHeader,
  PageSheet,
  ROW_LINE,
  SegmentedControl,
  Select,
  SheetTabs,
  Skeleton,
  Th,
  cn,
  useConfirm,
  useToast,
  IconAlert,
  IconArrow,
  IconChevronDown,
  IconKey,
  IconListChecks,
  IconLock,
  IconMore,
  IconPencil,
  IconPhone,
  IconPlus,
  IconShield,
  IconTrash,
  IconUsers,
} from '../components/ui';

const EMPTY_LEADER = {
  first_name: '',
  father_name: '',
  last_name: '',
  birth_date: '',
  birth_place: '',
  blood_type: '',
  phone: '',
  address_abidjan: '',
  address_lebanon: '',
  marital_status: '',
  join_year: '',
  years_ghadir: '',
  years_total: '',
  education: '',
  training_level: [],
  photo: null,
  status: 'active',
};
const EMPTY_ASSIGNMENT = { leader_id: '', title: '', branch_id: '', group_id: '', parent_id: '', sort_order: 0 };

/**
 * A form of this page in its dialog, «Annuler · Enregistrer» pinned under it however long it
 * is. `children({ formId, onSaving })` draws the form.
 */
function FormDialog({ open, onClose, children, ...props }) {
  const { t } = useTranslation();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      }
      {...props}
    >
      {open && children({ formId, onSaving: setSaving })}
    </Dialog>
  );
}

function Field({ id, label, hint, children }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-[0.8125rem] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}

// As in the عنصر's form: the group's name a size above the labels of its fields
function FormSection({ title, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h3 id={id} className="text-base font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** What the server refused, under the last field: it comes into view by itself, forms are long. */
function FormError({ children }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);
  return (
    <p
      ref={ref}
      role="alert"
      className="flex items-start gap-2.5 rounded-xl bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive"
    >
      <IconAlert className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  );
}

// فصيلة الدم — مطابقة لـ BLOOD_TYPES في الخادم
const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

// الدورات التدريبية، بترتيب تدرّجها — مطابقة لـ TRAINING_COURSES في الخادم
const TRAINING_COURSES = ['qaid', 'chara', 'mudarrib', 'qaid_tadrib', 'moed_haqiba'];

/**
 * The quartier lists of the form. SearchSelect takes bare labels; a value taken off
 * the list stays shown on the قائد who has it, it is just no longer offered. A
 * quartier added mid-form joins the list; a duplicate is no failure, it is there.
 */
function useLeaderLookups(skip) {
  const toast = useToast();
  const res = useFetch('/lookups', { skip });
  const lists = {
    residence_abidjan: (res.data?.residence_abidjan || []).map((v) => v.label),
    residence_lebanon: (res.data?.residence_lebanon || []).map((v) => v.label),
  };
  async function create(kind, label) {
    const wanted = String(label).trim();
    try {
      const row = await api.post('/lookups', { kind, label: wanted });
      res.reload({ quiet: true });
      return row.label;
    } catch (err) {
      if (err.message === 'duplicate label') {
        const existing = (res.data?.[kind] || []).find((v) => v.label.toLowerCase() === wanted.toLowerCase());
        return existing?.label || wanted;
      }
      toast.error(displayError(err));
      return null;
    }
  }
  return { lists, create };
}

/**
 * The same form, opened from the قائد's own page (LeaderDetail loads it on demand and
 * keeps its dialog and its buttons). Only the file's own fields go back: the page's record
 * also carries his أنشطة, his بطاقة and the rest, which the PUT has no use for.
 */
export function LeaderEditForm({ leader, ...form }) {
  const { lists, create } = useLeaderLookups(false);
  const initial = {
    ...Object.fromEntries(Object.keys(EMPTY_LEADER).map((k) => [k, leader[k] ?? EMPTY_LEADER[k]])),
    id: leader.id,
    section: leader.section,
    roles: leader.current_roles,
  };
  return <LeaderForm {...form} initial={initial} lookups={lists} onCreateLookup={create} />;
}

function LeaderForm({ formId, initial, lookups, onCreateLookup, onSaving, onSaved }) {
  const { t } = useTranslation();
  const { section: onScreen } = useSection();
  const canArchive = usePerms().has('leaders.delete');
  const isAdmin = useAuth().user?.role === 'admin';
  // A new قائد joins the قسم on screen; the admin can still place them in the other
  const [form, setForm] = useState(() => ({ ...initial, section: initial.section || onScreen || 'M' }));
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function toggleCourse(c) {
    setForm((f) => {
      const have = f.training_level || [];
      return { ...f, training_level: have.includes(c) ? have.filter((x) => x !== c) : [...have, c] };
    });
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    onSaving(true);
    try {
      if (initial.id) await api.put(`/leaders/${initial.id}`, form);
      else await api.post('/leaders', form);
      onSaved();
    } catch (err) {
      setError(displayError(err));
    } finally {
      onSaving(false);
    }
  }

  // نفس القوائم المنسَّقة التي يُسجَّل بها العناصر: حيّ واحد يُكتب بطريقتين
  // يفرّق أهله على فلترين
  const quartier = (id, field, kind) => (
    <SearchSelect
      id={id}
      value={form[field] || ''}
      onChange={set(field)}
      options={lookups[kind]}
      placeholder={t('member.pickValue')}
      searchPlaceholder={t('member.searchOrAdd')}
      emptyLabel={t('member.noListValue')}
      clearLabel={t('member.noValue')}
      onCreate={(label) => onCreateLookup(kind, label)}
      createLabel={(v) => t('member.addListValue', { value: v })}
    />
  );

  return (
    <form
      id={formId}
      onSubmit={submit}
      className="space-y-7 [&>section+section]:border-t [&>section+section]:border-border [&>section+section]:pt-6"
    >
      <FormSection title={t('member.sectionIdentity')}>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-3">
          <Field id="l_first" label={t('member.firstName')}>
            <Input id="l_first" required autoComplete="off" value={form.first_name} onChange={set('first_name')} />
          </Field>
          <Field id="l_father" label={t('member.fatherName')}>
            <Input id="l_father" autoComplete="off" value={form.father_name || ''} onChange={set('father_name')} />
          </Field>
          <Field id="l_last" label={t('member.lastName')}>
            <Input id="l_last" required autoComplete="off" value={form.last_name} onChange={set('last_name')} />
          </Field>
        </div>
        {/* After the names: the form opens on the first of them, ready to type */}
        <PhotoPicker
          value={form.photo}
          label={t('member.photo')}
          onChange={(photo) => setForm((f) => ({ ...f, photo }))}
        />
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <Field id="l_birth" label={t('member.birthDate')}>
            <DatePicker
              id="l_birth"
              toYear={new Date().getFullYear()}
              value={form.birth_date || ''}
              onChange={set('birth_date')}
            />
          </Field>
          <Field id="l_birth_place" label={t('member.birthPlace')}>
            <Input id="l_birth_place" autoComplete="off" value={form.birth_place || ''} onChange={set('birth_place')} />
          </Field>
          <Field id="l_marital" label={t('leader.maritalStatus')}>
            <Select id="l_marital" value={form.marital_status || ''} onChange={set('marital_status')}>
              <option value="">{t('member.noValue')}</option>
              <option value="single">{t('leader.single')}</option>
              <option value="married">{t('leader.married')}</option>
            </Select>
          </Field>
          <Field id="l_blood" label={t('member.bloodType')}>
            <Select id="l_blood" value={form.blood_type || ''} onChange={set('blood_type')}>
              <option value="">{t('member.noValue')}</option>
              {BLOOD_TYPES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-3">
          <Field id="l_phone" label={t('leader.phone')}>
            <Input id="l_phone" type="tel" inputMode="tel" dir="ltr" value={form.phone || ''} onChange={set('phone')} />
          </Field>
          <Field id="l_abidjan" label={t('member.addressAbidjan')}>
            {quartier('l_abidjan', 'address_abidjan', 'residence_abidjan')}
          </Field>
          <Field id="l_lebanon" label={t('member.addressLebanon')}>
            {quartier('l_lebanon', 'address_lebanon', 'residence_lebanon')}
          </Field>
        </div>

        {/* Moving a قائد already in the file to the other قسم moves his account too: the
            admin's. Who adds one (leaders.manage) still picks his قسم; the server keeps it in his own. */}
        {(isAdmin || !initial.id) && (
          <SectionField
            value={form.section}
            onChange={(v) => setForm((f) => ({ ...f, section: v }))}
            hint={t(initial.id && initial.section !== form.section ? 'section.leaderMoveHint' : 'section.leaderHint')}
          />
        )}
      </FormSection>

      <FormSection title={t('leader.sectionPath')}>
        {/* التوصيف الحالي ليس حقلًا يُكتب: التشكيلة تحمله سنةً سنة، و نسخه هنا يجعل
            الملفّ يناقضها أول ما تتغيّر. يُعرض هنا للقراءة فقط. */}
        <div className="rounded-xl bg-field px-4 py-3">
          <p className="text-[0.8125rem] text-muted-foreground">{t('leader.currentRole')}</p>
          <p className={cn('mt-0.5 text-[0.9375rem] leading-snug', initial.roles?.length ? 'font-medium' : 'text-muted-foreground')}>
            {initial.roles?.length ? <MetaParts parts={initial.roles.map((r) => r.title)} /> : t('leader.noRole')}
          </p>
          <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground">{t('leader.currentRoleHint')}</p>
        </div>

        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <Field id="l_join_year" label={t('leader.joinYear')}>
            <Input
              id="l_join_year"
              inputMode="numeric"
              dir="ltr"
              maxLength={4}
              placeholder="2015"
              value={form.join_year || ''}
              onChange={set('join_year')}
            />
          </Field>
          <Field id="l_education" label={t('leader.education')}>
            <Input
              id="l_education"
              autoComplete="off"
              placeholder={t('leader.educationHint')}
              value={form.education || ''}
              onChange={set('education')}
            />
          </Field>
          <Field id="l_years_ghadir" label={t('leader.yearsGhadir')}>
            <Input
              id="l_years_ghadir"
              type="number"
              inputMode="numeric"
              min="0"
              max="99"
              dir="ltr"
              value={form.years_ghadir ?? ''}
              onChange={set('years_ghadir')}
            />
          </Field>
          <Field id="l_years_total" label={t('leader.yearsTotal')} hint={t('leader.yearsTotalHint')}>
            <Input
              id="l_years_total"
              type="number"
              inputMode="numeric"
              min="0"
              max="99"
              dir="ltr"
              value={form.years_total ?? ''}
              onChange={set('years_total')}
            />
          </Field>
        </div>

        {/* الدورات التدريبية: قائد قد يكون خضع لأكثر من دورة، فهي تأشير لا اختيار واحد */}
        <div className="space-y-2">
          <Label>{t('leader.trainingLevel')}</Label>
          <div role="group" aria-label={t('leader.trainingLevel')} className="flex flex-wrap gap-2">
            {TRAINING_COURSES.map((c) => (
              <ChoiceChip
                key={c}
                on={(form.training_level || []).includes(c)}
                onClick={() => toggleCourse(c)}
                className="text-start leading-snug"
              >
                {t(`leader.course_${c}`)}
              </ChoiceChip>
            ))}
          </div>
        </div>

        {/* Setting an active قائد inactive is archiving him: for who may (leaders.delete).
            Bringing an archived one back is part of editing his file. */}
        {(canArchive || initial.status === 'inactive') && (
          <Field id="l_status" label={t('member.status')}>
            <Select id="l_status" value={form.status} onChange={set('status')}>
              <option value="active">{t('member.active')}</option>
              <option value="inactive">{t('member.inactive')}</option>
            </Select>
          </Field>
        )}
      </FormSection>
      {error && <FormError>{error}</FormError>}
    </form>
  );
}

function AssignmentForm({ formId, initial, year, leaders, branches, template, amanaRoots = [], onSaving, onSaved }) {
  const { t, i18n } = useTranslation();
  const { section: onScreen } = useSection();
  // A slot read from the server says null where the form says '': sent as it came, null became
  // 0 and every change to a أمانة, or to a vacant slot, was refused
  const [form, setForm] = useState(() => ({
    ...initial,
    leader_id: initial.leader_id ?? '',
    branch_id: initial.branch_id ?? '',
    section: initial.section || onScreen || 'M',
  }));
  const formBranch = branches.find((b) => String(b.id) === String(form.branch_id));
  // قسم التوصيف: قسم فرقته، و إلا فقسم الأمانة. قادته و أمينه من هذا القسم وحده.
  const section = formBranch?.section || form.section;
  // مجموعات الفرقة المختارة — /branches يرسلها مع كل فرقة
  const formGroups = formBranch?.groups || [];
  // الأمانات الجذور التي يمكن أن يتبعها هذا التوصيف — لا نفسه، و لا تابعٌ لغيره
  const parentOptions = amanaRoots.filter((a) => a.id !== initial.id && a.section === section);
  const leaderOptions = leaders.filter(
    (l) => (l.status === 'active' && leaderFits(l, section)) || String(l.id) === String(initial.leader_id)
  );
  // A new أمانة while both أقسام are on screen: say which one it belongs to (an
  // assistant added from a card already sits in its أمين's)
  const askSection = !initial.id && !initial.parent_id && !onScreen && form.branch_id === '';
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    onSaving(true);
    const body = {
      year,
      // Empty means the توصيف stays in the تشكيلة as a slot waiting for a قائد
      leader_id: form.leader_id === '' ? null : Number(form.leader_id),
      title: form.title,
      branch_id: form.branch_id === '' ? null : Number(form.branch_id),
      group_id: form.group_id === '' || form.group_id == null ? null : Number(form.group_id),
      parent_id: form.parent_id === '' || form.parent_id == null ? null : Number(form.parent_id),
      sort_order: Number(form.sort_order) || 0,
      // A فرقة's توصيف follows the فرقة; a أمانة keeps the قسم it was made in
      ...(form.branch_id === '' ? { section } : {}),
    };
    try {
      if (initial.id) await api.put(`/tachkila/${initial.id}`, body);
      else await api.post('/tachkila', body);
      onSaved();
    } catch (err) {
      setError(err.message === 'leader_outside_section' ? t('section.leaderOutside') : displayError(err));
    } finally {
      onSaving(false);
    }
  }

  // Picking the other قسم (or a فرقة of it) lets go of a قائد and a أمين of this one
  function setSlotSection(next, patch = {}) {
    setForm((f) => {
      const keepLeader = leaderFits(leaders.find((l) => String(l.id) === String(f.leader_id)), next);
      const parentId = 'parent_id' in patch ? patch.parent_id : next === section ? f.parent_id : '';
      return { ...f, ...patch, leader_id: keepLeader ? f.leader_id : '', parent_id: parentId };
    });
  }

  return (
    <form id={formId} onSubmit={submit} className="space-y-4">
      {askSection && (
        <SectionField value={form.section} onChange={(v) => setSlotSection(v, { section: v })} />
      )}
      <Field id="a_leader" label={t('leader.selectLeader')}>
        {/* 39 قائدًا: une liste déroulante simple ne se parcourt plus, il faut chercher */}
        <SearchSelect
          id="a_leader"
          value={form.leader_id ?? ''}
          onChange={(e) => setForm((f) => ({ ...f, leader_id: e.target.value }))}
          options={leaderOptions.map((l) => ({ value: l.id, label: memberName(l) }))}
          clearLabel={t('leader.unassigned')}
          placeholder={t('leader.unassigned')}
          searchPlaceholder={t('common.search')}
          emptyLabel={t('common.noResults')}
        />
      </Field>
      <Field id="a_title" label={t('leader.assignmentTitle')}>
        <Combobox
          id="a_title"
          required
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          options={[
            ...template,
            // فرق الفتيات تقودها قائدات: «قائدة المرشدات»
            ...branches.map(
              (b) =>
                `${t(isFeminine(b.section) ? 'leader.branchLeaderF' : 'leader.branchLeader')} ${branchName(b, i18n.language)}`
            ),
          ]}
        />
      </Field>
      <Field id="a_branch" label={t('leader.linkedBranch')} hint={t('leader.amanaHint')}>
        <Select
          id="a_branch"
          value={form.branch_id ?? ''}
          onChange={(e) => {
            // المجموعة تخصّ فرقتها و التبعية تخصّ الأمانات: تغيير الفرقة يُسقط الاثنين
            const next = branches.find((b) => String(b.id) === e.target.value);
            setSlotSection(next?.section || form.section, {
              branch_id: e.target.value,
              group_id: '',
              ...(e.target.value ? { parent_id: '' } : {}),
            });
          }}
        >
          <option value="">{t('leader.noBranch')}</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {branchName(b, i18n.language)}
            </option>
          ))}
        </Select>
      </Field>
      {/* الأمانة فريق: الأمين و معه قادة يساعدونه. توصيفُ مساعدةٍ «يتبع» أمانته
          فيتعلّق تحتها في الهيكلية. للأمانات وحدها، و مستوى واحد فقط. */}
      {form.branch_id === '' && parentOptions.length > 0 && (
        <Field id="a_parent" label={t('leader.linkedParent')} hint={t('leader.parentHint')}>
          <Select
            id="a_parent"
            value={form.parent_id ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, parent_id: e.target.value }))}
          >
            <option value="">{t('leader.noParent')}</option>
            {parentOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {/* المجموعة: تظهر للفرق المقسَّمة وحدها. توصيفٌ بلا مجموعة يخصّ الفرقة كلها،
          و توصيف المجموعة (قائد مجموعة بحارة) يُعلَّق تحتها في الهيكلية. */}
      {formGroups.length > 0 && (
        <Field id="a_group" label={t('leader.linkedGroup')} hint={t('leader.groupFunctionHint')}>
          <Select
            id="a_group"
            value={form.group_id ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, group_id: e.target.value }))}
          >
            <option value="">{t('leader.wholeBranch')}</option>
            {formGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {error && <FormError>{error}</FormError>}
    </form>
  );
}

function NewYearForm({ formId, currentYear, onSaving, onSaved }) {
  const { t } = useTranslation();
  const y = new Date().getFullYear();
  const [year, setYear] = useState(`${y}-${y + 1}`);
  // template = the whole organigram as empty slots, copy = same slots AND same قادة, empty = blank
  const [mode, setMode] = useState('template');
  const [error, setError] = useState(null);

  const modes = [
    { value: 'template', label: t('leader.modeTemplate') },
    ...(currentYear ? [{ value: 'copy', label: t('leader.modeCopy') }] : []),
    { value: 'empty', label: t('leader.modeEmpty') },
  ];

  async function submit(e) {
    e.preventDefault();
    setError(null);
    onSaving(true);
    try {
      await api.post('/tachkila/copy', { to_year: year, mode, from_year: currentYear });
      onSaved(year);
    } catch (err) {
      setError(err.message === 'year_exists' ? t('leader.yearExists') : displayError(err));
    } finally {
      onSaving(false);
    }
  }

  return (
    <form id={formId} onSubmit={submit} className="space-y-4">
      <Field id="y_year" label={t('leader.newYearLabel')}>
        <Input id="y_year" required dir="ltr" value={year} onChange={(e) => setYear(e.target.value)} />
      </Field>
      <Field label={t('leader.newYearContent')} hint={t(`leader.modeHint.${mode}`)}>
        <SegmentedControl
          className="w-full"
          options={modes}
          value={mode}
          onChange={setMode}
          label={t('leader.newYearContent')}
        />
      </Field>
      {error && <FormError>{error}</FormError>}
    </form>
  );
}

/**
 * إنشاء حساب دخول لقائد. مرحلتان: استمارة (اسم دخول، فرق مرئية، صلاحيات من قالب
 * تُعرض كلها و تُضبط هنا قبل الحفظ)، ثم شاشة كلمة السرّ — تُعرض مرّة واحدة، فالإغلاق
 * بعدها لا رجعة فيه.
 */
function AccountDialog({ leader, branches, onClose, onCreated }) {
  const { t, i18n } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  // كلمة السرّ بعد الإنشاء — وجودها يقلب الحوار إلى شاشة العرض الوحيد
  const [result, setResult] = useState(null);
  // The account lives in the قائد's own قسم: only its فرق can be granted
  const ownBranches = branches.filter((b) => b.section === leader.section);
  const [form, setForm] = useState(() => ({
    username: '',
    // The «قائد فرقة» set to start from, every right of it ticked in sight
    perms: presetPerms('branch'),
    // فرق توصيفاته الحالية مؤشَّرة سلفًا؛ لا تأشير = كل الفرق
    branch_ids: [
      ...new Set(
        (leader.roles || [])
          .filter((r) => r.branch_id && ownBranches.some((b) => b.id === r.branch_id))
          .map((r) => r.branch_id)
      ),
    ],
  }));
  const usernameInvalid = form.username !== '' && !USERNAME_RE.test(form.username);
  // A level picked anew lays its rights out afresh: the list below remounts, the pages
  // it reaches open
  const [levelPicks, setLevelPicks] = useState(0);
  function pickLevel(preset) {
    setForm((f) => ({ ...f, perms: presetPerms(preset) }));
    setLevelPicks((n) => n + 1);
  }

  // اسم الدخول يقترحه الخادم: حروف لاتينية، بلا فراغ، غير مأخوذ
  useEffect(() => {
    let alive = true;
    const name = [leader.first_name, leader.last_name].filter(Boolean).join(' ');
    api
      .get(`/users/username-suggestion?${new URLSearchParams({ name })}`)
      .then((r) => alive && setForm((f) => (f.username ? f : { ...f, username: r.username })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [leader.first_name, leader.last_name]);

  function toggleBranch(id) {
    setForm((f) => ({
      ...f,
      branch_ids: f.branch_ids.includes(id)
        ? f.branch_ids.filter((x) => x !== id)
        : [...f.branch_ids, id],
    }));
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const r = await api.post(`/leaders/${leader.id}/account`, {
        username: form.username,
        perms: form.perms,
        branches: form.branch_ids.length ? form.branch_ids.map(Number) : null,
      });
      setResult(r);
      onCreated();
    } catch (err) {
      const map = {
        username_taken: t('leader.accountTaken'),
        invalid_username: t('admin.usernameInvalid'),
        account_exists: t('leader.accountExists'),
        branch_outside_section: t('section.branchOutside'),
      };
      setError(map[err.message] || displayError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('leader.accountCreate')}
      description={memberName(leader)}
      // Every right is listed: the form takes the accounts page's width, the one-time
      // password card keeps its own
      size={result ? 'sm' : 'lg'}
      footer={
        !result && (
          <div className="space-y-2">
            {error && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            )}
            {/* Side by side even on a phone: a pinned footer twice as tall steals the form */}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <Button variant="outline" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form="account-form" loading={saving}>
                {t('admin.createUser')}
              </Button>
            </div>
          </div>
        )
      }
    >
      {result ? (
        <Credentials username={result.user.username} password={result.password} onClose={onClose} />
      ) : (
        <form id="account-form" onSubmit={submit} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="acc_username">{t('leader.accountUsername')}</Label>
            <Input
              id="acc_username"
              required
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              dir="ltr"
              pattern={USERNAME_PATTERN}
              aria-invalid={usernameInvalid || undefined}
              className="font-mono"
              value={form.username}
              onChange={(e) => setForm((f) => ({ ...f, username: e.target.value.toLowerCase() }))}
            />
            <p className={cn('text-[0.8125rem] leading-snug', usernameInvalid ? 'font-medium text-destructive' : 'text-muted-foreground')}>
              {t(usernameInvalid ? 'admin.usernameInvalid' : 'admin.usernameHint')}
            </p>
          </div>
          <p className="flex items-start gap-2.5 rounded-xl bg-field px-4 py-3 text-[0.8125rem] leading-snug text-muted-foreground">
            <IconKey className="mt-0.5 size-4 shrink-0" />
            {t('admin.passwordGenerated')}
          </p>
          {/* The two choices first — what the account may do, and where — then every right
              the level gives, laid out below */}
          <div className="space-y-2 border-t border-border pt-5">
            <Label>{t('leader.accountPreset')}</Label>
            <PermPresets perms={form.perms} onPick={pickLevel} label={t('leader.accountPreset')} />
          </div>
          <div className="space-y-2">
            <Label>{t('leader.accountBranches')}</Label>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('leader.accountBranches')}>
              {ownBranches.map((b) => (
                <ChoiceChip key={b.id} on={form.branch_ids.includes(b.id)} onClick={() => toggleBranch(b.id)}>
                  <bdi>{branchName(b, i18n.language)}</bdi>
                </ChoiceChip>
              ))}
            </div>
            <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('leader.accountBranchesHint')}</p>
          </div>
          {/* The level's rights, every one listed and adjustable here */}
          <PermsEditor
            key={levelPicks}
            perms={form.perms}
            onChange={(perms) => setForm((f) => ({ ...f, perms }))}
            presets={false}
            openGranted
          />
          <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('leader.accountHint')}</p>
        </form>
      )}
    </Dialog>
  );
}

/* ============================================================
   Shared pieces
   ============================================================ */

function ageOf(iso) {
  if (!iso) return null;
  const b = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) age--;
  return age;
}

/**
 * The actions of a line behind one button: forty-one rows each carrying three icons read
 * as a wall of buttons, and hid the names they act on. `tile`: in the تشكيلة the button is
 * the قائد, face and name. `head(close)`: what stands above the actions.
 */
function RowMenu({ label, items, tile, head, variant = 'ghost', size = 'icon-sm', className }) {
  const [open, setOpen] = useState(false);
  const shown = items.filter(Boolean);
  if (!shown.length) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {tile ? (
          <button type="button" aria-label={label} className={cn('cursor-pointer data-[state=open]:bg-accent/60', className)}>
            {tile}
          </button>
        ) : (
          <Button
            variant={variant}
            size={size}
            aria-label={label}
            title={label}
            className={cn('shrink-0', variant === 'ghost' && 'text-muted-foreground', className)}
          >
            <IconMore />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align={tile ? 'center' : 'end'} className="w-64 p-1.5">
        {head?.(() => setOpen(false))}
        <div className="flex flex-col">
          {shown.map((it) => (
            <button
              key={it.label}
              type="button"
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={cn(
                'focus-ring flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-start text-[0.9375rem] font-medium leading-snug transition-colors sm:text-sm',
                it.danger ? 'text-destructive hover:bg-destructive-soft' : 'hover:bg-accent hover:text-accent-foreground',
                it.className
              )}
            >
              <span aria-hidden="true" className="flex shrink-0 [&>svg]:size-4.5">
                {it.icon}
              </span>
              {it.label}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ============================================================
   التشكيلة القيادية
   ============================================================ */

/** الأمانات: رأس الفوج و نائبه أولًا (بترتيب الصفوف)، ثم الأمانات، و لكل أمين فريقه. */
function amanaTeams(assignments) {
  const amanat = assignments.filter((a) => a.role_type === 'amana');
  const roots = amanat.filter((a) => !a.parent_id);
  const helpersOf = (id) => amanat.filter((a) => a.parent_id === id);
  // تابعٌ فقد أمينه في عرضٍ قديم لا يختفي: يصير فريقًا وحده
  const orphans = amanat.filter((a) => a.parent_id && !roots.some((r) => r.id === a.parent_id));
  const [head, deputy, ...secretariats] = roots;
  return { head, deputy, secretariats, orphans, helpersOf };
}

/** فرقة فرقة: قائدها، مساعدوه، ثم مسؤوليات كل طليعة عنقودًا باسمها. */
function branchUnits(assignments, branches) {
  return branches
    .map((b) => {
      const list = assignments.filter((a) => a.role_type === 'branch' && a.branch_id === b.id);
      const groups = [];
      for (const a of list.filter((x) => x.group_id)) {
        let g = groups.find((x) => x.id === a.group_id);
        if (!g) groups.push((g = { id: a.group_id, name: a.group_name, list: [] }));
        g.list.push(a);
      }
      const [chief, ...assistants] = list.filter((a) => !a.group_id);
      return { branch: b, list, chief, assistants, groups };
    })
    .filter((u) => u.list.length > 0);
}

const vacantIn = (list) => list.filter((a) => !a.leader_id).length;

/** Slots of one مسؤولية in a row: its name is written once over their faces, not eight times under them. */
function byTitle(list) {
  const rows = [];
  for (const a of list) {
    if (rows.at(-1)?.title !== a.title) rows.push({ title: a.title, list: [] });
    rows.at(-1).list.push(a);
  }
  return rows;
}

/** The face of a slot: its قائد, or the outline of one while it waits. */
function SlotFace({ a, className }) {
  return a.leader_id ? (
    <Avatar photo={a.photo} name={avatarName(a)} className={className} />
  ) : (
    <span aria-hidden="true" className={cn('block shrink-0 rounded-full border-[1.5px] border-dashed border-input', className)} />
  );
}

/** Who holds a slot, at the head of its menu: the تشكيلة is adjusted all year long, straight from the page. */
function HolderPicker({ a, page, onPicked }) {
  const { t, leaders, quickAssign } = page;
  // An archived قائد stays on the slot they hold, but is not offered anew; and a
  // slot of one قسم only ever takes a قائد of that قسم
  const options = leaders
    .filter((l) => (l.status === 'active' && leaderFits(l, a.section)) || l.id === a.leader_id)
    .map((l) => ({ value: l.id, label: memberName(l) }));
  // The register can come after the تشكيلة: until then the slot itself says who holds it
  if (a.leader_id && !leaders.length) options.push({ value: a.leader_id, label: memberName(a) });
  return (
    <div className="space-y-1.5 px-1.5 pt-1 pb-2">
      <Label>{t('leader.selectLeader')}</Label>
      <SearchSelect
        value={a.leader_id || ''}
        onChange={(e) => {
          onPicked();
          quickAssign(a, e.target.value);
        }}
        ariaLabel={[a.title, a.leader_id && memberName(a), t('leader.selectLeader')].filter(Boolean).join(' — ')}
        // A name is never cut: it wraps
        className="h-auto min-h-11 py-1.5 leading-snug sm:h-auto sm:min-h-10 [&>span>span]:overflow-visible [&>span>span]:whitespace-normal"
        options={options}
        clearLabel={t('leader.unassigned')}
        placeholder={t('leader.unassigned')}
        searchPlaceholder={t('common.search')}
        emptyLabel={t('common.noResults')}
      />
    </div>
  );
}

// How a slot is drawn: the heads of the فوج in full, who leads a unit, one of its team.
// `text`: an Arabic name in the French page must not run to the far side of its block.
// `mark`: the room of the chevron, where the name stands beside its face
const SLOT = {
  head: {
    box: 'flex-col items-center gap-2.5 text-center sm:flex-row sm:gap-4',
    face: 'size-20 text-2xl',
    name: 'text-[1.0625rem] font-semibold sm:text-[1.0625rem]',
    text: 'w-full sm:w-auto sm:text-left sm:in-[[dir=rtl]]:text-right',
    mark: 'sm:pe-4.5',
  },
  lead: {
    box: 'items-center gap-3',
    face: 'size-16 text-xl',
    name: 'text-[1.0625rem] font-medium sm:text-[1.0625rem]',
    text: 'text-left in-[[dir=rtl]]:text-right',
    mark: 'pe-4.5',
  },
  team: {
    box: 'flex-col items-center gap-1 text-center',
    face: 'size-13 text-base',
    name: 'text-sm font-medium',
    text: 'w-full',
  },
};

/**
 * One slot of the تشكيلة: the face, the name, the مسؤولية when nothing above says it
 * (`title`). The whole of it is one button: for an admin its menu, with who holds it at the
 * head; for everyone else the قائد's file.
 */
function Slot({ a, page, as = 'team', title }) {
  const { t, canEdit, openLeader, addAssistant, setEditingAssignment, removeAssignment } = page;
  const look = SLOT[as];
  const name = a.leader_id ? memberName(a) : t(canEdit ? 'leader.assign' : 'leader.vacant');
  const body = (
    <>
      <SlotFace a={a} className={look.face} />
      <span className={cn('block min-w-0', look.text, canEdit && look.mark)}>
        {/* An empty slot asks an admin to be filled, in the colour of an action */}
        <span className={cn('block leading-snug [overflow-wrap:anywhere]', look.name, !a.leader_id && (canEdit ? 'text-primary' : 'text-muted-foreground'))}>
          <bdi>{name}</bdi>
          {/* It takes no width: a centred name stays under its face */}
          {canEdit && <IconChevronDown className="ms-1 -me-4.5 inline size-3.5 text-muted-foreground" />}
        </span>
        {title && <bdi className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{title}</bdi>}
      </span>
    </>
  );
  const box = cn('flex p-1.5', look.box);
  const button = cn(box, 'focus-ring rounded-xl transition-colors hover:bg-accent/60', as !== 'lead' && 'h-full');
  if (canEdit)
    return (
      <RowMenu
        tile={body}
        label={`${name} — ${a.title} — ${t('common.actions')}`}
        className={cn(button, 'w-full', as === 'head' && 'sm:w-auto')}
        head={(close) => <HolderPicker a={a} page={page} onPicked={close} />}
        items={[
          a.leader_id && { label: t('leader.profile'), icon: <IconArrow className="rtl:rotate-180" />, onSelect: () => openLeader(a.leader_id) },
          { label: t('leader.editAssignment'), icon: <IconPencil />, onSelect: () => setEditingAssignment(a) },
          { label: t('leader.addAssistant'), icon: <IconPlus />, onSelect: () => addAssistant(a) },
          { label: t('common.delete'), icon: <IconTrash />, danger: true, onSelect: () => removeAssignment(a) },
        ]}
      />
    );
  return a.leader_id ? (
    <Link to={`/leaders/${a.leader_id}`} className={button}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** The team under who leads a unit: one row of faces per مسؤولية, a طليعة's after its name. */
function Team({ list, groups = [], page }) {
  const rows = [
    ...byTitle(list).map((r) => ({ ...r, key: r.list[0].id })),
    ...groups.flatMap((g) => byTitle(g.list).map((r) => ({ ...r, key: r.list[0].id, group: g.name }))),
  ];
  return (
    <div className="min-w-0 space-y-3">
      {rows.map((r) => (
        <div key={r.key}>
          <p className="text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts parts={[r.group && <span className="font-semibold text-foreground">{r.group}</span>, r.title]} />
          </p>
          <ul className="-mx-1.5 mt-0.5 grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))]">
            {r.list.map((a) => (
              <li key={a.id} className="min-w-0">
                <Slot a={a} page={page} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const hasTeam = (u) => u.team?.length > 0 || u.groups?.length > 0;

/**
 * A unit of the تشكيلة: its name, who leads it in a large face, the team beside (under, on
 * a phone). `end`: what closes the line of its name (the team's présence).
 */
function Unit({ unit, page }) {
  const { title, lead, leadTitle, team = [], groups, end } = unit;
  return (
    // As wide as the lead's column and its gap: one without a team stands over the column of the teams
    <div className={cn(ITEM_LINE, 'px-4 py-4 sm:px-5 sm:before:hidden', hasTeam(unit) ? 'sm:w-full' : 'sm:w-70')}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h4 className="min-w-0 text-sm font-semibold leading-snug">
          <bdi>{title}</bdi>
        </h4>
        {end}
      </div>
      <div className="mt-1.5 sm:grid sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-x-6">
        {lead && (
          <div className="-mx-1.5">
            <Slot a={lead} page={page} as="lead" title={leadTitle} />
          </div>
        )}
        {hasTeam(unit) && (
          <div className={cn('mt-2.5 sm:mt-0', !lead && 'sm:col-span-2')}>
            <Team list={team} groups={groups} page={page} />
          </div>
        )}
      </div>
    </div>
  );
}

/** The units of a part, a line each; on a wide screen those that follow one another without a team share theirs. */
function Units({ list, page }) {
  const lines = [];
  for (const u of list) {
    const last = lines.at(-1);
    if (last && !hasTeam(u) && !hasTeam(last[0])) last.push(u);
    else lines.push([u]);
  }
  return (
    <ul className="[--line-start:1rem] sm:[--line-start:1.25rem]">
      {lines.map((line) => (
        <li key={line[0].key} className={cn(ITEM_LINE, 'sm:flex sm:flex-wrap')}>
          {line.map((u) => (
            <Unit key={u.key} unit={u} page={page} />
          ))}
        </li>
      ))}
    </ul>
  );
}

/** A part of the تشكيلة on its sheet: the heads of the فوج, the أمانات, the فرق. */
function Part({ title, count, vacant, children }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <Card>
      <section aria-labelledby={id}>
        <div className="flex flex-wrap items-baseline gap-x-2 px-4 pt-4 sm:px-5">
          <h3 id={id} className="text-[1.0625rem] font-semibold">
            {title}
          </h3>
          {count != null && <span className="text-[0.8125rem] tabular-nums text-muted-foreground">{count}</span>}
          {vacant > 0 && (
            <span className="ms-auto text-[0.8125rem] font-semibold text-warning">{t('leader.vacantCount', { count: vacant })}</span>
          )}
        </div>
        {children}
      </section>
    </Card>
  );
}

/**
 * حضور الأمانة on the line of its name: for a team — two قادة in it at least — that this
 * account may take, or for sheets already taken, readable whatever the team became.
 */
function teamPresence(a, helpers, page) {
  const summary = page.amanaRolls[a.id];
  const team = [a, ...helpers].filter((x) => x.leader_id).length >= 2;
  if (!summary?.rolls && !(team && page.canTakeRoll(a))) return null;
  return (
    <AmanaPresenceButton
      title={a.title}
      summary={summary}
      mine={page.isMine(a) && page.canTakeRoll(a)}
      // «قائد جديد» in the header stays the one filled action of the page
      quiet={page.canManageLeaders}
      onOpen={() => page.openPresence(a, [a, ...helpers])}
    />
  );
}

/** التشكيلة وحدةً وحدة: قيادة الفوج، ثم الأمانات، ثم الفرق — لكل منها ورقة، و لكل وحدة سطرها. */
function TachkilaList({ assignments, branches, page, headLabel }) {
  const { t, lng } = page;
  const { head, deputy, secretariats, orphans, helpersOf } = amanaTeams(assignments);
  const units = branchUnits(assignments, branches);
  const top = [head, deputy].filter(Boolean);
  return (
    <>
      {top.length > 0 && (
        <Part
          title={headLabel || t('leader.sectionHead')}
          vacant={vacantIn(top.flatMap((a) => [a, ...helpersOf(a.id)]))}
        >
          <ul className="grid grid-cols-2 gap-x-2 px-2.5 pt-2 pb-4 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-x-6 sm:px-3.5">
            {top.map((a) => (
              <li key={a.id} className="min-w-0">
                <Slot a={a} page={page} as="head" title={a.title} />
                {helpersOf(a.id).length > 0 && <Team list={helpersOf(a.id)} page={page} />}
              </li>
            ))}
          </ul>
        </Part>
      )}
      {secretariats.length + orphans.length > 0 && (
        <Part
          title={t('leader.amanat')}
          count={secretariats.length}
          vacant={vacantIn([...secretariats.flatMap((a) => [a, ...helpersOf(a.id)]), ...orphans])}
        >
          <Units
            page={page}
            list={[
              ...secretariats.map((a) => ({
                key: a.id,
                title: a.title,
                lead: a,
                team: helpersOf(a.id),
                end: teamPresence(a, helpersOf(a.id), page),
              })),
              ...orphans.map((a) => ({ key: a.id, title: a.title, lead: a })),
            ]}
          />
        </Part>
      )}
      {units.length > 0 && (
        <Part title={t('branch.pageTitle')} count={units.length} vacant={vacantIn(units.flatMap((u) => u.list))}>
          <Units
            page={page}
            list={units.map((u) => ({
              key: u.branch.id,
              title: branchName(u.branch, lng),
              lead: u.chief,
              leadTitle: u.chief?.title,
              team: u.assistants,
              groups: u.groups,
            }))}
          />
        </Part>
      )}
    </>
  );
}

/** A node of the organigram: the holder's face, or its outline, and how many more are in the team. */
function OrgNode({ a, label, extra = 0, head = false }) {
  const { t } = useTranslation();
  const filled = !!a.leader_id;
  const body = (
    <>
      <span className="relative">
        <SlotFace a={a} className={head ? 'size-18 text-xl' : 'size-14 text-base'} />
        {extra > 0 && (
          <span
            dir="ltr"
            title={t('leader.teamMore', { count: extra })}
            className="absolute -end-2 -bottom-0.5 rounded-full bg-card px-1.5 py-0.5 text-xs font-semibold leading-none tabular-nums text-muted-foreground shadow-sm"
          >
            <span aria-hidden="true">+{extra}</span>
            <span className="sr-only">{t('leader.teamMore', { count: extra })}</span>
          </span>
        )}
      </span>
      <span className="block w-full">
        <bdi className={cn('block font-medium leading-snug [overflow-wrap:anywhere]', head ? 'text-[1.0625rem]' : 'text-sm', !filled && 'text-muted-foreground')}>
          {filled ? memberName(a) : t('leader.vacant')}
        </bdi>
        <bdi className={cn('mt-0.5 block leading-snug text-muted-foreground', head ? 'text-[0.8125rem]' : 'text-xs')}>{label || a.title}</bdi>
      </span>
    </>
  );
  const box = 'flex h-full flex-col items-center gap-2 rounded-xl px-1.5 py-2 text-center';
  return filled ? (
    <Link to={`/leaders/${a.leader_id}`} className={cn(box, 'focus-ring transition-colors hover:bg-accent/60')}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

// Three abreast on a phone, four on a wide screen; the last ones stay under the trunk
const ORG_CELL = 'w-1/3 max-w-30 min-w-0 xl:w-1/4';

const VLine = () => <div aria-hidden="true" className="h-5 w-px bg-border" />;

function OrgPanel({ title, children }) {
  return (
    <section className="rounded-2xl bg-field px-2 py-3 sm:p-4">
      <h3 className="mb-1.5 text-center text-sm font-semibold">{title}</h3>
      <ul className="flex flex-wrap justify-center gap-y-1">{children}</ul>
    </section>
  );
}

/**
 * الهيكلية: عميد الفوج، فنائبه، ثم يتفرّع الخط إلى الأمانات و الفرق — رؤوسها وحدها،
 * و «+N» عدد من في فريق كل منها. تفاصيل الفرق في عرض اللائحة. الرتبة تُستنتج من
 * ترتيب الصفوف (sort_order) لا من نص المسؤولية — النصوص قابلة للتعديل.
 */
function OrgTree({ assignments, branches, page }) {
  const { t, lng } = page;
  const { head, deputy, secretariats, orphans, helpersOf } = amanaTeams(assignments);
  const units = branchUnits(assignments, branches);
  const amanaNodes = [...secretariats, ...orphans];
  const split = amanaNodes.length > 0 && units.length > 0;
  return (
    <div className="flex flex-col items-center">
      {head && (
        <div className="w-full max-w-64">
          <OrgNode a={head} extra={helpersOf(head.id).length} head />
        </div>
      )}
      {head && deputy && <VLine />}
      {deputy && (
        <div className="w-full max-w-64">
          <OrgNode a={deputy} extra={helpersOf(deputy.id).length} head />
        </div>
      )}
      {(head || deputy) && (amanaNodes.length > 0 || units.length > 0) && (
        <>
          <VLine />
          {/* The trunk forks to the two panels, whose centres sit half a gap apart */}
          {split && <div aria-hidden="true" className="hidden h-5 w-[calc(50%+0.5rem)] border-x border-t border-border md:block" />}
        </>
      )}
      <div className={cn('grid w-full grid-cols-1 gap-4', split && 'md:grid-cols-2')}>
        {amanaNodes.length > 0 && (
          <OrgPanel title={t('leader.amanat')}>
            {amanaNodes.map((a) => (
              <li key={a.id} className={ORG_CELL}>
                <OrgNode a={a} extra={helpersOf(a.id).length} />
              </li>
            ))}
          </OrgPanel>
        )}
        {units.length > 0 && (
          <OrgPanel title={t('branch.pageTitle')}>
            {units.map((u) => (
              <li key={u.branch.id} className={ORG_CELL}>
                <OrgNode a={u.chief || u.list[0]} label={branchName(u.branch, lng)} extra={u.list.length - 1} />
              </li>
            ))}
          </OrgPanel>
        )}
      </div>
    </div>
  );
}

function TachkilaSkeleton() {
  return (
    <Card aria-busy="true" className="space-y-7 p-4 sm:p-5">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="space-y-3">
          <Skeleton className="h-3.5 w-32" />
          <div className="flex items-center gap-3">
            <Skeleton className="size-16 rounded-full" />
            <Skeleton className="h-4 w-40" />
          </div>
          <div className="flex gap-4">
            {Array.from({ length: 4 }, (_, j) => (
              <Skeleton key={j} className="size-13 rounded-full" />
            ))}
          </div>
        </div>
      ))}
    </Card>
  );
}

/* ============================================================
   القادة
   ============================================================ */

const Dash = () => <span className="text-muted-foreground">—</span>;

/**
 * One قائد in the register. The whole row opens the profile; the name is the real
 * link, and the phone and the menu keep their own clicks. Columns appear with the
 * card's width, not the viewport's — the same register as the عناصر page.
 */
function LeaderRow({ l, page, onOpen }) {
  const { t, isAdmin, bothSections, revokeAccount, setAccountFor, setEditingLeader, removeLeader, purgeLeader } = page;
  const { canManageLeaders, canArchiveLeaders, canPurgeLeaders, leaderMenu } = page;
  const name = memberName(l);
  const href = `/leaders/${l.id}`;
  const inactive = l.status !== 'active';
  // Each action for who holds its right; the account, the admin's alone
  const actions = [
    canManageLeaders && { label: t('common.edit'), icon: <IconPencil />, onSelect: () => setEditingLeader(l) },
    isAdmin &&
      (l.account_user_id
        ? { label: t('leader.accountRevoke'), icon: <IconKey />, onSelect: () => revokeAccount(l) }
        : { label: t('leader.accountCreate'), icon: <IconKey />, onSelect: () => setAccountFor(l) }),
    // Archivé : il ne reste qu'à l'effacer pour de bon
    inactive
      ? canPurgeLeaders && { label: t('member.purge'), icon: <IconTrash />, danger: true, onSelect: () => purgeLeader(l) }
      : canArchiveLeaders && { label: t('common.delete'), icon: <IconTrash />, danger: true, onSelect: () => removeLeader(l) },
  ].filter(Boolean);
  const age = ageOf(l.birth_date);
  // In ladder order, the highest last: it is the قائد's level
  const courses = TRAINING_COURSES.filter((c) => l.training_level?.includes(c)).map((c) => t(`leader.courseShort.${c}`));
  const top = courses.at(-1);
  const phone = phoneNumbers(l.phone)[0];
  const marked = l.present_count + l.absent_count;
  const rate = marked > 0 ? Math.round((l.present_count / marked) * 100) : null;
  const card = l.card?.total > 0 ? l.card : null;
  // I4: the account no longer follows the التشكيلة — fixed from the admin page
  const drift = isAdmin && ['drift', 'absent', 'archived'].includes(l.account_tachkila_status) && l.account_tachkila_status;

  return (
    <tr
      onClick={(e) => {
        if (e.target.closest('a, button') || window.getSelection()?.toString()) return;
        onOpen(href);
      }}
      className="group cursor-pointer transition-colors hover:bg-accent/40"
    >
      {/* w-full + max-w-0: the name column takes what the others leave */}
      <td className={cn(ROW_LINE, 'h-16 w-full max-w-0 py-2 ps-4 pe-2 before:inset-s-17.5 @2xl:h-14.5 @2xl:ps-5 @2xl:before:inset-s-0')}>
        <div className="flex items-center gap-3">
          <Avatar
            photo={l.photo}
            name={avatarName(l)}
            className={cn('size-10.5 @2xl:size-9 @2xl:text-xs', inactive && 'opacity-60 grayscale')}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <Link
                to={href}
                dir="auto"
                className={cn(
                  'focus-ring rounded-sm text-left text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] group-hover:text-primary @2xl:text-[0.9375rem] in-[[dir=rtl]]:text-right',
                  inactive && 'text-muted-foreground'
                )}
              >
                {name}
              </Link>
              <CodeTag code={l.code} className="hidden @2xl:inline" />
              {/* من له حساب دخول — جواب «من يدخل الموقع؟» من القائمة نفسها */}
              {isAdmin && l.account_username && (
                <span title={`${t('leader.colAccount')}: ${l.account_username}`} className="text-muted-foreground">
                  <IconKey className="size-3.5" />
                  <span className="sr-only">
                    {t('leader.colAccount')}: {l.account_username}
                  </span>
                </span>
              )}
              {inactive && <Badge variant="secondary">{t('member.inactive')}</Badge>}
            </div>
            <div className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
              <MetaParts
                parts={[
                  ...(l.roles.length ? l.roles.map((r) => r.title) : [t('leader.noRole')]),
                  // All أقسام in one register: whoever is not of الفتيان says which قسم
                  bothSections && l.section !== 'M' && t(`section.${l.section}`),
                ]}
              />
            </div>
            {/* Phones: age, level and code fold in here; wider cards give them columns */}
            <div className="text-[0.8125rem] leading-snug text-muted-foreground @2xl:hidden">
              <MetaParts parts={[age != null && t('common.age', { count: age }), top, l.code]} />
            </div>
            {(l.late_decisions > 0 || drift) && (
              <div className="mt-0.5 text-[0.8125rem] font-semibold leading-snug">
                <MetaParts
                  parts={[
                    // تكاليف past their date (meetings.read only): his «Réunions» tab lists them
                    l.late_decisions > 0 && (
                      <span className="text-destructive">{t('leader.lateTasks', { count: l.late_decisions })}</span>
                    ),
                    drift && (
                      <span title={t(`admin.tachkila.${drift}Hint`, { year: l.year })} className="text-warning">
                        {t(`admin.tachkila.${drift}`)}
                      </span>
                    ),
                  ]}
                />
              </div>
            )}
          </div>
          {/* Phones: his présence as an animator at the end of the line */}
          {rate !== null && (
            <span className="shrink-0 text-end leading-tight @2xl:hidden">
              <RateValue rate={rate} className="block text-[0.9375rem]" />
              <span className="block text-xs tabular-nums text-muted-foreground">
                {l.present_count}/{marked}
              </span>
            </span>
          )}
        </div>
      </td>

      <td className={cn(ROW_LINE, 'hidden whitespace-nowrap px-3 text-sm tabular-nums @2xl:table-cell')}>{age ?? <Dash />}</td>

      <td className={cn(ROW_LINE, 'hidden px-3 leading-tight @2xl:table-cell')}>
        {top ? (
          <>
            <span className="block text-sm whitespace-nowrap">{top}</span>
            {courses.length > 1 && (
              // Three short names fit on one line: the name's column gives way, not this one
              <span className="mt-0.5 block w-max max-w-40 text-[0.8125rem] text-muted-foreground">
                {courses.slice(0, -1).join(t('member.listSep'))}
              </span>
            )}
          </>
        ) : (
          <span className="text-[0.8125rem] whitespace-nowrap text-muted-foreground">{t('leader.noCourse')}</span>
        )}
      </td>

      <td className={cn(ROW_LINE, 'hidden px-3 leading-tight whitespace-nowrap @3xl:table-cell')}>
        {l.years_ghadir != null ? (
          <>
            <span className="text-sm tabular-nums">{l.years_ghadir}</span>{' '}
            <span className="text-[0.8125rem] text-muted-foreground">{t('common.yearsUnit', { count: l.years_ghadir })}</span>
            {l.years_total > l.years_ghadir && (
              <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                {t('leader.totalShort', { count: l.years_total })}
              </span>
            )}
          </>
        ) : (
          <Dash />
        )}
      </td>

      {/* Présence as an animator; how many أنشطة they led as the main one under it */}
      <td className={cn(ROW_LINE, 'hidden px-3 leading-tight whitespace-nowrap @3xl:table-cell')}>
        {rate !== null ? (
          <span className="flex items-baseline gap-1.5">
            <RateValue rate={rate} className="text-sm" />
            <span className="text-[0.8125rem] tabular-nums text-muted-foreground">
              {l.present_count}/{marked}
            </span>
          </span>
        ) : (
          <Dash />
        )}
        {l.sessions_count > 0 && (
          <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
            {t('leader.ledOf', { led: l.led_count ?? 0, count: l.sessions_count })}
          </span>
        )}
      </td>

      <td dir="ltr" className={cn(ROW_LINE, 'hidden px-3 text-left text-sm tabular-nums whitespace-nowrap @4xl:table-cell in-[[dir=rtl]]:text-right')}>
        {card ? (
          <>
            {card.done_count}
            <span className="text-muted-foreground"> / {card.total}</span>
          </>
        ) : (
          <Dash />
        )}
      </td>

      <td className={cn(ROW_LINE, 'hidden px-3 whitespace-nowrap @5xl:table-cell')}>
        {phone ? (
          <a
            href={telHref(phone)}
            dir="ltr"
            aria-label={`${t('member.call')} ${name}`}
            className="focus-ring rounded-sm text-sm tabular-nums hover:text-primary hover:underline"
          >
            {fmtPhone(phone)}
          </a>
        ) : (
          <Dash />
        )}
      </td>

      {/* Tap to call — gone once the card is wide enough to show the number itself */}
      <td className={cn(ROW_LINE, '@5xl:hidden', leaderMenu ? '@2xl:pe-0' : 'pe-2 before:inset-e-4 @2xl:pe-1 @2xl:before:inset-e-0')}>
        {phone && (
          <a
            href={telHref(phone)}
            aria-label={`${t('member.call')} ${name}`}
            title={fmtPhone(phone)}
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-lg text-primary transition-colors hover:bg-accent @2xl:h-9 @2xl:w-9"
          >
            <IconPhone />
          </a>
        )}
      </td>

      {leaderMenu && (
        <td className={cn(ROW_LINE, 'pe-1.5 before:inset-e-4 @2xl:pe-3 @2xl:before:inset-e-0')}>
          {actions.length > 0 && (
            <RowMenu label={`${t('common.actions')} — ${name}`} items={actions} className="max-sm:w-9" />
          )}
        </td>
      )}
    </tr>
  );
}

function RegisterSkeleton() {
  return (
    <div className="divide-y divide-border" aria-busy="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-10.5 rounded-full @2xl:size-9" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ============================================================
   Page
   ============================================================ */

const TABS = ['tachkila', 'leaders', 'dues'];

export default function Leaders() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  // اشتراك القادة: تبويب لمن يملك صلاحيته وحده
  const canDues = usePerms().has('leaders.dues');
  // حضور فريق أيّ أمانة — الأمين يسجّل حضور فريقه بلا هذه الصلاحية
  const canAnyAmanaRoll = usePerms().has('leaders.attendance');
  // The قائد's file itself: adding and editing it, archiving it, deleting it for good.
  // His account stays the admin's (isAdmin).
  const canManageLeaders = usePerms().has('leaders.manage');
  const canArchiveLeaders = usePerms().has('leaders.delete');
  const canPurgeLeaders = usePerms().has('leaders.purge');
  const leaderMenu = canManageLeaders || canArchiveLeaders || canPurgeLeaders;
  // The أمانة whose présence dialog is open, with the مسؤولية of each قائد of its team.
  // Kept while the dialog closes, so it leaves with its content.
  const [presence, setPresence] = useState(null);

  const [year, setYear] = useState(null);
  // The القادة list's filters live in the URL (LEADER_FILTER_KEYS): «back» from a
  // profile keeps them, and the PDF export receives the same query
  const [sp, patch] = useUrlFilters();
  const [query, setQuery] = useUrlField(sp, patch, 'q');
  const lf = Object.fromEntries(LEADER_FILTER_KEYS.map((k) => [k, sp.get(k) || '']));
  // A hand-edited or stale address falls back to the default rather than an empty list
  if (!['inactive', 'all'].includes(lf.status)) lf.status = '';
  if (lf.course && lf.course !== 'none' && !TRAINING_COURSES.includes(lf.course)) lf.course = '';
  if (!isAdmin || !['with', 'without'].includes(lf.account)) lf.account = '';
  // 'list' = وحدةً وحدة، 'tree' = الهيكلية. تفضيل يبقى من زيارة لأخرى.
  const [view, setView] = useLocalStorage('leaders.tachkilaView', 'list');
  // Which section the page shows — kept from one visit to the next, like the view
  const [tab, setTab] = useLocalStorage('leaders.tab', 'tachkila');
  // A link may ask for a tab (a الصندوق line of اشتراكات القادة opens «dues»): taken
  // once, then dropped from the address so the remembered tab rules again
  useEffect(() => {
    const wanted = sp.get('tab');
    if (!wanted) return;
    if (TABS.includes(wanted)) setTab(wanted);
    patch({ tab: '' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the address of the first visit only
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editingLeader, setEditingLeader] = useState(null);
  const [editingAssignment, setEditingAssignment] = useState(null);
  // القائد الذي يُنشأ له حساب دخول
  const [accountFor, setAccountFor] = useState(null);
  const [creatingYear, setCreatingYear] = useState(false);

  // Bug 13 : présence et أنشطة de l'année scoute en cours, ou depuis toujours
  const [statsPeriod, setStatsPeriod] = useState('');
  const leadersRes = useFetch(statsPeriod ? `/leaders?period=${statsPeriod}` : '/leaders');
  const branchesRes = useFetch('/branches');
  // null = both أقسام on screen (an admin who has not narrowed the app to one)
  const { section: onScreen } = useSection();
  const bothSections = !onScreen;
  // Les listes de quartiers / regions ne servent qu'au formulaire (leaders.manage)
  const { lists: lookupLists, create: createLookup } = useLeaderLookups(!canManageLeaders);
  const tachkilaRes = useFetch(year ? `/tachkila?year=${encodeURIComponent(year)}` : '/tachkila');

  const leaders = leadersRes.data || [];
  const branches = branchesRes.data || [];
  const tachkila = tachkilaRes.data || {
    years: [],
    year: null,
    assignments: [],
    template: [],
    missing_count: 0,
    locked: false,
  };
  // A سنة مقفلة is frozen: the server refuses every change, and only an admin can unlock it
  const locked = !!tachkila.locked;
  // حضور الأمانات is taken on the تشكيلة in force — the latest year, never an older one
  const currentYear = !tachkila.year || tachkila.year === tachkila.years[0];
  const isMine = (a) => !!user?.leader_id && Number(user.leader_id) === Number(a.leader_id);
  const canTakeRoll = (a) => currentYear && (canAnyAmanaRoll || isMine(a));
  // With leaders.read a قائد opens this page read-only — changing the التشكيلة stays admin-only
  const canEdit = isAdmin && !locked;

  // The server answers 423 { error: 'year_locked' } if the freeze was set from another device
  const errMsg = (err) =>
    err.message === 'year_locked'
      ? t('leader.lockedError')
      : err.message === 'leader_outside_section'
        ? t('section.leaderOutside')
        : // Archiving or deleting a قائد given to an account: not an admin's, not one's own
          err.message === 'leader_has_admin_account'
          ? t('leader.removeAdminRefused')
          : err.message === 'leader_is_self'
            ? t('leader.removeSelfRefused')
            : displayError(err);

  function reloadAll() {
    leadersRes.reload({ quiet: true });
    tachkilaRes.reload({ quiet: true });
  }

  // سحب الدخول: حذف الحساب المربوط. الجلسات المفتوحة تسقط مع الحساب.
  async function revokeAccount(l) {
    if (
      !(await confirm({ confirmLabel: t('leader.accountRevoke'),
        title: t('leader.accountRevoke'),
        message: t('leader.accountRevokeConfirm', { username: l.account_username }),
      }))
    )
      return;
    try {
      await api.del(`/users/${l.account_user_id}`);
      leadersRes.reload({ quiet: true });
      toast.success(t('leader.accountRevoked'));
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  async function removeLeader(l) {
    if (!(await confirm({ confirmLabel: t('common.delete'), title: t('common.delete'), message: t('leader.confirmDelete') }))) return;
    try {
      await api.del(`/leaders/${l.id}`);
      reloadAll();
      toast.success(t('leader.deleted'));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function purgeLeader(l) {
    const ok = await confirm({
      title: t('member.purge'),
      message: t('leader.purgeConfirm', { name: memberName(l) }),
      typeToConfirm: l.code,
      typeLabel: t('member.purgeType', { code: l.code }),
      confirmLabel: t('member.purge'),
    });
    if (!ok) return;
    try {
      await api.del(`/leaders/${l.id}/purge`);
      reloadAll();
      toast.success(t('member.purged', { count: 1 }));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  // Freeze / unfreeze the whole تشكيلة of the selected year. Admin only, server-enforced.
  async function toggleLock() {
    const next = !locked;
    const ok = await confirm({ confirmLabel: t(next ? 'leader.lock' : 'leader.unlock'), destructive: false,
      title: t(next ? 'leader.lock' : 'leader.unlock'),
      message: t(next ? 'leader.confirmLock' : 'leader.confirmUnlock', { year: tachkila.year }),
    });
    if (!ok) return;
    try {
      await api.post('/tachkila/lock', { year: tachkila.year, locked: next });
      reloadAll();
      toast.success(t(next ? 'leader.lockedToast' : 'leader.unlockedToast'));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function removeAssignment(a) {
    if (!(await confirm({ confirmLabel: t('common.delete'), title: t('common.delete'), message: t('leader.confirmDeleteAssignment') }))) return;
    try {
      await api.del(`/tachkila/${a.id}`);
      reloadAll();
      toast.success(t('leader.assignmentDeleted'));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  // Assign / unassign a قائد straight from the page, so the تشكيلة can be adjusted any time of the year
  async function quickAssign(a, leaderId) {
    try {
      await api.put(`/tachkila/${a.id}`, { leader_id: leaderId === '' ? null : Number(leaderId) });
      reloadAll();
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  // A مساعد sits right under its chef: same فرقة, same sort_order (the newer id breaks the tie)
  function addAssistant(a) {
    setEditingAssignment({
      leader_id: '',
      title: `${t('leader.assistantPrefix')} ${a.title}`,
      branch_id: a.branch_id ?? '',
      group_id: a.group_id ?? '',
      // مساعد أمانةٍ يتبعها؛ و إن كان التوصيف نفسه تابعًا فالمساعد الجديد يتبع أمينه هو
      parent_id: a.branch_id ? '' : (a.parent_id ?? a.id ?? ''),
      sort_order: a.sort_order ?? 0,
      // في قسم من يساعده
      section: a.section,
    });
  }

  async function fillTemplate() {
    try {
      const { added } = await api.post('/tachkila/fill', { year: tachkila.year });
      reloadAll();
      toast.success(added > 0 ? t('leader.templateFilled', { count: added }) : t('leader.templateComplete'));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  const amanat = tachkila.assignments.filter((a) => a.role_type === 'amana');

  // Search reaches what a قائد would type: a name, an مسؤولية, a phone number. The
  // typed text filters at once; the URL catches up a moment later.
  const filteredLeaders = filterLeaders(leaders, { ...lf, q: query });
  // The list's whole population under the current status — what the tab counts
  const inStatus = filterLeaders(leaders, { status: lf.status });
  // قادة the default view leaves out (archived), among those the other filters keep
  const hiddenInactive = lf.status ? 0 : filterLeaders(leaders, { ...lf, q: query, status: 'inactive' }).length;
  const hasInactive = leaders.some((l) => l.status !== 'active');
  const filtering = !!(query.trim() || lf.role || lf.course || lf.account || lf.status);
  function clearLeaderFilters() {
    setQuery('');
    patch(Object.fromEntries(LEADER_FILTER_KEYS.map((k) => [k, ''])));
  }
  // The export lists what the القادة tab shows; from the تشكيلة tab, every active قائد
  const exportQuery = new URLSearchParams(
    Object.entries({ ...lf, q: sp.get('q') || '' }).filter(([, v]) => v)
  ).toString();

  // The training ladder as the list's own questions: how many قادة hold each course, and
  // a tap away, who. Counted under the other filters: a count is what its tab will show
  const anyCourse = lf.course ? filterLeaders(leaders, { ...lf, q: query, course: '' }) : filteredLeaders;
  const courseTabs = [
    { value: '', label: t('leader.allCourses'), count: anyCourse.length },
    ...TRAINING_COURSES.map((c) => ({
      value: c,
      label: t(`leader.courseShort.${c}`),
      count: anyCourse.filter((l) => l.training_level.includes(c)).length,
    })),
    { value: 'none', label: t('leader.noCourse'), count: anyCourse.filter((l) => !l.training_level.length).length },
  ];
  // How many قادة each holds, on a phone's chips as in the list of a wide screen
  const roleOptions = [
    ...branches.map((b) => ({ value: String(b.id), label: branchName(b, i18n.language) })),
    { value: 'amana', label: t('leader.amanat') },
    { value: 'none', label: t('leader.noRole') },
  ].map((o) => ({ ...o, count: filterLeaders(leaders, { status: lf.status, role: o.value }).length }));
  // The rarer filters wait in their sheet; each one that is on shows as a chip
  const chips = [
    lf.account && {
      key: 'account',
      label: t('leader.colAccount'),
      value: t(lf.account === 'with' ? 'leader.accountWith' : 'leader.accountWithout'),
      clear: () => patch({ account: '' }),
    },
    lf.status && {
      key: 'status',
      label: t('member.status'),
      value: t(lf.status === 'inactive' ? 'leader.statusInactive' : 'leader.statusBoth'),
      clear: () => patch({ status: '' }),
    },
    statsPeriod && {
      key: 'period',
      label: t('statsPeriod.label'),
      value: t('statsPeriod.allTime'),
      clear: () => setStatsPeriod(''),
    },
  ].filter(Boolean);
  function clearChips() {
    patch({ account: '', status: '' });
    setStatsPeriod('');
  }

  // What the rows and the تشكيلة need from the page
  const page = {
    t,
    lng: i18n.language,
    canEdit,
    isAdmin,
    canManageLeaders,
    canArchiveLeaders,
    canPurgeLeaders,
    leaderMenu,
    bothSections,
    leaders,
    openLeader: (id) => navigate(`/leaders/${id}`),
    quickAssign,
    addAssistant,
    removeAssignment,
    setEditingAssignment,
    revokeAccount,
    setAccountFor,
    setEditingLeader,
    removeLeader,
    purgeLeader,
    amanaRolls: tachkila.amana_rolls || {},
    canTakeRoll,
    isMine,
    openPresence: (root, team) =>
      setPresence({
        root,
        titles: new Map(team.filter((x) => x.leader_id).map((x) => [x.leader_id, x.title])),
        open: true,
      }),
  };
  const current = TABS.includes(tab) && (tab !== 'dues' || canDues) ? tab : 'tachkila';
  const filled = tachkila.assignments.filter((a) => a.leader_id).length;
  const total = tachkila.assignments.length;
  // Each قسم has its own تشكيلة — its own head, أمانات and فرق. Shown together, they
  // stay two organigrams one under the other instead of one that mixes them.
  const tachkilaParts = bothSections
    ? SECTIONS.map((s) => ({ section: s, list: tachkila.assignments.filter((a) => a.section === s) })).filter(
        (p) => p.list.length > 0
      )
    : [{ section: null, list: tachkila.assignments }];
  // قسم الفتيات و الفرنكوفون يقود كلًّا منهما مسؤوله لا عميد الفوج: رأس تشكيلته «قيادة القسم»
  const renderTachkila = (list, section) =>
    view === 'tree' ? (
      <Card className="px-4 py-5 sm:p-6">
        <OrgTree assignments={list} branches={branches} page={page} />
      </Card>
    ) : (
      <TachkilaList
        assignments={list}
        branches={branches}
        page={page}
        headLabel={(section || onScreen) && (section || onScreen) !== 'M' ? t('section.head') : null}
      />
    );

  const canAdd = canEdit && !!tachkila.year;
  const fillLabel = t('leader.fillTemplate', { count: tachkila.missing_count });

  return (
    <div className="mx-auto w-full max-w-[68rem] space-y-4 sm:space-y-5">
      <PageHeader
        title={t('leader.title')}
        description={
          leadersRes.data && tachkilaRes.data ? (
            <MetaParts
              parts={[
                t('member.rosterLeaders', { count: leaders.filter((l) => l.status === 'active').length }),
                total > 0 && (filled === total ? t('leader.allFilled') : t('leader.filledHint', { filled, total })),
              ]}
            />
          ) : (
            '\u00a0'
          )
        }
        beside
      >
        <ExportPdfButton kind="leaders-list" id={0} query={current === 'leaders' ? exportQuery : ''} compact />
        {isAdmin && (
          // Fiche à compléter: each قائد fills what his file lacks, from a WhatsApp link
          <HeaderAction
            icon={<IconListChecks />}
            label={t('memberForms.title')}
            onClick={() => navigate('/members/forms?who=leaders')}
          />
        )}
        {canManageLeaders && (
          <HeaderAction
            variant="default"
            icon={<IconPlus strokeWidth={2.25} />}
            label={t('leader.addLeader')}
            onClick={() => setEditingLeader(EMPTY_LEADER)}
          />
        )}
      </PageHeader>

      {leadersRes.error && (
        <ErrorState message={t('error.loadFailed')} onRetry={leadersRes.reload} retryLabel={t('error.retry')} />
      )}

      <div className="space-y-4">
        <UnderlineTabs
          items={[
            { id: 'tachkila', label: t('leader.tachkila') },
            { id: 'leaders', label: t('leader.leadersList'), count: leadersRes.data ? inStatus.length : null },
            ...(canDues ? [{ id: 'dues', label: t('dues.tab') }] : []),
          ]}
          value={current}
          onChange={setTab}
          label={t('leader.sections')}
          idPrefix="leaders-tab"
          panelId="leaders-tabpanel"
        />

        <div role="tabpanel" id="leaders-tabpanel" aria-labelledby={`leaders-tab-${current}`}>
          {current === 'dues' ? (
            <LeaderDues />
          ) : current === 'tachkila' ? (
            /* ---------- التشكيلة ---------- */
            <div className="space-y-3.5 sm:space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {/* The year reads as the title of what is under it */}
                {tachkila.years.length > 0 && (
                  <Select
                    value={tachkila.year || ''}
                    onChange={(e) => setYear(e.target.value)}
                    aria-label={t('leader.year')}
                    className="-ms-2.5 w-auto gap-1 border-transparent bg-transparent px-2.5 text-[1.0625rem] font-semibold tabular-nums hover:border-transparent hover:bg-accent/60"
                  >
                    {tachkila.years.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </Select>
                )}
                <SegmentedControl
                  label={t('leader.viewLabel')}
                  value={view}
                  onChange={setView}
                  className="max-sm:order-last max-sm:flex max-sm:w-full"
                  options={[
                    { value: 'list', label: t('leader.viewList') },
                    { value: 'tree', label: t('leader.viewTree') },
                  ]}
                />
                <span className="grow" />
                {/* Outline: the header's «قائد جديد» stays the one filled action on screen */}
                {canAdd && (
                  <Button variant="outline" onClick={() => setEditingAssignment(EMPTY_ASSIGNMENT)} className="max-sm:hidden">
                    <IconPlus />
                    {t('leader.addAssignment')}
                  </Button>
                )}
                {/* The year's rarer actions, one menu away — on a phone, the new مسؤولية too */}
                {isAdmin && (
                  <RowMenu
                    label={t('common.actions')}
                    variant="outline"
                    size="icon"
                    items={[
                      canAdd && {
                        label: t('leader.addAssignment'),
                        icon: <IconPlus />,
                        className: 'sm:hidden',
                        onSelect: () => setEditingAssignment(EMPTY_ASSIGNMENT),
                      },
                      canAdd && tachkila.missing_count > 0 && { label: fillLabel, icon: <IconShield />, onSelect: fillTemplate },
                      { label: t('leader.newYear'), icon: <IconPlus />, onSelect: () => setCreatingYear(true) },
                      tachkila.year && !locked && { label: t('leader.lock'), icon: <IconLock />, onSelect: toggleLock },
                    ]}
                  />
                )}
              </div>

              <DetailSheet>
                {locked && (
                  <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-xl bg-warning-soft px-4 py-3">
                    <IconLock className="size-5 shrink-0 text-warning" />
                    <p className="min-w-48 flex-1 text-sm font-medium">
                      {t('leader.lockedHint', {
                        by: tachkila.locked_by || '—',
                        admin: isAdmin ? t('leader.lockedHintAdmin') : t('leader.lockedHintUser'),
                      })}
                    </p>
                    {isAdmin && (
                      <Button size="sm" variant="outline" onClick={toggleLock}>
                        <IconLock />
                        {t('leader.unlock')}
                      </Button>
                    )}
                  </div>
                )}

                {tachkilaRes.loading || branchesRes.loading ? (
                  <TachkilaSkeleton />
                ) : tachkilaRes.error ? (
                  <ErrorState message={t('error.loadFailed')} onRetry={tachkilaRes.reload} retryLabel={t('error.retry')} />
                ) : total === 0 ? (
                  <Card>
                    <EmptyState
                      icon={<IconShield className="h-6 w-6" />}
                      title={t('leader.noAssignments')}
                      action={
                        canAdd && tachkila.missing_count > 0 ? (
                          <Button variant="outline" onClick={fillTemplate}>
                            <IconShield />
                            {fillLabel}
                          </Button>
                        ) : null
                      }
                    />
                  </Card>
                ) : tachkilaParts.length === 1 ? (
                  renderTachkila(tachkilaParts[0].list, tachkilaParts[0].section)
                ) : (
                  tachkilaParts.map((p) => (
                    <section key={p.section} className="space-y-4 sm:pt-2" aria-labelledby={`tachkila-${p.section}`}>
                      <h2 id={`tachkila-${p.section}`} className="text-xl font-semibold tracking-[-0.018em]">
                        {t(`section.name${p.section}`)}
                      </h2>
                      {renderTachkila(p.list, p.section)}
                    </section>
                  ))
                )}

                {!locked && total > 0 && (
                  <p className="text-[0.8125rem] leading-snug text-muted-foreground sm:px-5">
                    {view === 'tree' ? t('leader.treeHint') : canEdit ? t('leader.tachkilaHint') : t('leader.readOnlyHint')}
                  </p>
                )}
              </DetailSheet>
            </div>
          ) : (
            /* ---------- القادة ---------- */
            <div className="space-y-3.5 sm:space-y-4">
              <div className="flex items-center gap-2">
                <SearchInput value={query} onChange={setQuery} placeholder={t('leader.searchPlaceholder')} className="min-w-0" />
                <FilterButton count={chips.length} label={t('member.moreFilters')} onClick={() => setFiltersOpen(true)} />
                <FilterSelect
                  value={lf.role}
                  onChange={(role) => patch({ role })}
                  allLabel={t('leader.allLeaders')}
                  ariaLabel={t('leader.role')}
                  className="hidden w-auto min-w-52 rounded-xl sm:flex sm:h-10.5"
                  icon={<IconShield className="opacity-60" />}
                  options={roleOptions.map((o) => ({
                    value: o.value,
                    label: (
                      <>
                        <bdi>{o.label}</bdi>
                        <span className="ms-2 font-normal tabular-nums text-muted-foreground">{o.count}</span>
                      </>
                    ),
                  }))}
                />
              </div>
              {/* Whose فرقة or أمانة: chips under the thumb on a phone, a list beside the search above */}
              <ChipRow
                className="sm:hidden"
                label={t('leader.role')}
                value={lf.role}
                onChange={(role) => patch({ role })}
                options={[{ value: '', label: t('member.tabAll'), count: inStatus.length }, ...roleOptions]}
              />
              <FilterChips chips={chips} onClearAll={clearChips} />

              {!leadersRes.error && (
                // relative: the sr-only labels inside are absolutely positioned, and must
                // be clipped here rather than stretch the page
                <PageSheet className="@container relative overflow-hidden">
                  <SheetTabs
                    label={t('leader.figTraining')}
                    options={courseTabs}
                    value={lf.course}
                    onChange={(course) => patch({ course })}
                  />
                  {!leadersRes.data ? (
                    <RegisterSkeleton />
                  ) : filteredLeaders.length === 0 ? (
                    filtering ? (
                      <EmptyState
                        icon={<IconUsers className="h-6 w-6" />}
                        title={t('common.noResults')}
                        action={
                          <Button variant="outline" onClick={clearLeaderFilters}>
                            {t('common.clearFilters')}
                          </Button>
                        }
                      >
                        {t('common.noResultsHint')}
                      </EmptyState>
                    ) : (
                      <EmptyState
                        icon={<IconUsers className="h-6 w-6" />}
                        title={t('leader.noLeaders')}
                        action={
                          // Outline: the header's «قائد جديد» stays the one filled action on screen
                          canManageLeaders ? (
                            <Button variant="outline" onClick={() => setEditingLeader(EMPTY_LEADER)}>
                              <IconPlus />
                              {t('leader.addLeader')}
                            </Button>
                          ) : null
                        }
                      />
                    )
                  ) : (
                    <table className="w-full text-sm">
                      <thead className="hidden border-y border-border bg-field/70 @2xl:table-header-group">
                        <tr>
                          <Th className="ps-5">{t('leader.colLeader')}</Th>
                          <Th>{t('member.age')}</Th>
                          <Th>{t('leader.colTraining')}</Th>
                          <Th className="hidden @3xl:table-cell">{t('leader.colService')}</Th>
                          <Th className="hidden @3xl:table-cell">{t('leader.colPresence')}</Th>
                          <Th className="hidden @4xl:table-cell" title={t('leader.cardHint')}>
                            {t('leader.colCard')}
                          </Th>
                          <Th className="hidden @5xl:table-cell">{t('leader.phone')}</Th>
                          <Th className="@5xl:hidden">
                            <span className="sr-only">{t('member.call')}</span>
                          </Th>
                          {leaderMenu && (
                            <Th className="pe-3">
                              <span className="sr-only">{t('common.actions')}</span>
                            </Th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredLeaders.map((l) => (
                          <LeaderRow key={l.id} l={l} page={page} onOpen={navigate} />
                        ))}
                      </tbody>
                    </table>
                  )}

                  {leadersRes.data && hiddenInactive > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-x-2 border-t border-border px-4 py-2.5 text-sm text-muted-foreground">
                      {t('leader.inactiveHidden', { count: hiddenInactive })}
                      <button
                        type="button"
                        onClick={() => patch({ status: 'all' })}
                        className="focus-ring min-h-11 cursor-pointer rounded px-1 font-medium text-primary hover:underline sm:min-h-0"
                      >
                        {t('member.showInactive')}
                      </button>
                    </div>
                  )}
                </PageSheet>
              )}
            </div>
          )}
        </div>
      </div>

      <Dialog
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={t('member.moreFilters')}
        autoFocus={false}
        guard={false}
        footer={
          <div className="flex items-center gap-2">
            {chips.length > 0 && (
              <Button variant="ghost" onClick={clearChips} className="me-auto">
                {t('common.clearFilters')}
              </Button>
            )}
            <Button onClick={() => setFiltersOpen(false)} className="ms-auto max-sm:flex-1">
              {leadersRes.data ? t('member.showCount', { count: filteredLeaders.length }) : t('common.done')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4.5">
          <Field label={t('statsPeriod.label')}>
            <SegmentedControl
              label={t('statsPeriod.label')}
              value={statsPeriod}
              onChange={setStatsPeriod}
              className="flex w-full"
              options={[
                { value: '', label: t('statsPeriod.thisYear') },
                { value: 'all', label: t('statsPeriod.allTime') },
              ]}
            />
          </Field>
          {/* Archived قادة leave the default view, as عناصر do: the choice appears once
              there is someone to bring back */}
          {(hasInactive || lf.status) && (
            <Field label={t('member.status')}>
              <SegmentedControl
                label={t('member.status')}
                value={lf.status}
                onChange={(status) => patch({ status })}
                className="flex w-full"
                options={[
                  { value: '', label: t('member.active') },
                  { value: 'inactive', label: t('member.inactive') },
                  { value: 'all', label: t('member.statusAll') },
                ]}
              />
            </Field>
          )}
          {/* For whoever hands out access: who has an account, who does not yet */}
          {isAdmin && (
            <Field
              label={t('leader.colAccount')}
              hint={t('leader.withAccount', { count: leaders.filter((l) => l.account_user_id).length })}
            >
              <SegmentedControl
                label={t('leader.colAccount')}
                value={lf.account}
                onChange={(account) => patch({ account })}
                className="flex w-full"
                options={[
                  { value: '', label: t('member.statusAll') },
                  { value: 'with', label: t('leader.accountWith') },
                  { value: 'without', label: t('leader.accountWithout') },
                ]}
              />
            </Field>
          )}
        </div>
      </Dialog>

      <FormDialog
        open={!!editingLeader}
        onClose={() => setEditingLeader(null)}
        size="lg"
        title={t(editingLeader?.id ? 'leader.editLeader' : 'leader.addLeader')}
        description={editingLeader?.id ? memberName(editingLeader) : undefined}
      >
        {(form) => (
          <LeaderForm
            {...form}
            initial={editingLeader}
            lookups={lookupLists}
            onCreateLookup={createLookup}
            onSaved={() => {
              const wasNew = !editingLeader.id;
              setEditingLeader(null);
              reloadAll();
              toast.success(t(wasNew ? 'leader.created' : 'leader.updated'));
            }}
          />
        )}
      </FormDialog>

      {accountFor && (
        <AccountDialog
          leader={accountFor}
          branches={branches}
          onClose={() => setAccountFor(null)}
          onCreated={() => leadersRes.reload({ quiet: true })}
        />
      )}

      <FormDialog
        open={!!editingAssignment}
        onClose={() => setEditingAssignment(null)}
        title={t(editingAssignment?.id ? 'leader.editAssignment' : 'leader.addAssignment')}
      >
        {(form) => (
          <AssignmentForm
            {...form}
            initial={editingAssignment}
            year={tachkila.year}
            leaders={leaders}
            branches={branches}
            template={tachkila.template}
            amanaRoots={amanat.filter((a) => !a.parent_id)}
            onSaved={() => {
              setEditingAssignment(null);
              reloadAll();
              toast.success(t('common.saved'));
            }}
          />
        )}
      </FormDialog>

      <FormDialog open={creatingYear} onClose={() => setCreatingYear(false)} title={t('leader.newYear')}>
        {(form) => (
          <NewYearForm
            {...form}
            currentYear={tachkila.year}
            onSaved={(y) => {
              setCreatingYear(false);
              setYear(y);
              leadersRes.reload({ quiet: true });
              toast.success(t('common.saved'));
            }}
          />
        )}
      </FormDialog>

      <AmanaPresenceDialog
        root={presence?.root || null}
        titles={presence?.titles}
        canTake={!!presence && canTakeRoll(presence.root)}
        open={!!presence?.open}
        onClose={() => setPresence((p) => p && { ...p, open: false })}
        // The page's figures follow each mark
        onChanged={() => tachkilaRes.reload({ quiet: true })}
      />
    </div>
  );
}
