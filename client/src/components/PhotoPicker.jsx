import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { fileToDataUrl } from '../utils';
import { usePhoto } from '../lib/photos';
import { Button, IconCamera, IconImage, IconX } from './ui';

/* Profile photo: shoot it with the camera or pick an existing picture
   (gallery, files). `capture` forces the camera on phones, so the import
   input goes without it. On pointer devices both open the same file dialog,
   so the camera button only shows on touch screens. */
export default function PhotoPicker({ value, onChange, label }) {
  const { t } = useTranslation();
  const cameraRef = useRef(null);
  const fileRef = useRef(null);
  const { src } = usePhoto(value, { eager: true });

  async function pick(e) {
    const file = e.target.files?.[0];
    // Cleared so picking the same file again still fires onChange
    e.target.value = '';
    if (!file) return;
    onChange(await fileToDataUrl(file));
  }

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        aria-label={t(value ? 'member.changePhoto' : 'member.addPhoto')}
        className="focus-ring flex size-18 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-muted text-primary transition-colors hover:bg-accent"
      >
        {src ? (
          <img src={src} alt="" className="img-outline h-full w-full object-cover" />
        ) : (
          <IconCamera className="h-6 w-6" />
        )}
      </button>
      <div className="min-w-0 text-sm">
        <p className="font-medium">{label}</p>
        {/* -ms-3: the words start under the label, not their button's padding */}
        <div className="-ms-3 flex flex-wrap items-center">
          <Button variant="ghost" size="sm" className="text-primary pointer-fine:hidden" onClick={() => cameraRef.current?.click()}>
            <IconCamera />
            {t('member.takePhoto')}
          </Button>
          <Button variant="ghost" size="sm" className="text-primary" onClick={() => fileRef.current?.click()}>
            <IconImage />
            {t('member.uploadPhoto')}
          </Button>
          {value && (
            <Button variant="destructive-ghost" size="sm" onClick={() => onChange(null)}>
              <IconX />
              {t('member.removePhoto')}
            </Button>
          )}
        </div>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" onChange={pick} className="sr-only" />
        <input ref={fileRef} type="file" accept="image/*" tabIndex={-1} aria-hidden="true" onChange={pick} className="sr-only" />
      </div>
    </div>
  );
}
