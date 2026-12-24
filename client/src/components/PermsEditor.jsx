import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ALL_PERM_KEYS,
  PERM_GROUPS,
  PERM_PRESET_KEYS,
  PERM_PRESETS,
  permHintKey,
  permLabelKey,
  presetPerms,
  withoutPerm,
  withPerm,
} from '../lib/perms';
import { ChoiceChip, ITEM_LINE, MetaParts, cn, IconChevronDown, IconShield } from './ui';

// The ready-made set these rights are exactly, if any
function presetOf(perms) {
  const has = new Set(perms);
  return PERM_PRESET_KEYS.find((p) => {
    const keys = presetPerms(p);
    return keys.length === has.size && keys.every((k) => has.has(k));
  });
}

// The pages an account reaches: those where it holds at least one right
const grantedGroups = (perms) =>
  new Set(PERM_GROUPS.filter((g) => g.keys.some((k) => perms.includes(k))).map((g) => g.id));

// How much of a page is open: all of it, nothing, or exactly what the «lecture seule» set
// gives there — said as «Lecture»; any other mix is counted
function reachOf(g, has) {
  const held = g.keys.filter((k) => has.has(k));
  if (!held.length) return 'none';
  if (held.length === g.keys.length) return 'all';
  const read = g.keys.filter((k) => PERM_PRESETS.readonly.includes(k));
  return held.length === read.length && read.every((k) => has.has(k)) ? 'read' : 'some';
}

/**
 * The ready-made sets as chips — the one the ticks are exactly is pressed — and what it
 * gives in one sentence, or that the ticks match none of them.
 */
export function PermPresets({ perms, onPick, label }) {
  const { t } = useTranslation();
  const hintId = useId();
  const preset = presetOf(perms);
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label={label} aria-describedby={hintId}>
        {PERM_PRESET_KEYS.map((p) => (
          <ChoiceChip key={p} on={preset === p} onClick={() => onPick(p)}>
            {t(`leader.preset_${p}`)}
          </ChoiceChip>
        ))}
      </div>
      <p id={hintId} className="text-[0.8125rem] leading-snug text-muted-foreground">
        {t(`leader.presetHint_${preset || 'custom'}`)}
      </p>
    </>
  );
}

/**
 * The rights of an account, page by page: a ready-made set to start from, then each page
 * folded to how much of it is open — unfolded, one line per right with what it opens. A
 * page's box ticks or unticks it all; the prerequisites follow (perms.js).
 * `presets={false}`: the sets are offered elsewhere in the form (PermPresets).
 * `openGranted` (a قائد's new account, from the قادة page): the pages the account reaches
 * start open, so every right it is given is in sight before saving.
 * `saved`: the rights the account holds today. What the ticks add or take away is then
 * said in words, on the right and on its page, folded or not.
 */
export default function PermsEditor({ perms, onChange, presets = true, openGranted = false, saved }) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const [open, setOpen] = useState(() => (openGranted ? grantedGroups(perms) : new Set()));
  const has = new Set(perms);
  const before = saved && new Set(saved);
  const added = (k) => !!before && has.has(k) && !before.has(k);
  const removed = (k) => !!before && !has.has(k) && before.has(k);
  const changes = ALL_PERM_KEYS.filter((k) => added(k) || removed(k)).length;
  const toggle = (key) => onChange(has.has(key) ? withoutPerm(perms, key) : withPerm(perms, key));
  function toggleGroup(g) {
    const all = g.keys.every((k) => has.has(k));
    onChange(all ? g.keys.reduce(withoutPerm, perms) : g.keys.reduce(withPerm, perms));
    // What was just given comes into sight
    if (openGranted && !all) setOpen((s) => new Set(s).add(g.id));
  }
  function applyPreset(p) {
    const keys = presetPerms(p);
    onChange(keys);
    if (openGranted) setOpen(grantedGroups(keys));
  }
  const flip = (id) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const allOpen = open.size === PERM_GROUPS.length;

  return (
    <section aria-labelledby={titleId} className="space-y-5 border-t border-border pt-6">
      <div className="space-y-1">
        <h3 id={titleId} className="text-base font-semibold text-foreground">
          {t('admin.allowedPages')}
        </h3>
        <p className="text-[0.8125rem] leading-snug text-muted-foreground">{t('admin.pagesHint')}</p>
      </div>

      {/* Start from a ready-made set, then adjust */}
      {presets && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t('admin.permPresets')}</p>
          <PermPresets perms={perms} onPick={applyPreset} label={t('admin.permPresets')} />
        </div>
      )}

      <div>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <p className="text-[0.8125rem] tabular-nums text-muted-foreground">
            <MetaParts
              parts={[
                t('admin.permCount', { count: has.size, total: ALL_PERM_KEYS.length }),
                changes > 0 && <span className="font-semibold text-warning">{t('admin.permChanges', { count: changes })}</span>,
              ]}
            />
          </p>
          {/* A 44px target on a phone; the negative margin keeps the words on the list's edge */}
          <button
            type="button"
            onClick={() => setOpen(allOpen ? new Set() : new Set(PERM_GROUPS.map((g) => g.id)))}
            className="focus-ring -me-2 inline-flex min-h-11 cursor-pointer items-center rounded-md px-2 text-[0.8125rem] font-medium text-primary hover:underline sm:min-h-9"
          >
            {t(allOpen ? 'admin.permCollapseAll' : 'admin.permExpandAll')}
          </button>
        </div>

        <ul className="-mx-4 border-y border-border [--line-start:3.5rem] sm:-mx-5 sm:[--line-start:3.75rem]">
          {PERM_GROUPS.map((g) => {
            const checked = g.keys.filter((k) => has.has(k)).length;
            const isOpen = open.has(g.id);
            const title = t(`admin.permGroup.${g.id}`);
            const reach = reachOf(g, has);
            const plus = g.keys.filter(added).length;
            const minus = g.keys.filter(removed).length;
            return (
              <li key={g.id} className={ITEM_LINE}>
                <div className="flex items-stretch">
                  {/* The box alone gives or takes the whole page; the rest of the line only unfolds it */}
                  <label className="flex w-14 shrink-0 cursor-pointer items-center justify-center sm:w-15">
                    <input
                      type="checkbox"
                      aria-label={title}
                      checked={checked === g.keys.length}
                      ref={(el) => el && (el.indeterminate = checked > 0 && checked < g.keys.length)}
                      onChange={() => toggleGroup(g)}
                    />
                  </label>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`perm-group-${g.id}`}
                    title={t(isOpen ? 'admin.permCollapse' : 'admin.permExpand', { group: title })}
                    onClick={() => flip(g.id)}
                    className="focus-ring flex min-h-13 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 pe-4 text-start transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]! sm:min-h-12 sm:pe-5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.9375rem] font-medium leading-snug">{title}</span>
                      {(plus > 0 || minus > 0) && (
                        <span className="mt-0.5 flex flex-wrap gap-x-2.5 text-[0.8125rem] font-semibold leading-snug">
                          {plus > 0 && <span className="text-success">{t('admin.permAddedCount', { count: plus })}</span>}
                          {minus > 0 && <span className="text-destructive">{t('admin.permRemovedCount', { count: minus })}</span>}
                        </span>
                      )}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 text-[0.8125rem] tabular-nums',
                        reach === 'none' ? 'text-muted-foreground' : 'font-medium text-foreground'
                      )}
                    >
                      {reach === 'all'
                        ? t('section.all')
                        : reach === 'some'
                          ? t('member.navPosition', { n: checked, total: g.keys.length })
                          : t(reach === 'read' ? 'admin.permRead' : 'admin.permNone')}
                    </span>
                    <IconChevronDown
                      className={cn('size-4.5 shrink-0 text-muted-foreground transition-[rotate] duration-200', isOpen && 'rotate-180')}
                    />
                  </button>
                </div>
                {/* One line per right, two columns from sm up. The key itself stays out of
                    sight — a hover title for whoever needs it */}
                {isOpen && (
                  <div id={`perm-group-${g.id}`} className="grid grid-cols-1 bg-field py-1.5 sm:grid-cols-2">
                    {g.keys.map((key) => {
                      const hint = i18n.exists(permHintKey(key)) ? t(permHintKey(key)) : null;
                      return (
                        <label
                          key={key}
                          title={key}
                          // Box under the page's box, words under its name
                          className="flex min-h-11 cursor-pointer items-start gap-5 ps-4.5 pe-4 py-2.5 text-[0.9375rem] transition-colors hover:bg-foreground/4 sm:min-h-9 sm:gap-5.5 sm:px-5 sm:py-2 sm:text-sm"
                        >
                          <input type="checkbox" className="mt-px" checked={has.has(key)} onChange={() => toggle(key)} />
                          <span className="min-w-0 flex-1 leading-snug">
                            {t(permLabelKey(key))}
                            {hint && <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{hint}</span>}
                            {added(key) && (
                              <span className="mt-0.5 block text-[0.8125rem] font-semibold text-success">{t('admin.permAdded')}</span>
                            )}
                            {removed(key) && (
                              <span className="mt-0.5 block text-[0.8125rem] font-semibold text-destructive">
                                {t('admin.permRemoved')}
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <p className="flex items-start gap-2.5 rounded-xl bg-field px-3.5 py-3 text-[0.8125rem] leading-snug text-muted-foreground">
        <IconShield className="mt-px size-4 shrink-0 text-primary" />
        <span>{t('admin.permAdminOnly')}</span>
      </p>
    </section>
  );
}
