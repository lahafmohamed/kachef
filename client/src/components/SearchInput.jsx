import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { IconSearch, IconX, cn } from './ui';

/**
 * Search field in the shadcn idiom: leading icon, clear affordance, and a
 * ⌘K / Ctrl+K hint that actually focuses the input — so filtering a long list
 * never requires reaching for the mouse.
 */
export default function SearchInput({ value, onChange, placeholder, className, autoFocusHotkey = true }) {
  const { t } = useTranslation();
  const ref = useRef(null);

  useEffect(() => {
    if (!autoFocusHotkey) return;
    function onKeyDown(e) {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        ref.current?.focus();
        ref.current?.select();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [autoFocusHotkey]);

  return (
    <div className={cn('relative flex-1', className)}>
      <IconSearch className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={ref}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder || t('common.search')}
        aria-keyshortcuts={autoFocusHotkey ? 'Control+k Meta+k' : undefined}
        // Escape clears without leaving the keyboard
        onKeyDown={(e) => e.key === 'Escape' && value && (e.preventDefault(), onChange(''))}
        // Phones keep room at the end only for the clear button, which only a value
        // shows (the Ctrl K hint is desktop-only); a placeholder too long for the field
        // ends with «…» instead of a letter cut in half
        className={cn(
          'focus-ring h-11 w-full text-ellipsis rounded-lg border border-input bg-card ps-9 text-sm shadow-xs sm:pe-20',
          value ? 'pe-12' : 'pe-3',
          'transition-colors placeholder:text-muted-foreground focus-visible:border-ring sm:h-10',
          '[&::-webkit-search-cancel-button]:hidden'
        )}
      />
      <div className="absolute end-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label={t('common.clear')}
            // The ::before takes the hit area to 44px on phones
            className="focus-ring relative flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground before:absolute before:-inset-0.5 before:content-[''] hover:bg-accent hover:text-foreground sm:h-8 sm:w-8 sm:before:content-none"
          >
            <IconX />
          </button>
        ) : autoFocusHotkey ? (
          // ltr: a shortcut reads Ctrl K in either language, never K Ctrl
          <kbd dir="ltr" className="pointer-events-none hidden select-none items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[0.6875rem] font-medium text-muted-foreground sm:flex">
            <span>{/Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘' : 'Ctrl'}</span>K
          </kbd>
        ) : null}
      </div>
    </div>
  );
}
