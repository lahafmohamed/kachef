import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { signed } from '../lib/events';
import { resultTone } from '../lib/treasury';
import { fmtAmount, fmtDate } from '../utils';
import { EntriesCard, EntryLine } from './Entries';
import TreasuryEntryDialog from './TreasuryEntryDialog';
import {
  Figure,
  Figures,
  IconHandHeart,
  IconReceipt,
  useToast,
} from './ui';

/**
 * What a نشاط brought in against what it cost. The activity's own money only: the
 * monthly dues taken during it belong to the month, not to the نشاط, so they stay
 * out of the result — named under it, so nobody wonders where they went.
 * `elsewhere`: what the server counted on lines this page does not show (another
 * فرقة of a joint نشاط); the roster adds what it shows, so a payment typed in shows
 * here at once.
 */
export function sessionMoney(session) {
  const elsewhere = session.money_elsewhere;
  if (!elsewhere || !session.expenses) return null;
  const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
  const collected = elsewhere.collected + sum(session.roster, (m) => m.paid || 0);
  const donations = sum(session.donations || [], (x) => x.amount);
  const expenses = sum(session.expenses, (x) => x.amount);
  // What the présents still owe of the activity's price
  const outstanding =
    elsewhere.outstanding +
    (session.fee > 0
      ? sum(
          session.roster.filter((m) => m.status === 'present'),
          (m) => Math.max(0, session.fee - (m.paid || 0))
        )
      : 0);
  return {
    collected,
    donations,
    donationCount: (session.donations || []).length,
    expenses,
    expenseCount: session.expenses.length,
    owed: sum(session.expenses, (x) => (x.paid_on ? 0 : x.amount)),
    outstanding,
    dues: elsewhere.dues + sum(session.roster, (m) => sum(m.dues?.here || [], (h) => h.amount)),
    result: collected + donations - expenses,
    // Nothing paid, given or spent: no result to speak of
    any: collected > 0 || donations > 0 || expenses > 0,
  };
}

// What is still to come in or to pay: in amber, under the figure it is about
const owing = (text) => <span className="font-medium text-warning">{text}</span>;

/**
 * The نشاط's account, as a camp's: cotisations, dons, dépenses, and the bottom line.
 * Two by two on a phone, the result last, where an account ends.
 */
export function SessionMoneyFigures({ session, money }) {
  const { t } = useTranslation();
  const tone = resultTone(money.result);
  const paidFee = session.fee > 0;
  return (
    <div className="space-y-2.5">
      <Figures>
        <Figure
          label={t('session.subscriptions')}
          value={fmtAmount(money.collected)}
          context={
            money.outstanding > 0
              ? owing(t('event.outstandingShort', { amount: fmtAmount(money.outstanding) }))
              : money.collected > 0
                ? paidFee && t('event.allCollected')
                : !paidFee && t('event.free')
          }
        />
        <Figure
          label={t('event.donations')}
          value={fmtAmount(money.donations)}
          context={t('event.donationCount', { count: money.donationCount })}
        />
        <Figure
          label={t('event.expenses')}
          value={fmtAmount(money.expenses)}
          context={
            money.owed > 0
              ? owing(t('treasury.sessionOwed', { amount: fmtAmount(money.owed) }))
              : t('event.expenseCount', { count: money.expenseCount })
          }
        />
        <Figure
          label={t('session.moneyResult')}
          value={
            <span dir="ltr" className={tone.className}>
              {signed(money.result)}
            </span>
          }
          context={
            money.outstanding > 0 ? (
              <>
                {t('session.moneyProjected')}{' '}
                <span dir="ltr" className="font-medium tabular-nums">
                  {signed(money.result + money.outstanding)}
                </span>
              </>
            ) : (
              t(tone.key)
            )
          }
        />
      </Figures>
      {/* How the result is made, and the dues that are not in it */}
      <p className="text-[0.8125rem] leading-snug text-muted-foreground sm:px-5">
        {t('session.moneyFormula')}
        {money.dues > 0 && <> {t('session.moneyDuesNote', { amount: fmtAmount(money.dues) })}</>}
      </p>
    </div>
  );
}

/**
 * مصاريف النشاط: what was bought for this نشاط (ضيافة، مواد…). Each line goes out of
 * the الصندوق of the نشاط's قسم. Shown to whoever sees amounts; written by whoever
 * records payments here, or by the أمين المال. Quiet while empty: one line and a
 * button, at the foot of the page, out of the way of the présence. A مصروف not paid
 * yet (advanced by a قائد, bought on credit) counts in the نشاط's cost, not in the box.
 */
export default function SessionExpenses({ session, onChange }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const list = session.expenses || [];
  const canWrite = !!session.can_write_expenses;
  const total = list.reduce((n, x) => n + x.amount, 0);
  const owed = list.reduce((n, x) => n + (x.paid_on ? 0 : x.amount), 0);

  return (
    <>
      <EntriesCard
        title={t('treasury.sessionExpenses')}
        count={list.length}
        total={fmtAmount(total)}
        hint={t('treasury.sessionExpensesHint')}
        note={owed > 0 && owing(t('treasury.sessionOwed', { amount: fmtAmount(owed) }))}
        add={canWrite ? [[t('treasury.addExpense'), () => setDialog({ entry: null })]] : []}
      >
        {list.map((x) => (
          <EntryLine
            key={x.id}
            onOpen={canWrite ? () => setDialog({ entry: x }) : null}
            label={`${t('common.edit')} — ${x.label} ${fmtAmount(x.amount)}`}
            tint={1}
            icon={<IconReceipt />}
            title={x.label}
            // The day only when it is not the نشاط's own: bought ahead, or paid later
            meta={[
              !x.paid_on && <span className="font-semibold text-warning">{t('treasury.statusOwed')}</span>,
              x.owed_to && t(x.paid_on ? 'treasury.paidRowTo' : 'treasury.owedRowTo', { name: x.owed_to }),
              t(`treasury.cat_${x.category}`),
              x.spent_on !== session.date && fmtDate(x.spent_on),
              x.created_by && t('treasury.recordedBy', { name: x.created_by }),
            ]}
            amount={fmtAmount(x.amount)}
          />
        ))}
      </EntriesCard>
      {canWrite && (
        <TreasuryEntryDialog
          open={!!dialog}
          onClose={() => setDialog(null)}
          direction="out"
          entry={dialog?.entry ?? null}
          endpoint={`/sessions/${session.id}/expenses`}
          defaultDate={session.date}
          onSaved={(res, key) => {
            setDialog(null);
            onChange(res.expenses);
            toast.success(t(key));
          }}
        />
      )}
    </>
  );
}

/**
 * التبرعات: what someone gave during this نشاط. It goes into the box of the نشاط's
 * فرقة, as its expenses come out of it — without the donor's name, as on a camp. Same
 * readers and writers as the expenses.
 */
export function SessionDonations({ session, onChange }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const list = session.donations || [];
  const canWrite = !!session.can_write_expenses;
  const total = list.reduce((n, x) => n + x.amount, 0);

  return (
    <>
      <EntriesCard
        title={t('treasury.sessionDonations')}
        count={list.length}
        total={fmtAmount(total)}
        hint={t('treasury.sessionDonationsHint')}
        add={canWrite ? [[t('treasury.addDonation'), () => setDialog({ entry: null })]] : []}
      >
        {list.map((x) => {
          // A note says what the don was for; without one, the line is simply «Don»
          const title = x.label || t(x.category === 'donation' ? 'treasury.donation' : 'treasury.otherIncome');
          return (
            <EntryLine
              key={x.id}
              onOpen={canWrite ? () => setDialog({ entry: x }) : null}
              label={`${t('common.edit')} — ${title} ${fmtAmount(x.amount)}`}
              tint={2}
              icon={<IconHandHeart />}
              title={title}
              meta={[
                x.label && t(`treasury.type_${x.category}`),
                x.date !== session.date && fmtDate(x.date),
                x.created_by && t('treasury.recordedBy', { name: x.created_by }),
              ]}
              amount={<span className="text-success">+{fmtAmount(x.amount)}</span>}
            />
          );
        })}
      </EntriesCard>
      {canWrite && (
        <TreasuryEntryDialog
          open={!!dialog}
          onClose={() => setDialog(null)}
          direction="in"
          donationOnly
          entry={dialog?.entry ?? null}
          endpoint={`/sessions/${session.id}/donations`}
          defaultDate={session.date}
          onSaved={(res, key) => {
            setDialog(null);
            onChange(res.donations);
            toast.success(t(key));
          }}
        />
      )}
    </>
  );
}
