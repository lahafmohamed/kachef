import { displayError } from '../lib/errors';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { usePerms } from '../auth';
import { useBack, useFetch } from '../hooks';
import { fmtLongDate } from '../lib/meetings';
import { branchName, fmtDate, fmtTime, todayISO } from '../utils';
import ExportPdfButton from '../components/ExportPdfButton';
import { MatalibNamed } from '../components/MatalibCatalog';
import PrepCardForm from '../components/PrepCardForm';
import {
  Button,
  Card,
  CardTitle,
  cn,
  DetailHeader,
  DetailSheet,
  EmptyState,
  ENTRY_LINE,
  ENTRY_TAP,
  ErrorState,
  HeaderAction,
  IconTile,
  MetaParts,
  SkeletonPage,
  useConfirm,
  useToast,
  IconArrow,
  IconBack,
  IconCalendar,
  IconClipboard,
  IconPencil,
  IconTrash,
} from '../components/ui';

// created_at / updated_at are UTC "YYYY-MM-DD HH:MM:SS" — show the local date
const stampDate = (v) => (v ? fmtDate(v.slice(0, 10)) : '');

// «Dupliquer» — two stacked sheets, drawn as the shared icons are (24 grid)
const IconCopy = ({ className }) => (
  <svg
    className={cn('h-4 w-4 shrink-0', className)}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <rect x="8" y="8" width="14" height="14" rx="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </svg>
);

// On a phone, an invisible margin makes a text-sized link a 44px target; pointer
// screens keep the text's own box
const TAP = 'relative max-sm:after:absolute max-sm:after:-inset-x-1 max-sm:after:-inset-y-3';

/* ============================================================
   The text, read standing up: laid out from the way it was typed — every word kept,
   nothing asked of the قائد who writes it
   ============================================================ */

// «- », «-», «• »: how a list is typed on a phone
const DASH = /^[-–—•*]\s*(?=\S)/;
// «1- », «٢) »: the author's own numbers, which ours would only double
const NUMBER = /^[\d\u0660-\u0669]{1,2}\s*[-–.):]/;
// «الفقرة الأولى : لعبة من أنا»: what stands before a colon is what the eye looks for. Not
// 15:30, not https://, nor behind a number of the author's: the numbers already guide the eye
const LABEL = /^(?![\d\u0660-\u0669])[^:]{2,40}:(?![\d/])/;

/** Its lines, in the blocks that a blank line sets apart */
function blocksOf(text) {
  const blocks = [[]];
  for (const raw of (text || '').split('\n')) {
    const line = raw.trim();
    if (line) blocks.at(-1).push({ text: line.replace(DASH, ''), item: DASH.test(line) });
    else if (blocks.at(-1).length) blocks.push([]);
  }
  return blocks.filter((b) => b.length);
}

// «- الفقرة الثانية …» on top of its block: the step's number takes the dash's place
const withoutLoneDash = ([first, ...rest]) => [{ ...first, item: first.item && rest.some((l) => l.item) }, ...rest];

const arabic = (text) => (text.match(/[\u0600-\u06ff]/g) || []).length;
const latin = (text) => (text.match(/[a-zà-ÿ]/gi) || []).length;
// An Arabic text reads from the right on the French screen too, its headings with it
const sideOf = (text) => (arabic(text) > latin(text) ? 'rtl' : 'ltr');

function Lines({ lines, as: Tag = 'p' }) {
  return lines.map((l, i) => {
    const label = l.text.match(LABEL)?.[0] || '';
    // A line in one script runs its own way; one that mixes the two follows the whole text:
    // «Chasse au trésor مع كرت» in an Arabic card starts on the right
    const Run = arabic(l.text) && latin(l.text) ? 'span' : 'bdi';
    return (
      <Tag
        key={i}
        className={cn(
          l.item &&
            'relative ps-5 before:absolute before:inset-s-0.5 before:top-[0.65em] before:size-1.5 before:rounded-full before:bg-muted-foreground before:content-[""]'
        )}
      >
        <Run>
          {label && <span className="font-medium">{label}</span>}
          {l.text.slice(label.length)}
        </Run>
      </Tag>
    );
  });
}

function Prose({ text }) {
  return blocksOf(text).map((lines, i) => (
    <div key={i} className="space-y-1">
      <Lines lines={lines} />
    </div>
  ));
}

/**
 * الفقرات: numbered where a blank line sets them apart, unless the author did it. Written in
 * one block they stay as typed: a line there may be a فقرة as well as the second verse of a
 * صرخة, and a number on it would be a guess.
 */
function Steps({ text }) {
  const steps = blocksOf(text).map(withoutLoneDash);
  if (steps.length < 2) return <Prose text={text} />;
  const numbered = steps.filter(([first]) => NUMBER.test(first.text)).length < 2;
  return (
    <ol role="list" className="space-y-5">
      {steps.map((lines, i) => (
        <li key={i} className={cn(numbered && 'grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2')}>
          {numbered && <span className="font-semibold tabular-nums">{i + 1}</span>}
          <div className="space-y-1">
            <Lines lines={lines} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One thing to bring a line, whether or not dashes were typed */
function Things({ text }) {
  const lines = blocksOf(text).flat();
  const typed = lines.some((l) => l.item);
  return (
    <ul role="list" className="space-y-1.5">
      <Lines as="li" lines={lines.map((l) => ({ ...l, item: lines.length > 1 && (l.item || !typed) }))} />
    </ul>
  );
}

const SECTIONS = [
  ['goals', Prose],
  ['segments', Steps],
  ['tools', Things],
  ['notes', Prose],
];

/**
 * بطاقة تحضير واحدة كما كتبها القائد: الترويسة (العنوان، الزمان، المكان، الفرقة،
 * المُعدّ) ثم الأقسام النصية — قسمٌ فارغ لا يُعرض. التعديل مفتوح في أي وقت لمن يملك
 * صلاحية إنشاء الأنشطة، و الحذف للأدمن وحده.
 */
export default function PrepCardDetail() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const navigate = useNavigate();
  const back = useBack('/prep-cards');
  const toast = useToast();
  const confirm = useConfirm();
  const { has } = usePerms();
  const editable = has('prep.manage');
  const canDelete = has('prep.delete');
  // «Créer la séance» opens the نشاط form: prep.manage alone would end on a refused save
  const canCreateSession = editable && has('sessions.create');

  const { data: card, setData: setCard, loading, error, errorStatus, reload } = useFetch(`/prep-cards/${id}`);
  const [editing, setEditing] = useState(false);
  const branches = useFetch('/branches', { skip: !editable });
  const leaders = useFetch('/leader-options', { skip: !editable });

  async function remove() {
    if (!(await confirm({ confirmLabel: t('prep.delete'), title: t('prep.delete'), message: t('prep.deleteConfirm') }))) return;
    try {
      await api.del(`/prep-cards/${id}`);
      toast.success(t('prep.deleted'));
      navigate('/prep-cards', { replace: true });
    } catch (err) {
      toast.error(displayError(err));
    }
  }

  if (loading) return <SkeletonPage detail rows={4} />;
  // The way back stays above the error: an installed app has no browser «back». A card
  // that is gone says so — «check your connection» and a retry would lead nowhere
  if (error)
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={back} className="-ms-2.5">
          <IconBack className="rtl:rotate-180" />
          {t('nav.prepCardsShort')}
        </Button>
        {/* A card deleted since the link was shared, or outside this account's قسم (the
            server's 404 / 403): no retry brings it back */}
        {errorStatus === 404 || errorStatus === 403 ? (
          <Card>
            <EmptyState icon={<IconClipboard className="h-6 w-6" />} title={t('error.notFoundTitle')} headingAs="h1">
              {t('error.notFoundBody')}
            </EmptyState>
          </Card>
        ) : (
          <ErrorState message={t('error.loadFailed')} onRetry={reload} retryLabel={t('error.retry')} />
        )}
      </div>
    );

  const sections = SECTIONS.filter(([key]) => card[key]?.trim());
  const ink = (text) => <span className="font-medium text-foreground">{text}</span>;

  return (
    <div className="space-y-5">
      <DetailHeader
        backLabel={t('common.back')}
        onBack={back}
        actions={
          <>
            <ExportPdfButton kind="prep" id={card.id} compact />
            {/* A card that worked, written again for another day: same content, dated today,
                by the account's own قائد and tied to no نشاط yet */}
            {editable && (
              <HeaderAction
                icon={<IconCopy />}
                label={t('prep.duplicate')}
                onClick={() => {
                  const { id: _id, session_id: _s, leader_id: _l, ...rest } = card;
                  navigate('/prep-cards', { state: { prepDefaults: { ...rest, date: todayISO() } } });
                }}
              />
            )}
            {editable && <HeaderAction icon={<IconPencil />} label={t('common.edit')} onClick={() => setEditing(true)} />}
            {canDelete && (
              <Button
                variant="destructive-ghost"
                size="icon"
                onClick={remove}
                aria-label={t('common.delete')}
                title={t('common.delete')}
                className="sm:size-10"
              >
                <IconTrash />
              </Button>
            )}
          </>
        }
        lead={
          <IconTile className="size-14 self-start rounded-2xl sm:self-center [&_svg]:size-7">
            <IconClipboard />
          </IconTile>
        }
        title={card.title}
        meta={
          <span>
            <MetaParts parts={[ink(fmtLongDate(card.date, lng)), fmtTime(card.start_time), card.place]} />
          </span>
        }
      >
        <p className="text-[0.9375rem] leading-relaxed text-muted-foreground sm:-mt-2.5 sm:ps-18 sm:text-sm">
          <MetaParts
            parts={[
              ink(branchName(card, lng)),
              card.leader && (
                <span className="whitespace-normal">
                  {t('prep.author')}{' '}
                  {card.leader_id ? (
                    <Link
                      to={`/leaders/${card.leader_id}`}
                      className={cn('focus-ring rounded font-medium text-foreground hover:text-primary hover:underline', TAP)}
                    >
                      <bdi>{card.leader}</bdi>
                    </Link>
                  ) : (
                    <bdi className="font-medium text-foreground">{card.leader}</bdi>
                  )}
                </span>
              ),
            ]}
          />
        </p>
      </DetailHeader>

      {/* On a phone the text starts as high as it can: the line above it keeps close. A card
          with nothing written still reaches the bottom bar */}
      <DetailSheet className="max-sm:min-h-[calc(100dvh-12rem)] max-sm:space-y-1.5 max-sm:pt-2 lg:grid lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-4.5 lg:space-y-0">
        {/* النشاط الذي حُضِّرت له — the same line the نشاط shows for its card, so the link
            reads alike both ways. The card is written before the نشاط: one is made from here,
            filled from it and tied to it */}
        <Card className="overflow-hidden lg:col-start-2 lg:row-start-1">
          {card.session_id ? (
            <Link to={`/sessions/${card.session_id}`} className={cn(ENTRY_LINE, ENTRY_TAP)}>
              <IconTile>
                <IconCalendar />
              </IconTile>
              <span className="min-w-0 flex-1">
                <span className="block font-medium leading-snug">{t('prep.session')}</span>
                <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                  {/* Many نشاطات share a title («نشاط السبت»): the day tells which one */}
                  <MetaParts
                    parts={[
                      card.session_title,
                      card.session_date && card.session_date !== card.date && fmtDate(card.session_date),
                    ]}
                  />
                </span>
              </span>
              <IconArrow className="shrink-0 text-muted-foreground rtl:rotate-180" />
            </Link>
          ) : (
            <div className="flex min-h-15 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 sm:px-5">
              <p className="text-sm text-muted-foreground">{t('prep.noSession')}</p>
              {canCreateSession && (
                <Button onClick={() => navigate('/sessions', { state: { prepCard: card } })}>
                  <IconCalendar />
                  {t('prep.createSession')}
                </Button>
              )}
            </div>
          )}
        </Card>

        <Card className="lg:col-start-1 lg:row-span-3 lg:row-start-1">
          {sections.length > 0 ? (
            <article
              dir={sideOf(sections.map(([key]) => card[key]).join())}
              // anywhere: one pasted link must not push the page past a phone's edge
              className="space-y-8 px-4 py-5 text-[1.0625rem] leading-[1.6] [overflow-wrap:anywhere] sm:px-7 sm:py-6"
            >
              {sections.map(([key, Body]) => (
                <section key={key} aria-labelledby={`prep-${key}`} className="space-y-3">
                  <CardTitle id={`prep-${key}`}>{t(`prep.${key}`)}</CardTitle>
                  <Body text={card[key]} />
                </section>
              ))}
            </article>
          ) : (
            // Every section is optional: a card saved with its heading alone says what comes here
            <EmptyState
              icon={<IconClipboard className="h-6 w-6" />}
              title={t('prep.emptyCard')}
              action={
                editable && (
                  <Button variant="outline" onClick={() => setEditing(true)}>
                    <IconPencil />
                    {t('common.edit')}
                  </Button>
                )
              }
            >
              {t('prep.emptyCardHint')}
            </EmptyState>
          )}
        </Card>

        {card.matalib.length > 0 && (
          <Card className="space-y-3 p-4 sm:p-5 lg:col-start-2 lg:row-start-2">
            <CardTitle>{t('prep.matalib')}</CardTitle>
            {/* Drawn as on the grid: a lone «24» in text reads as a count */}
            <ul className="flex flex-wrap gap-1.5">
              {card.matalib.map((n) => (
                <li
                  key={n}
                  className="flex h-7 min-w-9 items-center justify-center rounded-md bg-field px-1.5 text-[0.8125rem] font-semibold tabular-nums"
                >
                  {n}
                </li>
              ))}
            </ul>
            {card.branch_id && <MatalibNamed branchId={card.branch_id} numbers={card.matalib} />}
          </Card>
        )}

        {/* سطر الأرشيف: من أنشأها و متى، و آخر تعديل إن اختلف */}
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground empty:hidden sm:px-5 lg:col-span-2">
          <MetaParts
            parts={[
              card.created_by && t('prep.createdBy', { name: card.created_by, date: stampDate(card.created_at) }),
              card.updated_at !== card.created_at && t('prep.updatedAt', { date: stampDate(card.updated_at) }),
            ]}
          />
        </p>
      </DetailSheet>

      <PrepCardForm
        open={editing}
        onClose={() => setEditing(false)}
        initial={card}
        branches={branches}
        leaders={leaders}
        onSaved={(updated) => {
          setEditing(false);
          setCard(updated);
          toast.success(t('prep.updated'));
        }}
      />
    </div>
  );
}
