import { displayError } from '../lib/errors';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDebounced, useFetch } from '../hooks';
import { isFeminine, useSection } from '../section';
import { branchName } from '../utils';
import { USERNAME_PATTERN, USERNAME_RE } from '../lib/username';
import { ALL_PERM_KEYS, DEFAULT_PERMS } from '../lib/perms';
import Credentials from '../components/Credentials';
import PermsEditor from '../components/PermsEditor';
import SectionField from '../components/SectionField';
import SearchInput from '../components/SearchInput';
import { nameMatches } from '../lib/nameSearch';
import {
  Avatar,
  Button,
  ChoiceChip,
  Dialog,
  ENTRY_LINE,
  ENTRY_TAP,
  EmptyState,
  ErrorState,
  HeaderAction,
  ITEM_LINE,
  Input,
  Label,
  MetaParts,
  PageHeader,
  PageSheet,
  SegmentedControl,
  Skeleton,
  cn,
  useConfirm,
  useToast,
  IconAlert,
  IconEye,
  IconKey,
  IconMore,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconTrendingUp,
  IconUserCheck,
  IconUsers,
} from '../components/ui';
import { Popover, PopoverContent, PopoverTrigger } from '../components/shadcn/popover';

const EMPTY_USER = {
  username: '',
  display_name: '',
  role: 'user',
  branches: [],
  // Everything but the caisses and the dues, which are handed to the أمين المال by hand,
  // and what deletes or names who rated what — ticked one by one
  perms: DEFAULT_PERMS,
  // 'M' | 'F' | '' (both أقسام) — the form opens on the قسم being looked at
  section: 'M',
};

// The server sends perms normalized to the granular array; null = full access
const normalizePerms = (p) => (p ? p.filter((k) => ALL_PERM_KEYS.includes(k)) : [...ALL_PERM_KEYS]);

/**
 * Login-name field: proposed by the server from the display name (transliterated,
 * deduplicated), editable, with a button to propose again. Once the admin has
 * typed in it, the display name stops overwriting it.
 */
function UsernameField({ form, setForm, isEdit, exceptId, original }) {
  const { t } = useTranslation();
  const [touched, setTouched] = useState(isEdit);
  const [busy, setBusy] = useState(false);
  const debouncedName = useDebounced(form.display_name, 350);
  const requestId = useRef(0);

  async function propose(name) {
    const id = ++requestId.current;
    setBusy(true);
    try {
      const params = new URLSearchParams({ name: name || '' });
      if (exceptId) params.set('except', String(exceptId));
      const r = await api.get(`/users/username-suggestion?${params}`);
      if (id === requestId.current) setForm((f) => ({ ...f, username: r.username }));
    } catch {
      /* the field stays editable by hand */
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (touched || !debouncedName.trim()) return;
    propose(debouncedName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedName, touched]);

  const value = form.username;
  // An untouched legacy name (spaces, Arabic) may stay: only a new value is checked
  const unchanged = isEdit && value === original;
  const invalid = value !== '' && !unchanged && !USERNAME_RE.test(value);
  const legacy = unchanged && !USERNAME_RE.test(value);

  return (
    <div className="space-y-1.5">
      <Label htmlFor="u_name">{t('auth.username')}</Label>
      <div className="flex gap-2">
        <Input
          id="u_name"
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          dir="ltr"
          pattern={unchanged ? undefined : USERNAME_PATTERN}
          aria-invalid={invalid || undefined}
          aria-describedby="u_name_hint"
          className="font-mono"
          value={value}
          onChange={(e) => {
            setTouched(true);
            setForm((f) => ({ ...f, username: e.target.value.toLowerCase() }));
          }}
        />
        <Button
          variant="outline"
          size="icon"
          loading={busy}
          disabled={!form.display_name.trim()}
          onClick={() => {
            setTouched(false);
            propose(form.display_name);
          }}
          aria-label={t('admin.usernameRegenerate')}
          title={t('admin.usernameRegenerate')}
          // The full-width field beside it squeezed it to 38px on a phone; beyond, its height
          className="shrink-0 sm:size-10"
        >
          {!busy && <IconRefresh />}
        </Button>
      </div>
      <p
        id="u_name_hint"
        className={`text-xs ${invalid ? 'font-medium text-destructive' : legacy ? 'font-medium text-warning' : 'text-muted-foreground'}`}
      >
        {invalid
          ? t('admin.usernameInvalid')
          : legacy
            ? t('admin.usernameLegacyHint')
            : t(isEdit ? 'admin.usernameChangedHint' : 'admin.usernameHint')}
      </p>
    </div>
  );
}

/**
 * The account form. Its save and cancel live in the dialog's pinned footer (the form
 * is long), so `saving` and the error are the page's: this form only sets them.
 */
function UserForm({ initial, branches, isSelf, setSaving, setError, onSaved, onCredentials }) {
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const [form, setForm] = useState(initial);
  const [resetting, setResetting] = useState(false);
  const isEdit = !!initial.id;

  function toggleBranch(id) {
    setForm((f) => ({
      ...f,
      branches: f.branches.includes(id) ? f.branches.filter((x) => x !== id) : [...f.branches, id],
    }));
  }

  // فرق an account may be limited to: those of its قسم. Changing the قسم drops the
  // ticks of the other one — the server would refuse them anyway.
  const branchesOfSection = (s) => (s ? branches.filter((b) => b.section === s) : branches);
  const visibleBranches = branchesOfSection(form.section);
  function setSection(s) {
    const keep = new Set(branchesOfSection(s).map((b) => b.id));
    setForm((f) => ({ ...f, section: s, branches: f.branches.filter((id) => keep.has(id)) }));
  }

  function describe(err) {
    const map = {
      username_taken: t('admin.usernameTaken'),
      invalid_username: t('admin.usernameInvalid'),
      last_admin: t('admin.lastAdmin'),
      cannot_edit_self: t('admin.cannotEditSelf'),
      'password too short': t('admin.passwordTooShort'),
      branch_outside_section: t('section.branchOutside'),
    };
    return map[err.message] || displayError(err);
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (form.username !== initial.username && !USERNAME_RE.test(form.username))
      return setError(t('admin.usernameInvalid'));
    setSaving(true);
    const body = {
      username: form.username,
      display_name: form.display_name.trim(),
      role: form.role,
      // Empty branch selection = every فرقة (of its قسم); the server stores the complete set as null
      branches: form.branches.length ? form.branches : null,
      perms: form.perms,
      // '' = both أقسام; an admin always sees both, the server ignores it there
      section: form.role === 'admin' ? null : form.section || null,
    };
    try {
      if (isEdit) {
        await api.put(`/users/${initial.id}`, body);
        onSaved();
      } else {
        const created = await api.post('/users', body);
        onSaved({ quietToast: true });
        onCredentials({ username: created.username, password: created.password });
      }
    } catch (err) {
      setError(describe(err));
      setSaving(false);
    }
  }

  async function resetPassword() {
    const ok = await confirm({
      title: t('admin.resetPassword'),
      message: t('admin.resetPasswordConfirm', { name: form.display_name || form.username }),
      confirmLabel: t('admin.resetPassword'),
    });
    if (!ok) return;
    setError(null);
    setResetting(true);
    try {
      const updated = await api.put(`/users/${initial.id}`, { reset_password: true });
      onSaved({ quietToast: true });
      onCredentials({ username: updated.username, password: updated.password });
    } catch (err) {
      setError(describe(err));
      setResetting(false);
    }
  }

  return (
    <form
      id="user-form"
      onSubmit={submit}
      className="space-y-7 [&>section+section]:border-t [&>section+section]:border-border [&>section+section]:pt-6"
    >
      {/* ---------- Who: the name, the login, the password ---------- */}
      <section aria-labelledby="u_who" className="space-y-4">
        <h3 id="u_who" className="text-base font-semibold text-foreground">
          {t('member.sectionIdentity')}
        </h3>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="u_display">{t('admin.displayName')}</Label>
            <Input
              id="u_display"
              required
              autoComplete="off"
              value={form.display_name || ''}
              onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">{t('admin.displayNameHint')}</p>
          </div>

          <UsernameField form={form} setForm={setForm} isEdit={isEdit} exceptId={initial.id} original={initial.username} />
        </div>

        {isEdit ? (
          !isSelf && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-field py-2.5 ps-4 pe-2.5">
              <span className="text-sm font-medium">{t('auth.password')}</span>
              <Button variant="outline" size="sm" loading={resetting} onClick={resetPassword}>
                {!resetting && <IconKey />}
                {t('admin.resetPassword')}
              </Button>
            </div>
          )
        ) : (
          <p className="flex items-start gap-2.5 rounded-xl bg-field px-3.5 py-3 text-[0.8125rem] leading-snug text-muted-foreground">
            <IconKey className="mt-px size-4 shrink-0 text-primary" />
            {t('admin.passwordGenerated')}
          </p>
        )}
      </section>

      {/* ---------- What the account reaches: its role, قسم and فرق ---------- */}
      <section aria-labelledby="u_reach" className="space-y-4">
        <h3 id="u_reach" className="text-base font-semibold text-foreground">
          {t('admin.reachTitle')}
        </h3>
        <div className="space-y-1.5">
          <Label>{t('admin.role')}</Label>
          {/* Two choices, side by side like the قسم under it. An admin cannot demote
              himself: the server refuses it, so the control is not offered */}
          <fieldset disabled={isSelf} className="min-w-0 disabled:pointer-events-none disabled:opacity-60">
            <SegmentedControl
              label={t('admin.role')}
              value={form.role}
              onChange={(v) => setForm((f) => ({ ...f, role: v }))}
              className="flex w-full"
              options={[
                // حساب في قسم الفتيات حسابُ قائدة
                { value: 'user', label: t(isFeminine(form.section) ? 'section.roleUserF' : 'admin.roleUser') },
                { value: 'admin', label: t('admin.roleAdmin') },
              ]}
            />
          </fieldset>
          <p className="text-xs text-muted-foreground">{t(isSelf ? 'admin.cannotEditSelf' : 'admin.roleHint')}</p>
        </div>

        {form.role === 'user' && (
          <SectionField
            allowBoth
            value={form.section}
            onChange={setSection}
            hint={t(form.section ? 'section.accountHint' : 'section.accountBothHint')}
          />
        )}

        {form.role === 'user' && (
          <div className="space-y-2">
            <Label>{t('admin.allowedBranches')}</Label>
            {/* A قسم without فرق yet (the girls' one, at first): say so, instead of a
                label over nothing and a hint about ticks there are none of */}
            {visibleBranches.length === 0 ? (
              <p className="rounded-xl bg-field px-3.5 py-3 text-[0.8125rem] leading-snug text-muted-foreground">
                {t('admin.noBranchesInSection')}
              </p>
            ) : (
              <>
                {/* The same toggle chips as the فرق of a نشاط */}
                <div className="flex flex-wrap gap-2" role="group" aria-label={t('admin.allowedBranches')}>
                  {visibleBranches.map((b) => {
                    const on = form.branches.includes(b.id);
                    return (
                      <ChoiceChip key={b.id} on={on} onClick={() => toggleBranch(b.id)}>
                        {branchName(b, i18n.language)}
                        {/* Both أقسام listed together: say which one each فرقة belongs to */}
                        {!form.section && <span className="text-[0.8125rem] font-normal">· {t(`section.${b.section}`)}</span>}
                      </ChoiceChip>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground">{t('admin.branchesHint')}</p>
              </>
            )}
          </div>
        )}
      </section>

      {/* ---------- What the account may do, page by page ---------- */}
      {form.role === 'user' && (
        <PermsEditor
          perms={form.perms}
          onChange={(perms) => setForm((f) => ({ ...f, perms }))}
          // A new account holds nothing yet: there is nothing to tell apart
          saved={isEdit ? initial.perms : undefined}
        />
      )}
    </form>
  );
}

// I4: what the account's فرق are against the قائد's تشكيلة. 'ok' / 'all' / 'amana' say nothing.
const TACHKILA_ALERTS = ['drift', 'absent', 'archived'];

// A number inside a sentence that mixes both scripts: isolated, or «2025-2026» after an
// Arabic word reads «2026-2025» on the French page
const isolated = (v) => `\u2066${v}\u2069`;

/**
 * What else an account allows, besides opening it: one button at the end of its line,
 * instead of three icons whose meaning had to be guessed.
 */
function AccountMenu({ u, name, isSelf, onViewAs, onDeactivate, onReactivate, onDelete, onAlign, aligning }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  // «Voir en tant que»: any active account but an admin's — nothing to learn from looking at yourself
  const canView = u.active && u.role !== 'admin' && !isSelf;
  const items = [
    !u.active && { icon: <IconUserCheck />, label: t('admin.reactivate'), onSelect: onReactivate },
    canView && { icon: <IconEye />, label: t('admin.viewAs.action'), title: t('admin.viewAs.hint'), onSelect: onViewAs },
    u.active &&
      u.tachkila_status === 'drift' && { icon: <IconRefresh />, label: t('admin.tachkila.align'), onSelect: onAlign },
    {
      icon: <IconTrash />,
      label: t(u.active ? 'admin.deactivate' : 'admin.deletePermanently'),
      danger: true,
      disabled: isSelf,
      // Why it is greyed out, where a phone can read it
      hint: isSelf && t('admin.cannotDeleteSelf'),
      onSelect: u.active ? onDeactivate : onDelete,
    },
  ].filter(Boolean);
  const label = `${t('common.actions')} — ${name}`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon"
          loading={aligning}
          aria-label={label}
          title={label}
          className="shrink-0 text-muted-foreground"
        >
          {!aligning && <IconMore className="size-5" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-1.5">
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            disabled={it.disabled}
            title={it.title}
            onClick={() => {
              // The question that opens hands the focus back to whatever holds it now, and
              // this item is about to go
              triggerRef.current?.focus();
              setOpen(false);
              it.onSelect(u);
            }}
            className={cn(
              'focus-ring flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-start text-[0.9375rem] font-medium leading-snug transition-colors disabled:cursor-default disabled:text-muted-foreground disabled:hover:bg-transparent sm:text-sm',
              it.danger ? 'text-destructive hover:bg-destructive-soft' : 'hover:bg-accent hover:text-accent-foreground'
            )}
          >
            <span aria-hidden="true" className="flex shrink-0 [&>svg]:size-4.5">
              {it.icon}
            </span>
            <span className="min-w-0">
              {it.label}
              {it.hint && <span className="mt-0.5 block text-[0.8125rem] font-normal">{it.hint}</span>}
            </span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/**
 * One account: who, then what it sees. The whole line opens it. Phones: one under the
 * other; on a wide sheet, side by side.
 */
function UserRow({ u, me, namesOf, onEdit, ...menu }) {
  const { t } = useTranslation();
  const isSelf = u.id === me.id;
  const name = u.display_name || u.username;
  // The line's button says what it does and to whom; this tells a screen reader the rest
  const detailsId = `user-${u.id}-details`;
  const alert = u.active && TACHKILA_ALERTS.includes(u.tachkila_status) ? u.tachkila_status : null;
  return (
    <li className={cn(ITEM_LINE, 'flex items-center pe-1.5 @2xl:pe-2.5')}>
      <button
        type="button"
        onClick={() => onEdit(u)}
        aria-label={`${t('common.edit')} — ${name}`}
        aria-describedby={detailsId}
        className={cn(ENTRY_LINE, ENTRY_TAP, 'group min-h-16')}
      >
        <Avatar name={name} className={cn('size-10.5 self-start', !u.active && 'opacity-60 grayscale')} />
        <span
          id={detailsId}
          className="min-w-0 flex-1 text-[0.8125rem] leading-snug text-muted-foreground @2xl:grid @2xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @2xl:items-center @2xl:gap-x-5"
        >
          <span className="block min-w-0">
            <span
              className={cn(
                'block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] group-hover:text-primary @2xl:text-[0.9375rem]',
                u.active ? 'text-foreground' : 'text-muted-foreground'
              )}
            >
              <bdi>{name}</bdi>
              {isSelf && <span className="text-[0.8125rem] font-normal text-muted-foreground"> {t('admin.you')}</span>}
            </span>
            <span className="mt-0.5 block">
              <MetaParts
                parts={[
                  <span dir="ltr">{u.username}</span>,
                  // The قائد it belongs to; his name is not said twice when the account goes by it
                  u.leader_name && (
                    <span title={t('admin.linkedLeader')}>
                      {u.leader_name === name ? t('admin.linkedLeader') : u.leader_name}
                    </span>
                  ),
                  u.username_legacy && (
                    <span className="font-semibold text-warning" title={t('admin.usernameLegacyHint')}>
                      {t('admin.usernameLegacy')}
                    </span>
                  ),
                ]}
              />
            </span>
          </span>
          <span className="mt-0.5 block min-w-0 @2xl:mt-0">
            <span className="block">
              <MetaParts
                parts={[
                  ...(u.role === 'admin'
                    ? [<span className="font-semibold text-info">{t('admin.roleAdmin')}</span>]
                    : [
                        t(u.section ? `section.${u.section}` : 'section.both'),
                        u.branches === null ? t('admin.allBranches') : namesOf(u.branches),
                        // How many, rather than «Droits personnalisés» on nearly every line
                        u.perms === null ? (
                          t('leader.preset_full')
                        ) : (
                          <span title={t('admin.customPerms')}>
                            {t('admin.rightsOf', { count: u.perms.length, total: ALL_PERM_KEYS.length })}
                          </span>
                        ),
                      ]),
                  u.active && u.must_change_password && (
                    <span title={t('admin.tempPasswordHint')}>{t('admin.tempPassword')}</span>
                  ),
                ]}
              />
            </span>
            {alert && (
              <span
                className="mt-0.5 block font-semibold text-warning"
                title={t(`admin.tachkila.${alert}Hint`, { year: isolated(u.tachkila_year) })}
              >
                {t(`admin.tachkila.${alert}`)}
              </span>
            )}
            {/* The فرق his تشكيلة gives him: what «Aligner» (the menu) copies over */}
            {alert === 'drift' && (
              <span className="block">
                {t('admin.tachkila.inTachkila', { year: isolated(u.tachkila_year) })}:{' '}
                <bdi className="font-medium text-foreground">{namesOf(u.assignment_branch_ids)}</bdi>
              </span>
            )}
          </span>
        </span>
      </button>
      <AccountMenu u={u} name={name} isSelf={isSelf} {...menu} />
    </li>
  );
}

/** The accounts while they load: same rows, so nothing jumps when they arrive. */
function UsersSkeleton() {
  return (
    <PageSheet className="pt-2" aria-busy="true" aria-live="polite">
      <div aria-hidden="true" className="divide-y divide-border">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <Skeleton className="size-10.5 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-2/5" />
              <Skeleton className="h-3 w-1/4" />
            </div>
          </div>
        ))}
      </div>
    </PageSheet>
  );
}

export default function Admin() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const { user: me, viewAs } = useAuth();
  const { view } = useSection();
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const users = useFetch('/users');
  // Every فرقة of both أقسام, whatever the switcher says: an account of the other قسم
  // must still be editable from here
  const branches = useFetch('/branches', { section: '' });
  const [editing, setEditing] = useState(null);
  // The account form's save state, here because its buttons sit in the dialog footer
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  // { username, password } right after a creation or a reset — shown exactly once
  const [credentials, setCredentials] = useState(null);
  // 'all' or a user id while «aligner» runs
  const [aligning, setAligning] = useState(null);

  // The badges name the فرق and the form lists them: the page waits for both lists
  const loading = users.loading || branches.loading;
  const failed = !loading && (users.error || branches.error);
  const retry = () => {
    if (users.error) users.reload();
    if (branches.error) branches.reload();
  };

  // The switcher narrows the list too: the accounts of that قسم, plus the admins and
  // the accounts open on both, which belong to either
  const list = (users.data || []).filter(
    (u) => !view || u.role === 'admin' || !u.section || u.section === view
  );
  const activeUsers = list.filter((u) => u.active);
  const inactiveUsers = list.filter((u) => !u.active);
  // A search once the list runs past a phone screen: a name (either script, any order),
  // the login, or the قائد the account belongs to
  const [query, setQuery] = useState('');
  const searchable = list.length > 8;
  const q = searchable ? query.trim() : '';
  const matches = (u) =>
    nameMatches(q, [u.display_name, u.leader_name]) || String(u.username || '').toLowerCase().includes(q.toLowerCase());
  const shownActive = q ? activeUsers.filter(matches) : activeUsers;
  const shownInactive = q ? inactiveUsers.filter(matches) : inactiveUsers;
  const branchList = branches.data || [];
  const nameOf = (id) => {
    const b = branchList.find((x) => x.id === id);
    return b ? branchName(b, i18n.language) : id;
  };
  // An Arabic comma between Arabic names, on the French page too
  const namesOf = (ids) => {
    const names = ids.map(nameOf);
    return names.join(names.some((n) => /[\u0600-\u06FF]/.test(n)) ? '، ' : ', ');
  };
  const label = (u) => u.display_name || u.username;
  const drifted = activeUsers.filter((u) => u.tachkila_status === 'drift');
  const outOfTachkila = activeUsers.filter((u) => ['absent', 'archived'].includes(u.tachkila_status));
  const tachkilaYear = activeUsers.find((u) => u.tachkila_year)?.tachkila_year;

  function describe(err) {
    const map = {
      cannot_delete_self: t('admin.cannotDeleteSelf'),
      cannot_edit_self: t('admin.cannotEditSelf'),
      last_admin: t('admin.lastAdmin'),
    };
    return map[err.message] || displayError(err);
  }

  // Opens the account's screen (read only); on success the app reloads on it
  async function view_as(u) {
    try {
      await viewAs(u.id);
    } catch (err) {
      toast.error(describe(err));
    }
  }

  async function deactivate(u) {
    const ok = await confirm({
      title: t('admin.deactivate'),
      message: t('admin.confirmDeactivate', { name: label(u) }),
      confirmLabel: t('admin.deactivate'),
    });
    if (!ok) return;
    try {
      await api.del(`/users/${u.id}`);
      users.reload({ quiet: true });
      toast.success(t('admin.deactivated'));
    } catch (err) {
      toast.error(describe(err));
    }
  }

  async function reactivate(u) {
    try {
      await api.put(`/users/${u.id}`, { active: true });
      users.reload({ quiet: true });
      toast.success(t('admin.reactivated'));
    } catch (err) {
      toast.error(describe(err));
    }
  }

  async function remove(u) {
    const ok = await confirm({
      title: t('admin.deletePermanently'),
      message: t('admin.confirmDeletePermanent', { name: label(u) }),
      confirmLabel: t('admin.deletePermanently'),
    });
    if (!ok) return;
    try {
      await api.del(`/users/${u.id}?permanent=1`);
      users.reload({ quiet: true });
      toast.success(t('admin.deleted'));
    } catch (err) {
      toast.error(describe(err));
    }
  }

  // «Aligner» one account, or every drifted one after a confirmation
  async function align(u) {
    if (!u) {
      const ok = await confirm({
        title: t('admin.tachkila.alertTitle'),
        message: t('admin.tachkila.confirmAlignAll', { count: drifted.length, year: tachkilaYear }),
        confirmLabel: t('admin.tachkila.align'),
      });
      if (!ok) return;
    }
    setAligning(u ? u.id : 'all');
    try {
      const r = await api.post('/users/sync-branches', u ? { ids: [u.id] } : {});
      users.reload({ quiet: true });
      toast.success(
        r.updated ? t('admin.tachkila.aligned', { count: r.updated }) : t('admin.tachkila.alignedNone')
      );
    } catch (err) {
      toast.error(describe(err));
    } finally {
      setAligning(null);
    }
  }

  // Every opening starts clean: no error or spinner left over from the last account
  function openForm(u) {
    setFormError(null);
    setSaving(false);
    setEditing(u);
  }

  const edit = (u) =>
    openForm({
      ...u,
      display_name: u.display_name || '',
      branches: u.branches || [],
      perms: normalizePerms(u.perms),
      section: u.section || '',
    });

  // /admin?edit=12 (from the activity page's «rights never used»): that account's form
  // opens once both lists are in, then the address forgets it — a reload must not reopen it
  const wantedEdit = sp.get('edit');
  useEffect(() => {
    if (!wantedEdit || loading || failed) return;
    const u = (users.data || []).find((x) => String(x.id) === wantedEdit);
    if (u) edit(u);
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        n.delete('edit');
        return n;
      },
      { replace: true }
    );
  }, [wantedEdit, loading, failed]); // eslint-disable-line react-hooks/exhaustive-deps -- once the lists are in

  const rowProps = {
    me,
    namesOf,
    onEdit: edit,
    onViewAs: view_as,
    onDeactivate: deactivate,
    onReactivate: reactivate,
    onDelete: remove,
    onAlign: align,
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* The header stays while the list loads or fails; a form opened before the
          فرق arrive would offer none, so the button waits for them */}
      <PageHeader
        beside
        title={t('admin.title')}
        description={
          loading || failed ? (
            t('admin.subtitle')
          ) : (
            <MetaParts
              parts={[
                t('admin.accountCount', { count: activeUsers.length }),
                inactiveUsers.length > 0 && t('admin.inactiveCount', { count: inactiveUsers.length }),
              ]}
            />
          )
        }
      >
        <HeaderAction icon={<IconTrendingUp />} label={t('activity.title')} onClick={() => navigate('/admin/activity')} />
        <HeaderAction
          variant="default"
          icon={<IconPlus strokeWidth={2.25} />}
          label={t('admin.addUser')}
          disabled={loading || !!failed}
          onClick={() => openForm({ ...EMPTY_USER, section: view || 'M' })}
        />
      </PageHeader>

      {/* I4: accounts whose فرق no longer match the التشكيلة — wrong access, wrong notifications */}
      {!loading && !failed && (drifted.length > 0 || outOfTachkila.length > 0) && (
        <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-warning-soft px-4 py-3.5 sm:px-5">
          <IconAlert className="size-5 shrink-0 self-start text-warning" />
          <div className="min-w-48 flex-1">
            <p className="text-[0.9375rem] font-semibold leading-snug">{t('admin.tachkila.alertTitle')}</p>
            <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
              {t('admin.tachkila.alertBody', { drift: isolated(drifted.length), other: isolated(outOfTachkila.length) })}
            </p>
          </div>
          {drifted.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              loading={aligning === 'all'}
              onClick={() => align(null)}
              // Phones: under the words, not under the icon
              className="max-sm:ms-9"
            >
              {aligning !== 'all' && <IconRefresh />}
              {t('admin.tachkila.alignAll', { count: drifted.length })}
            </Button>
          )}
        </div>
      )}

      {!loading && !failed && searchable && (
        <SearchInput value={query} onChange={setQuery} placeholder={t('admin.searchBy')} />
      )}

      {loading ? (
        <UsersSkeleton />
      ) : failed ? (
        <ErrorState message={t('error.loadFailed')} onRetry={retry} retryLabel={t('error.retry')} />
      ) : (
        <PageSheet className="@container relative overflow-hidden pt-1.5">
          {q && shownActive.length === 0 && shownInactive.length === 0 ? (
            <EmptyState
              icon={<IconUsers className="h-6 w-6" />}
              title={t('common.noResults')}
              action={
                <Button variant="outline" onClick={() => setQuery('')}>
                  {t('common.clearFilters')}
                </Button>
              }
            />
          ) : activeUsers.length === 0 ? (
            <EmptyState icon={<IconUsers className="h-6 w-6" />} title={t('admin.noUsers')} />
          ) : shownActive.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">{t('admin.searchOnlyInactive')}</p>
          ) : (
            <ul className="[--line-start:4.375rem] sm:[--line-start:4.625rem]">
              {shownActive.map((u) => (
                <UserRow key={u.id} u={u} {...rowProps} aligning={aligning === u.id} />
              ))}
            </ul>
          )}

          {shownInactive.length > 0 && (
            <section aria-labelledby="users-inactive" className="border-t border-border">
              <div className="px-4 pt-5 pb-1.5 sm:px-5">
                <h2 id="users-inactive" className="text-sm font-semibold">
                  {t('admin.inactiveSection')} ({shownInactive.length})
                </h2>
                <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">{t('admin.inactiveHint')}</p>
              </div>
              <ul className="[--line-start:4.375rem] sm:[--line-start:4.625rem]">
                {shownInactive.map((u) => (
                  <UserRow key={u.id} u={u} {...rowProps} />
                ))}
              </ul>
            </section>
          )}
        </PageSheet>
      )}

      {/* Wide enough for the rights in two columns; save stays pinned under the
          scrolling form. An edit opens on the panel, not in the name field: on a phone
          the keyboard would otherwise cover the account being looked at. */}
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={t(editing?.id ? 'admin.editUser' : 'admin.addUser')}
        description={editing?.id ? <bdi>{label(editing)}</bdi> : undefined}
        size="lg"
        autoFocus={!editing?.id}
        footer={
          <div className="space-y-2">
            {formError && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {formError}
              </p>
            )}
            {/* Side by side even on a phone: a pinned footer twice as tall steals the form */}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <Button variant="outline" onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form="user-form" loading={saving}>
                {t(editing?.id ? 'common.save' : 'admin.createUser')}
              </Button>
            </div>
          </div>
        }
      >
        {editing && (
          <UserForm
            key={editing.id ?? 'new'}
            initial={editing}
            branches={branchList}
            isSelf={editing.id === me.id}
            setSaving={setSaving}
            setError={setFormError}
            onSaved={({ quietToast } = {}) => {
              setEditing(null);
              users.reload({ quiet: true });
              if (!quietToast) toast.success(t('common.saved'));
            }}
            onCredentials={setCredentials}
          />
        )}
      </Dialog>

      {/* Closing is the only way to lose the clear-text password: the card says so */}
      <Dialog open={!!credentials} onClose={() => setCredentials(null)} title={t('admin.credentialsTitle')} size="sm">
        {credentials && (
          <Credentials
            username={credentials.username}
            password={credentials.password}
            onClose={() => setCredentials(null)}
          />
        )}
      </Dialog>
    </div>
  );
}
