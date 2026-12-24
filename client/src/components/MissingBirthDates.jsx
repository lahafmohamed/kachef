import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useFetch } from '../hooks';
import { avatarName, branchName, memberName } from '../utils';
import { Avatar, Button, Card, cn, ErrorState, ITEM_LINE } from './ui';

/** Bug 8: the عناصر the ترفيع list cannot see, for want of a birth date. */
export function MissingBirthDates({ branch }) {
  const { t, i18n } = useTranslation();
  const { data, error, reload } = useFetch('/promotions/missing-birth-date');
  const [open, setOpen] = useState(false);
  const list = (data || []).filter((m) => !branch || String(m.branch_id) === String(branch));
  // A failed read is said: silence here reads as «every birth date is in»
  if (error) return <ErrorState message={error} onRetry={reload} retryLabel={t('error.retry')} alert={false} />;
  if (!list.length) return null;
  const shown = open ? list : list.slice(0, 5);
  return (
    <Card id="missing-birth-date" className="pb-1.5">
      <div className="px-4 pt-4 pb-1 sm:px-5 sm:pt-5">
        <h2 className="text-[1.0625rem] font-semibold leading-snug">
          {t('admission.missingBirthTitle')}
          <span className="ms-2 text-[0.8125rem] tabular-nums text-warning">{list.length}</span>
        </h2>
        <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground">{t('admission.missingBirthHint')}</p>
      </div>
      <ul className="sm:[--line-start:4.625rem]">
        {shown.map((m) => (
          <li
            key={m.id}
            className={cn(ITEM_LINE, 'group flex min-h-15 items-center gap-3 px-4 py-2 transition-colors hover:bg-accent/40 sm:px-5')}
          >
            <Avatar photo={m.photo} name={avatarName(m)} className="size-10.5" />
            <div className="min-w-0 flex-1">
              {/* The name is the link, and its ::after takes in the whole row */}
              <Link
                to={`/members/${m.id}?tab=profile`}
                dir="auto"
                className="focus-ring rounded-sm text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] after:absolute after:inset-0 after:content-[''] group-hover:text-primary sm:text-[0.9375rem]"
              >
                {memberName(m)}
              </Link>
              <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
                <bdi>{branchName({ name_fr: m.branch_name_fr, name_ar: m.branch_name_ar }, i18n.language)}</bdi>
              </p>
            </div>
          </li>
        ))}
      </ul>
      {list.length > 5 && (
        <div className="px-4 pt-1 sm:px-5">
          <Button variant="ghost" size="sm" className="-ms-3" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? t('admission.showLess') : t('admission.showAll', { count: list.length })}
          </Button>
        </div>
      )}
    </Card>
  );
}
