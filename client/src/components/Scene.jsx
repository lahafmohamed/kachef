import { cn, useTheme } from './ui';
import phoneDay from '../assets/scene/aube-tel-jour.webp';
import phoneNight from '../assets/scene/aube-tel-nuit.webp';
import wideDay from '../assets/scene/aube-large-jour.webp';
import wideNight from '../assets/scene/aube-large-nuit.webp';

/**
 * The emblem's own landscape — plum peaks, the sun, the lake — with the camp on its bank:
 * daybreak by day, tents lit from inside by night. The one picture of the app (home and
 * sign-in); a phone downloads the tall crop alone, 40 to 60 KB, once.
 * `wide`: the media query from which the wide crop takes over. Its calm half of the sky is
 * for the writing, so Arabic mirrors it — the caller's `rtl:-scale-x-100`.
 */
export default function Scene({ className, wide = '(min-width: 640px)' }) {
  const { theme } = useTheme();
  const night = theme === 'dark';
  return (
    <picture>
      <source media={wide} srcSet={night ? wideNight : wideDay} />
      <img
        src={night ? phoneNight : phoneDay}
        alt=""
        decoding="async"
        fetchPriority="high"
        className={cn('pointer-events-none select-none object-cover object-bottom', className)}
      />
    </picture>
  );
}
