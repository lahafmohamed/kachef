import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import Scene from './Scene';
import { cn, useTheme } from './ui';

/** The group's name as the logo sets it: Arabic over Latin capitals, in both UI languages. */
function Lockup({ className }) {
  return (
    <div className={className}>
      <img src="/logo-mark.png" alt="" width={88} height={88} className="mb-4 size-22" />
      <p lang="ar" dir="rtl" className="text-start text-[1.875rem] font-semibold leading-snug ltr:text-left">
        كشافة الغدير – أبيدجان
      </p>
      <p lang="fr" dir="ltr" className="mt-0.5 text-[0.9375rem] font-medium opacity-80 rtl:text-right">
        Scout Alghadir – Abidjan
      </p>
    </div>
  );
}

const LANGS = [
  { code: 'fr', label: 'Français' },
  { code: 'ar', label: 'العربية' },
];

/** Both languages in view, the current one marked — readable whichever one the page is in. */
function LanguageSwitch({ className }) {
  const { t, i18n } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t('settings.language')}
      className={cn('flex rounded-xl bg-white/55 p-1 dark:bg-white/12', className)}
    >
      {LANGS.map(({ code, label }) => {
        const active = i18n.language === code;
        return (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={active}
            onClick={() => i18n.changeLanguage(code)}
            // Phones: the hit area takes in the track's padding above and below, 44px tall
            // like every other touch target
            className={cn(
              'focus-ring relative min-h-9 cursor-pointer rounded-lg px-3.5 text-[0.8125rem] font-medium transition-colors max-[380px]:px-2.5 sm:min-h-8',
              "before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] sm:before:content-none",
              active ? 'bg-card font-semibold text-foreground shadow-xs' : 'text-foreground/80 hover:text-foreground'
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Title block shared by the sign-in and first-password screens. */
export function AuthHeader({ title, children }) {
  return (
    <header className="space-y-1.5">
      <h1 className="text-[1.875rem] font-semibold leading-tight lg:text-[2.125rem]">{title}</h1>
      {children && <p className="text-[0.9375rem] text-muted-foreground">{children}</p>}
    </header>
  );
}

/**
 * Sign-in frame: the emblem's landscape above a white sheet on phones, beside it on a
 * wide screen — the picture the home page opens on, so signing in already feels like
 * arriving. Children are the form column.
 */
export default function AuthLayout({ children }) {
  const { t } = useTranslation();
  // The phone's status bar continues the picture's sky while this screen is up
  const { setChromeTint } = useTheme();
  useEffect(() => {
    setChromeTint('--scene-top');
    return () => setChromeTint(null);
  }, [setChromeTint]);

  return (
    <main className="relative flex min-h-dvh flex-col bg-card lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Wide screen: the picture stays while a long form (a family's) scrolls beside it */}
      <div className="relative h-[calc(min(21rem,38dvh)+env(safe-area-inset-top,0px))] shrink-0 overflow-hidden lg:sticky lg:top-3 lg:m-3 lg:h-[calc(100dvh-1.5rem)] lg:rounded-[1.625rem]">
        {/* The tall crop at every width: this half of the screen is taller than it is wide */}
        <Scene wide="not all" className="absolute inset-0 size-full lg:object-[50%_70%] lg:rtl:-scale-x-100" />
        <div className="relative flex items-center justify-between gap-3 px-5 pt-[calc(0.875rem+env(safe-area-inset-top,0px))] lg:hidden">
          {/* A 360px phone: the name holds on one line beside the two languages */}
          <p className="flex items-center gap-2.5 whitespace-nowrap font-semibold max-[380px]:gap-2 max-[380px]:text-[0.9375rem]">
            <img src="/logo-mark.png" alt="" width={40} height={40} className="size-10 max-[380px]:size-9" />
            <span className="max-[340px]:sr-only">{t('app.name')}</span>
          </p>
          <LanguageSwitch />
        </div>
        <Lockup className="absolute inset-x-0 top-[clamp(2rem,6vh,3.5rem)] hidden px-12 lg:block" />
      </div>

      {/* Phones keep the form high, under the picture, where the keyboard leaves
          it visible; from tablets up it centres in the space that is left.
          The lg padding is only a floor: the top one keeps a long title clear
          of the language switch, the slimmer bottom one lets an error plus the
          Caps Lock hint fit a 639px-tall laptop without the page scrolling */}
      <div className="relative z-10 -mt-7 flex-1 rounded-t-3xl bg-card px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-7 md:flex md:flex-col md:justify-center md:pb-16 lg:mt-0 lg:rounded-none lg:px-12 lg:pb-10 lg:pt-18">
        <LanguageSwitch className="absolute end-6 top-6 hidden bg-field! lg:flex" />
        <div className="animate-fade-up mx-auto w-full max-w-sm">{children}</div>
      </div>
    </main>
  );
}
