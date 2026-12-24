import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { displayError } from '../lib/errors';
import { saveFile } from '../lib/download';
import { fmtDate } from '../utils';
import {
  AddLine,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  Dialog,
  ENTRY_LINE,
  ENTRY_TAP,
  IconArrow,
  IconBack,
  IconCamera,
  IconDownload,
  IconFileSheet,
  IconFileText,
  IconImage,
  IconTile,
  IconTrash,
  ITEM_LINE,
  MetaParts,
  Spinner,
  useConfirm,
  useToast,
} from './ui';

// Twin of FILE_MAX in server/index.js (kept under nginx's 12 Mo body cap)
const FILE_MAX = 11 * 1024 * 1024;
const DOC_ACCEPT = '.pdf,.xlsx,.xlsm,.xls,application/pdf';

/** Draws an image file onto a canvas no larger than `max` px, as a JPEG blob. */
async function shrinkImage(file, max, quality) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  // White under a transparent PNG: JPEG has no alpha and would turn it black
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', quality)
  );
}

/**
 * A phone photo is 4–8 Mo: it travels as a 2048 px JPEG, which is plenty to look at
 * and print, plus a small thumbnail for the grid — both cut here, the server has no
 * image library. A GIF goes as is (redrawing it would freeze it).
 */
async function prepareImage(file) {
  const thumb = await shrinkImage(file, 480, 0.75);
  const main = file.type === 'image/gif' ? file : await shrinkImage(file, 2048, 0.85);
  const name = file.type === 'image/gif' ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg';
  return { main: main.size < file.size ? main : file, thumb, name };
}

async function uploadOne(base, file) {
  const isImage = file.type.startsWith('image/');
  let body = file;
  let name = file.name;
  let thumbLen = 0;
  if (isImage) {
    const p = await prepareImage(file);
    body = new Blob([p.thumb, p.main]);
    thumbLen = p.thumb.size;
    name = p.name;
  }
  if (body.size - thumbLen > FILE_MAX) {
    const err = new Error('file_too_large');
    err.status = 413;
    throw err;
  }
  return api.upload(`${base}/files`, body, {
    'X-File-Name': encodeURIComponent(name),
    'X-Thumb-Length': String(thumbLen),
  });
}

const fmtSize = (bytes) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;

/** Object URL of a file served behind the token; revoked when the caller unmounts. */
function useBlobUrl(path) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!path) return undefined;
    let alive = true;
    let made = null;
    setUrl(null);
    api
      .download(path)
      .then(({ blob }) => {
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => alive && setUrl(''));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [path]);
  return url;
}

function Thumb({ base, file, onOpen, label }) {
  const url = useBlobUrl(`${base}/files/${file.id}${file.has_thumb ? '?thumb=1' : ''}`);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      className="focus-ring group relative aspect-square cursor-pointer overflow-hidden rounded-xl bg-field text-muted-foreground"
    >
      {url ? (
        <img
          src={url}
          alt=""
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      ) : (
        // Still on its way, or it could not be read
        <span className="absolute inset-0 grid place-items-center">
          {url === null ? <Spinner /> : <IconImage className="size-6" />}
        </span>
      )}
    </button>
  );
}

function PhotoViewer({ base, photos, index, onIndex, onClose, editable, onDelete }) {
  const { t } = useTranslation();
  const toast = useToast();
  const file = index === null ? null : photos[index];
  const url = useBlobUrl(file ? `${base}/files/${file.id}` : null);
  const go = (d) => onIndex((index + d + photos.length) % photos.length);

  useEffect(() => {
    if (!file || photos.length < 2) return undefined;
    const onKey = (e) => {
      // In RTL the "next" photo sits to the left
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'ArrowRight') go(rtl ? -1 : 1);
      if (e.key === 'ArrowLeft') go(rtl ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function download() {
    try {
      const { blob } = await api.download(`${base}/files/${file.id}?download=1`);
      await saveFile(blob, file.original_name);
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <Dialog
      open={!!file}
      onClose={onClose}
      size="lg"
      title={file ? `${t('files.photo')} ${index + 1} / ${photos.length}` : ''}
      description={file ? <MetaParts parts={[file.created_by, fmtDate(file.created_at.slice(0, 10))]} /> : ''}
      footer={
        file && (
          // One row on a phone too: there the two steps are arrows, named to readers
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex gap-2">
              {photos.length > 1 && (
                <>
                  <Button variant="outline" onClick={() => go(-1)} className="max-sm:w-11 max-sm:px-0">
                    <IconBack className="sm:hidden rtl:rotate-180" />
                    <span className="max-sm:sr-only">{t('files.previousPhoto')}</span>
                  </Button>
                  <Button variant="outline" onClick={() => go(1)} className="max-sm:w-11 max-sm:px-0">
                    <IconArrow className="sm:hidden rtl:rotate-180" />
                    <span className="max-sm:sr-only">{t('files.nextPhoto')}</span>
                  </Button>
                </>
              )}
            </div>
            <div className="flex gap-2">
              {editable && (
                <Button variant="destructive-ghost" size="icon" onClick={() => onDelete(file)} aria-label={t('common.delete')}>
                  <IconTrash />
                </Button>
              )}
              <Button variant="outline" onClick={download}>
                <IconDownload />
                {t('files.downloadFile')}
              </Button>
            </div>
          </div>
        )
      }
    >
      <div className="grid min-h-60 place-items-center">
        {url ? (
          <img src={url} alt="" className="max-h-[65dvh] w-auto max-w-full rounded-xl object-contain" />
        ) : (
          <Spinner />
        )}
      </div>
    </Dialog>
  );
}

/**
 * Photos et documents (PDF, Excel) d'une séance ou d'un camp / d'une formation, sous
 * `base` (« /sessions/12 », « /events/3 »). Tout lecteur de la page les voit ; qui peut
 * faire l'appel peut en ajouter et en retirer.
 */
export default function AttachedFiles({ base, files = [], editable, onChange }) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const photoInput = useRef(null);
  const docInput = useRef(null);
  const [progress, setProgress] = useState(null); // { docs, done, total } — docs: which list it goes to
  const [viewing, setViewing] = useState(null);
  const photos = files.filter((f) => f.kind === 'image');
  const docs = files.filter((f) => f.kind !== 'image');

  const errorText = (err) =>
    err.status === 413
      ? t('files.fileTooLarge')
      : err.status === 415
        ? t('files.fileUnsupported')
        : err.status === 409
          ? t('files.tooManyFiles')
          : displayError(err);

  async function add(list, docs) {
    const picked = [...list];
    if (!picked.length) return;
    setProgress({ docs, done: 0, total: picked.length });
    let failed = 0;
    for (const [i, file] of picked.entries()) {
      try {
        const r = await uploadOne(base, file);
        onChange(r.files);
      } catch (err) {
        failed += 1;
        toast.error(`${file.name} — ${errorText(err)}`);
      }
      setProgress({ docs, done: i + 1, total: picked.length });
    }
    setProgress(null);
    if (picked.length - failed > 0) toast.success(t('files.filesAdded', { count: picked.length - failed }));
  }

  async function remove(file) {
    if (!(await confirm(t('files.confirmRemoveFile', { name: file.original_name })))) return;
    try {
      const r = await api.del(`${base}/files/${file.id}`);
      onChange(r.files);
      if (file.kind === 'image') {
        const left = r.files.filter((f) => f.kind === 'image').length;
        setViewing((v) => (v === null || left === 0 ? null : Math.min(v, left - 1)));
      }
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function openDoc(file) {
    // PDF: shown in a new tab. The tab opens on the click itself (a popup opened
    // after an await is blocked), then receives the file once it has arrived.
    const tab = file.kind === 'pdf' && !window.matchMedia?.('(pointer: coarse)').matches ? window.open('', '_blank') : null;
    try {
      const { blob } = await api.download(`${base}/files/${file.id}${tab ? '' : '?download=1'}`);
      if (tab) {
        tab.location.href = URL.createObjectURL(blob);
      } else {
        await saveFile(blob, file.original_name);
      }
    } catch (err) {
      tab?.close();
      toast.error(err.message);
    }
  }

  const busy = progress !== null;
  // Said where the files were picked: on the photos' tile, or on the documents' line
  const uploading = busy && t('files.uploading', { done: progress.done, total: progress.total });
  const photosBusy = busy && !progress.docs;
  const docsBusy = busy && progress.docs;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            {t('files.photos')}
            <span className="ms-2 font-normal tabular-nums text-muted-foreground">{photos.length}</span>
          </CardTitle>
          <p role="status" className="sr-only">
            {uploading}
          </p>
        </CardHeader>
        <CardContent>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              add(e.target.files, false);
              e.target.value = '';
            }}
          />
          {photos.length === 0 && !editable ? (
            <p className="text-sm text-muted-foreground">{t('files.noPhotos')}</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {/* First, not last: a camp holds a hundred photos, and the way to add one
                  must not sit under them all */}
              {editable && (
                <button
                  type="button"
                  onClick={() => photoInput.current?.click()}
                  disabled={busy}
                  className="focus-ring flex aspect-square cursor-pointer flex-col items-center justify-center gap-2 rounded-xl bg-field p-2 text-center text-[0.8125rem] leading-tight font-medium text-primary transition-colors hover:bg-secondary disabled:cursor-default disabled:hover:bg-field"
                >
                  {photosBusy ? <Spinner className="size-6" /> : <IconCamera className="size-6" />}
                  {photosBusy ? uploading : t('files.addPhotos')}
                </button>
              )}
              {photos.length === 0 && (
                <p className="col-span-2 self-center ps-2 text-sm text-muted-foreground">{t('files.noPhotos')}</p>
              )}
              {photos.map((f, i) => (
                <Thumb
                  key={f.id}
                  base={base}
                  file={f}
                  onOpen={() => setViewing(i)}
                  label={`${t('files.photo')} ${i + 1}`}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden pb-2">
        <CardHeader className="pb-1.5 sm:pb-1.5">
          <CardTitle>
            {t('files.documents')}
            <span className="ms-2 font-normal tabular-nums text-muted-foreground">{docs.length}</span>
          </CardTitle>
          {docs.length === 0 && <p className="text-sm text-muted-foreground">{t('files.noDocuments')}</p>}
        </CardHeader>
        <input
          ref={docInput}
          type="file"
          accept={DOC_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            add(e.target.files, true);
            e.target.value = '';
          }}
        />
        {(docs.length > 0 || editable) && (
          <ul className="[--line-start:4.375rem] sm:[--line-start:4.625rem]">
            {docs.map((f) => (
              <li key={f.id} className={cn(ITEM_LINE, 'flex items-center pe-1.5 sm:pe-2.5')}>
                <button type="button" onClick={() => openDoc(f)} className={cn(ENTRY_LINE, ENTRY_TAP)}>
                  <IconTile tint={f.kind === 'excel' ? 2 : 5}>
                    {f.kind === 'excel' ? <IconFileSheet /> : <IconFileText />}
                  </IconTile>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere] sm:text-[0.9375rem]">
                      <bdi>{f.original_name}</bdi>
                    </span>
                    <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
                      <MetaParts
                        parts={[
                          f.kind === 'excel' ? 'Excel' : 'PDF',
                          <span dir="ltr">{fmtSize(f.size)}</span>,
                          f.created_by,
                          fmtDate(f.created_at.slice(0, 10)),
                        ]}
                      />
                    </span>
                  </span>
                </button>
                {editable && (
                  <Button
                    variant="destructive-ghost"
                    size="icon"
                    onClick={() => remove(f)}
                    aria-label={`${t('common.delete')} — ${f.original_name}`}
                    className="shrink-0"
                  >
                    <IconTrash />
                  </Button>
                )}
              </li>
            ))}
            {editable && (
              <AddLine
                onClick={() => docInput.current?.click()}
                disabled={busy}
                busy={docsBusy}
                hint={docsBusy ? uploading : t('files.documentsHint')}
              >
                {t('files.addDocuments')}
              </AddLine>
            )}
          </ul>
        )}
      </Card>

      <PhotoViewer
        base={base}
        photos={photos}
        index={viewing !== null && viewing < photos.length ? viewing : null}
        onIndex={setViewing}
        onClose={() => setViewing(null)}
        editable={editable}
        onDelete={remove}
      />
    </>
  );
}
