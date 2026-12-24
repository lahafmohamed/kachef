import { AddLine, Card, CardTitle, cn, ENTRY_LINE, ENTRY_TAP, IconTile, ITEM_LINE, MetaParts } from './ui';

/**
 * A list of money entries (the expenses and the dons of a نشاط or a camp, what a caisse gave):
 * a title with its total at the end, what it is for while it is empty, one line an entry, then
 * the ways to add one ([label, onClick]).
 */
export function EntriesCard({ title, count, total, hint, note, add, children }) {
  const empty = count === 0;
  const quiet = empty ? hint : note;
  return (
    <Card className="overflow-hidden pb-2">
      <div className="flex items-baseline justify-between gap-3 px-4 pt-4 pb-1.5 sm:px-5">
        <CardTitle>
          {title}
          {!empty && <span className="ms-2 font-normal tabular-nums text-muted-foreground">{count}</span>}
        </CardTitle>
        {!empty && (
          <span dir="ltr" className="shrink-0 text-[1.0625rem] font-semibold tabular-nums">
            {total}
          </span>
        )}
      </div>
      {quiet && <p className="-mt-1 px-4 pb-2 text-[0.8125rem] leading-snug text-muted-foreground sm:px-5">{quiet}</p>}
      {(!empty || add.length > 0) && (
        <ul className="[--line-start:4.375rem] sm:[--line-start:4.625rem]">
          {children}
          {add.map(([label, onClick]) => (
            <AddLine key={label} onClick={onClick}>
              {label}
            </AddLine>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** One movement: what it is, what places it, how much. It opens for correction for who writes here. */
export function EntryLine({ onOpen, label, tint, icon, title, meta, amount }) {
  const line = (
    <>
      <IconTile tint={tint}>{icon}</IconTile>
      <span className="min-w-0 flex-1">
        <span className="block text-[1.0625rem] font-medium leading-snug [overflow-wrap:anywhere] sm:text-[0.9375rem]">
          <bdi>{title}</bdi>
        </span>
        {meta.some(Boolean) && (
          <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
            <MetaParts parts={meta} />
          </span>
        )}
      </span>
      <span dir="ltr" className="shrink-0 font-semibold tabular-nums">
        {amount}
      </span>
    </>
  );
  return (
    <li className={ITEM_LINE}>
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-label={label} className={cn(ENTRY_LINE, ENTRY_TAP)}>
          {line}
        </button>
      ) : (
        <div className={ENTRY_LINE}>{line}</div>
      )}
    </li>
  );
}
