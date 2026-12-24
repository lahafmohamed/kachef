import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/popover';
import {
  Button,
  cn,
  useConfirm,
  useToast,
  IconArchive,
  IconChevronDown,
  IconClipboard,
  IconTrash,
  IconUsers,
  IconX,
} from './ui';

/**
 * The native box in a 44px hit area — at 18px it is no target for a thumb. The
 * negative margin hands the extra room back, so the row keeps its rhythm.
 * (Same box as the ترفيعات list.)
 */
export function PickBox({ id, checked, indeterminate = false, onChange, label, className }) {
  return (
    <label className={cn('-m-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center', className)}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        // «Some picked» exists only as a DOM property, never as an attribute
        ref={(el) => {
          if (el) el.indeterminate = indeterminate;
        }}
        onChange={onChange}
        aria-label={label}
      />
    </label>
  );
}

// Copy, with the old textarea trick where the Clipboard API is missing (plain http, old WebView)
export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('copy');
}

// On a phone every action is a cell of the bar, its icon over its word, as in the tab bar
// it stands in for: four of them and the count then hold side by side at 360px
const CELL =
  'max-sm:h-13 max-sm:min-w-0 max-sm:flex-1 max-sm:flex-col max-sm:gap-1.5 max-sm:rounded-2xl max-sm:px-0.5 max-sm:text-[0.71875rem] max-sm:font-medium max-sm:leading-none max-sm:[&_svg]:size-5';

/**
 * العناصر المؤشَّرون في القائمة: شريط عائم في الأسفل، يأخذ في الهاتف مكان شريط التنقّل
 * (data-dock في index.css). Each action shows only for who may do it:
 * - `groups` (the one filtered فرقة's طلائع) + `branchId`: «Affecter à une طليعة», or none
 * - `canArchive`: archive, after a confirm
 * - `canPurge` (members.purge): deleting for good, active or archived — after typing how many.
 *   When every one picked is already archived, it takes archiving's place; next to archiving
 *   it comes after, never in the middle of the bar, where a thumb looks for the roll call
 * - `canCopy`: the parents' numbers, one per line, to paste in a WhatsApp group
 * `onDone(kind)` runs after a change on the server, so the page reloads quietly.
 */
export default function MemberBulkBar({ members, branchId, groups, canArchive, canPurge, canCopy, onClear, onDone }) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(null); // null | 'assign' | 'archive' | 'purge'
  const [menuOpen, setMenuOpen] = useState(false);
  const ids = members.map((m) => m.id);
  const count = ids.length;
  const allArchived = count > 0 && members.every((m) => m.status !== 'active');

  async function assign(groupId) {
    setMenuOpen(false);
    setBusy('assign');
    try {
      const res = await api.post(`/branches/${branchId}/groups/assign`, { member_ids: ids, group_id: groupId });
      toast.success(t('member.bulkAssigned', { count: res.assigned }));
      onDone('assign');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function archive() {
    if (
      !(await confirm({
        title: t('member.bulkArchive'),
        message: t('member.bulkArchiveConfirm', { count }),
        confirmLabel: t('member.bulkArchive'),
      }))
    )
      return;
    setBusy('archive');
    try {
      const res = await api.post('/members/archive', { member_ids: ids });
      toast.success(t('member.bulkArchived', { count: res.archived }));
      onDone('archive');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function purge() {
    const ok = await confirm({
      title: t('member.purge'),
      message: t('member.bulkPurgeConfirm', { count }),
      typeToConfirm: String(count),
      typeLabel: t('member.bulkPurgeType', { count }),
      confirmLabel: t('member.purge'),
    });
    if (!ok) return;
    setBusy('purge');
    try {
      const res = await api.post('/members/purge', { member_ids: ids });
      toast.success(t('member.purged', { count: res.deleted }));
      onDone('purge');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function copyPhones() {
    // Le même numéro pour deux frères n'est copié qu'une fois
    const numbers = [
      ...new Set(
        members.flatMap((m) => [m.father_phone, m.mother_phone]).map((p) => String(p || '').trim()).filter(Boolean)
      ),
    ];
    if (!numbers.length) {
      toast.error(t('member.bulkNoPhones'));
      return;
    }
    try {
      await copyText(numbers.join('\n'));
      toast.success(t('member.bulkCopied', { count: numbers.length }));
    } catch {
      toast.error(t('member.bulkCopyFailed'));
    }
  }

  const canAssign = !!branchId && groups?.length > 0;

  return (
    <div
      data-dock=""
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:sticky lg:bottom-4 lg:z-10 lg:p-0"
    >
      <div aria-hidden="true" className="absolute inset-x-0 -top-6 bottom-0 -z-10 bg-linear-to-t from-(--bar-fade) from-55% to-transparent lg:hidden" />
      <div className="animate-fade-up pointer-events-auto mx-auto flex max-w-md items-center gap-0.5 rounded-[1.5rem] bg-card p-1.5 shadow-lg ring-1 ring-border/80 sm:w-fit sm:max-w-none sm:gap-1.5 sm:p-2">
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!!busy}
          onClick={onClear}
          aria-label={t('common.clearSelection')}
          title={t('common.clearSelection')}
        >
          <IconX />
        </Button>
        {/* A phone has room for the number alone; the whole sentence is still what is read aloud */}
        <span role="status" className="text-sm font-semibold sm:me-4">
          <span aria-hidden="true" className="block min-w-7 text-[1.375rem] leading-none tracking-[-0.02em] tabular-nums sm:hidden">
            {count}
          </span>
          <span className="max-sm:sr-only">{t('promotion.selected', { count })}</span>
        </span>
        {canCopy && (
          <Button
            size="sm"
            variant="ghost"
            disabled={!!busy || !count}
            onClick={copyPhones}
            aria-label={t('member.bulkCopyPhones')}
            title={t('member.bulkCopyPhones')}
            className={CELL}
          >
            <IconClipboard />
            {t('member.bulkCopyPhonesShort')}
          </Button>
        )}
        {canArchive && !allArchived && (
          <Button
            size="sm"
            variant="ghost"
            loading={busy === 'archive'}
            disabled={!!busy || !count}
            onClick={archive}
            aria-label={t('member.bulkArchive')}
            className={CELL}
          >
            {busy !== 'archive' && <IconArchive />}
            {t('member.bulkArchive')}
          </Button>
        )}
        {canPurge && (
          <Button
            size="sm"
            variant={allArchived ? 'destructive' : 'ghost'}
            loading={busy === 'purge'}
            disabled={!!busy || !count}
            onClick={purge}
            aria-label={t('member.purge')}
            title={t('member.purge')}
            className={cn(CELL, !allArchived && 'text-destructive hover:text-destructive')}
          >
            {busy !== 'purge' && <IconTrash />}
            {t('member.purgeShort')}
          </Button>
        )}
        {canAssign && (
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <Button
                size="sm"
                variant="brand"
                loading={busy === 'assign'}
                disabled={!!busy || !count}
                aria-label={t('member.bulkAssignTo')}
                className={cn(CELL, 'group')}
              >
                {busy !== 'assign' && <IconUsers />}
                {t('member.bulkAssign')}
                <IconChevronDown className="opacity-70 transition-transform duration-200 group-data-[state=open]:rotate-180 max-sm:hidden" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" side="top" sideOffset={12} aria-label={t('member.bulkAssignTo')} className="w-60 p-1.5">
              <p className="px-2.5 pb-1 pt-1.5 text-[0.8125rem] text-muted-foreground">{t('member.bulkAssignTo')}</p>
              <div className="flex max-h-[50vh] flex-col overflow-y-auto">
                {[...groups.map((g) => ({ id: g.id, name: g.name })), { id: null, name: t('member.noGroup') }].map((g) => (
                  <button
                    key={g.id ?? 'none'}
                    type="button"
                    onClick={() => assign(g.id)}
                    className={cn(
                      'focus-ring focus-visible:-outline-offset-2 flex min-h-11 w-full cursor-pointer items-center rounded-lg px-2.5 py-2 text-start text-[0.9375rem] leading-snug font-medium transition-colors hover:bg-accent hover:text-accent-foreground sm:text-sm',
                      g.id === null && 'text-muted-foreground'
                    )}
                  >
                    <bdi className="min-w-0 [overflow-wrap:anywhere]">{g.name}</bdi>
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </div>
  );
}
