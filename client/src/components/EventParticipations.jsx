import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePerms } from '../auth';
import { fmtAmount, todayISO } from '../utils';
import { chiefLabel, dayNumber, dueOf, eventPhase, fmtDateRange, payState, staffRoleLabel } from '../lib/events';
import { Card, DayMark, EmptyState, ErrorState, ITEM_LINE, MetaParts, Skeleton, IconTent } from './ui';

/**
 * المخيمات و الدورات في ملفّ عنصر أو قائد: كل مخيم شارك فيه — و للقائد ما كان قائده
 * المسؤول أو تولّى فيه مسؤولية (أمين السر، قائد التجمع…) — بأيامه، و حضوره في جلساته، و
 * دفعه لمن يرى المبالغ. و المخيم الذي أُزيل من لائحته يبقى فيها: «لم يشارك». `feminine` يؤنّث
 * الأفعال و الصفات (عنصر من الفتيات، قائدة).
 */
export default function EventParticipations({ state, feminine = false }) {
  const { t, i18n } = useTranslation();
  const { has } = usePerms();
  const canFees = has('events.read.fees');
  // The feminine Arabic wording when there is one; French and the rest fall back to the plain key
  const tg = (key, opts) => t(feminine ? [`${key}F`, key] : key, opts);
  const today = todayISO();

  if (state.loading)
    return (
      <Card className="space-y-4 p-4 sm:p-5">
        {[0, 1].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="h-9 w-11" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </Card>
    );
  if (state.error)
    return <ErrorState message={t('error.loadFailed')} onRetry={state.reload} retryLabel={t('error.retry')} />;

  const rows = state.data || [];
  if (rows.length === 0)
    return (
      <Card>
        <EmptyState icon={<IconTent className="h-6 w-6" />} title={t('event.noParticipations')}>
          {t('event.noParticipationsHint')}
        </EmptyState>
      </Card>
    );

  return (
    <Card className="overflow-hidden py-1.5">
      <ul>
        {rows.map((e) => {
          const days = dayNumber(e, e.end_date);
          const phase = eventPhase(e, today);
          const joined = e.participant_id !== null;
          // Paid or not only where an amount is asked, or money was recorded anyway
          const payKey =
            joined && canFees && (e.fee > 0 || e.paid !== null || e.amount_due !== null) ? payState(e, e) : null;
          const pay = payKey && {
            paid: t('event.paidAmount', { amount: fmtAmount(e.paid) }),
            partial: t('event.paidAmount', { amount: `${fmtAmount(e.paid, { unit: false })} / ${fmtAmount(dueOf(e, e))}` }),
            unpaid: tg('event.notPaid'),
            exempt: tg('event.exempt'),
          }[payKey];
          const owes = payKey === 'partial' || payKey === 'unpaid';
          // His part in it: in charge, how many جلسات he attended, what he paid
          const part = [
            // Taken off its list: no présence or payment to show, only that he was not part of it
            e.withdrawn && <span className="font-medium">{tg('event.notParticipated')}</span>,
            e.is_responsible && <span className="font-medium text-foreground">{chiefLabel(t, e.kind, e.section)}</span>,
            ...(e.roles || []).map((r) => (
              <span className="font-medium text-foreground">{staffRoleLabel(t, r.role, r.title, e.section)}</span>
            )),
            e.marked > 0 && tg('event.attended', { present: e.present, total: e.marked }),
            pay && <span className={owes ? 'font-semibold text-warning' : undefined}>{pay}</span>,
          ].filter(Boolean);
          return (
            <li key={e.id} className={ITEM_LINE}>
              <Link
                to={`/events/${e.id}`}
                className="focus-ring flex items-start gap-3 px-4 py-3 transition-colors hover:bg-accent/40 focus-visible:[outline-offset:-2px]! sm:items-center sm:px-5"
              >
                <DayMark iso={e.start_date} sub="month" className="max-sm:pt-0.5" />
                <span className="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-0.5 text-[0.8125rem] text-muted-foreground tabular-nums sm:flex-row sm:items-center">
                  <span className="min-w-0 flex-1">
                    <span className="mb-0.5 block text-[1.0625rem] font-medium leading-snug text-foreground sm:text-[0.9375rem]">
                      <bdi>{e.title}</bdi>
                    </span>
                    <MetaParts
                      parts={[
                        phase === 'ongoing' && (
                          <span className="font-semibold text-success">
                            {t('event.todayIsDay', { n: dayNumber(e, today), total: days })}
                          </span>
                        ),
                        phase === 'upcoming' && (
                          <span className="font-medium text-foreground">
                            {t('event.startsIn', { count: 1 - dayNumber(e, today) })}
                          </span>
                        ),
                        t(`event.kind_${e.kind}`),
                        // The two dates in the line's own direction, not in the one a <bdi> would
                        // find for digits alone: in Arabic the first one stays on the right
                        <span dir={i18n.dir()}>{fmtDateRange(e.start_date, e.end_date)}</span>,
                        days > 1 && t('event.dayCount', { count: days }),
                        e.place,
                      ]}
                    />
                  </span>
                  {part.length > 0 && (
                    <span className="sm:max-w-1/2 sm:text-end">
                      <MetaParts parts={part} />
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
