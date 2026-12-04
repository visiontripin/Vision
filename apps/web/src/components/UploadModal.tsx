import { useCallback, useEffect, useRef, useState } from 'react';
import { formatBytes, formatDuration, VisionError } from '@vision/shared';
import { analyze, isAudioFile, parseName } from '../audio';
import { api, IS_LOCAL_MODE } from '../api';
import { filesFromDataTransfer } from '../bulk/drop';
import { extractAudioFromZip, isZipFile } from '../bulk/zip';
import { summarizeUploads, type UploadStatus } from '../creator/metrics';
import { isTopDialog, trapDialogTab } from '../keyboard';
import { invalidateMedia } from '../media';
import { useLibrary } from '../state/library';
import { Icon, useToast, Waveform } from '../ui';

type Item = {
  key: string;
  file: File;
  title: string;
  artist: string;
  description: string;
  duration: number;
  peaks: number[] | null;
  status: UploadStatus;
  progress: number;
  error?: string;
};

/**
 * Загрузка и публикация музыки в библиотеке (этап E, ТЗ §6.9).
 *
 * Показывает только реальные поля схемы `Track`: название, исполнитель, альбом,
 * жанр, описание, обложка, волна из Web Audio и предпрослушивание файла до
 * отправки. Отдельных тегов, черновиков и уровней публичности в legacy API нет —
 * об этом сказано прямо, без фиктивных переключателей.
 */
export function UploadModal({
  open,
  onClose,
  initialFiles,
  onFilesConsumed,
}: {
  open: boolean;
  onClose: () => void;
  initialFiles?: File[] | null;
  onFilesConsumed?: () => void;
}) {
  const { reload } = useLibrary();
  const { push } = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [genre, setGenre] = useState('');
  const [album, setAlbum] = useState('');
  const [sharedDescription, setSharedDescription] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [previewProgress, setPreviewProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unpacking, setUnpacking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragDepth = useRef(0);

  const stopPreview = useCallback(() => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewKey(null);
    setPreviewProgress(0);
  }, []);

  useEffect(() => {
    if (!open) {
      stopPreview();
      setItems([]);
      setGenre('');
      setAlbum('');
      setSharedDescription('');
      setCoverFile(null);
      if (coverPreview) URL.revokeObjectURL(coverPreview);
      setCoverPreview(null);
      setBusy(false);
      setUnpacking(false);
    }
  }, [open, stopPreview]);

  useEffect(() => () => stopPreview(), [stopPreview]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy && isTopDialog(dialogRef.current)) onClose();
      trapDialogTab(event, dialogRef.current);
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, busy, onClose]);

  const togglePreview = (item: Item) => {
    if (previewKey === item.key) {
      stopPreview();
      return;
    }
    stopPreview();
    try {
      const url = URL.createObjectURL(item.file);
      const audio = new Audio(url);
      previewUrlRef.current = url;
      previewAudioRef.current = audio;
      setPreviewKey(item.key);
      audio.addEventListener('timeupdate', () => {
        const total = audio.duration || item.duration || 0;
        setPreviewProgress(total > 0 ? Math.min(1, audio.currentTime / total) : 0);
      });
      audio.addEventListener('ended', stopPreview);
      audio.addEventListener('error', stopPreview);
      audio.play().catch(stopPreview);
    } catch {
      stopPreview();
    }
  };

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const incoming = Array.from(files);
      const zips = incoming.filter(isZipFile);
      const plain = incoming.filter((file) => !isZipFile(file) && isAudioFile(file));

      const expanded: File[] = [...plain];
      const artistHints: Record<string, string> = {};
      let skipped = 0;

      if (zips.length) {
        setUnpacking(true);
        try {
          for (const zip of zips) {
            try {
              const result = await extractAudioFromZip(zip);
              expanded.push(...result.files);
              Object.assign(artistHints, result.artistHints);
              skipped += result.skipped;
              if (result.truncated) push(`Из ${zip.name} взяли первые 2000 треков`, 'error');
            } catch (error) {
              push(error instanceof Error ? error.message : `Не удалось прочитать ${zip.name}`, 'error');
            }
          }
        } finally {
          setUnpacking(false);
        }
      }

      if (!expanded.length) {
        push('Поддерживаются mp3, wav, flac, ogg, m4a — или .zip с ними', 'error');
        return;
      }
      if (skipped) push(`В архивах пропущено файлов: ${skipped}`);

      const prepared: Item[] = expanded.map((file, index) => {
        const parsed = parseName(file.name);
        const hint = artistHints[file.name];
        const title = parsed.title;
        const artist = parsed.artist === 'Unknown' && hint ? hint : parsed.artist;
        return {
          key: `${file.name}-${file.size}-${index}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          title,
          artist,
          description: '',
          duration: 0,
          peaks: null,
          status: 'decoding',
          progress: 0,
        };
      });

      setItems((prev) => [...prev, ...prepared]);

      for (const item of prepared) {
        const result = await analyze(item.file);
        setItems((prev) =>
          prev.map((entry) => (entry.key === item.key ? { ...entry, ...result, status: 'ready' } : entry))
        );
      }
    },
    [push]
  );

  useEffect(() => {
    if (!open || !initialFiles?.length) return;
    void addFiles(initialFiles);
    onFilesConsumed?.();
  }, [open, initialFiles, addFiles, onFilesConsumed]);

  const removeItem = (key: string) => {
    if (previewKey === key) stopPreview();
    setItems((prev) => prev.filter((item) => item.key !== key));
  };

  const patchItem = (key: string, patch: Partial<Item>) =>
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const startUpload = async () => {
    const ready = items.filter((item) => item.status === 'ready' || item.status === 'error');
    if (!ready.length) return;
    stopPreview();
    setBusy(true);
    let uploaded = 0;
    let duplicates = 0;
    let failed = 0;
    let coverWarnings = 0;

    for (const item of ready) {
      patchItem(item.key, { status: 'uploading', progress: 0, error: undefined });
      const description = item.description.trim() || sharedDescription.trim() || undefined;
      try {
        const created = await api.uploadTrack(
          item.file,
          {
            title: item.title.trim() || item.title,
            artist: item.artist.trim() || 'Unknown',
            album: album.trim() || undefined,
            genre: genre.trim() || undefined,
            description,
            duration: item.duration,
            peaks: item.peaks ?? undefined,
            filename: item.file.name,
            ...(IS_LOCAL_MODE ? { coverBlob: coverFile } : {}),
          } as Parameters<typeof api.uploadTrack>[1],
          (percent) => patchItem(item.key, { progress: percent })
        );

        if (coverFile && !IS_LOCAL_MODE) {
          try {
            await api.uploadCover(created.id, coverFile);
            invalidateMedia(created.id);
          } catch {
            coverWarnings += 1;
          }
        }

        patchItem(item.key, { status: 'done', progress: 100 });
        uploaded += 1;
      } catch (error) {
        if (error instanceof VisionError && error.code === 'duplicate') {
          patchItem(item.key, { status: 'duplicate', error: 'Этот файл уже есть в библиотеке' });
          duplicates += 1;
        } else {
          patchItem(item.key, {
            status: 'error',
            error: error instanceof Error ? error.message : 'Ошибка загрузки',
          });
          failed += 1;
        }
      }
    }

    setBusy(false);
    await reload();

    const parts: string[] = [];
    if (uploaded) parts.push(`загружено ${uploaded}`);
    if (duplicates) parts.push(`дубликатов ${duplicates}`);
    if (failed) parts.push(`ошибок ${failed}`);
    if (coverWarnings) parts.push(`обложка не сохранилась у ${coverWarnings}`);
    if (parts.length) push(parts.join(' · '), failed || coverWarnings ? 'info' : 'ok');

    if (uploaded && !duplicates && !failed && !coverWarnings) setTimeout(onClose, 700);
  };

  if (!open) return null;

  const totalSize = items.reduce((sum, item) => sum + item.file.size, 0);
  const counts = summarizeUploads(items);

  return (
    <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-label="Студия загрузки">
      <div className="modal__backdrop" onClick={() => !busy && onClose()} />
      <div className="modal__card modal__card--wide studio-modal">
        <header className="modal__head">
          <div>
            <p className="creator-eyebrow">Студия · публикация в библиотеке</p>
            <h2>Загрузить релиз или треки</h2>
            <p>mp3, wav, flac, ogg, m4a · папка целиком или .zip · до 500 МБ на файл</p>
          </div>
          <button type="button" className="iconbtn" aria-label="Закрыть" onClick={onClose} disabled={busy}>
            <Icon name="close" size={20} />
          </button>
        </header>

        <div
          className={`dropzone${dragging ? ' is-over' : ''}`}
          onDragEnter={(event) => {
            event.preventDefault();
            dragDepth.current += 1;
            setDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            event.preventDefault();
            dragDepth.current -= 1;
            if (dragDepth.current <= 0) setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            dragDepth.current = 0;
            setDragging(false);
            const transfer = event.dataTransfer;
            void filesFromDataTransfer(transfer).then((files) => addFiles(files));
          }}
        >
          <Icon name="upload" size={26} />
          <strong>{unpacking ? 'Распаковываем архив…' : 'Перетащите аудиофайлы, папку или .zip'}</strong>
          <span>Длительность и пики волны посчитаются в браузере до отправки</span>
          <div className="dropzone__actions">
            <button
              type="button"
              className="btn btn--small"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                inputRef.current?.click();
              }}
            >
              Выбрать файлы
            </button>
            <button
              type="button"
              className="btn btn--small"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                folderRef.current?.click();
              }}
            >
              Папка
            </button>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.opus,.aiff,.zip"
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files) void addFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <input
            ref={folderRef}
            type="file"
            multiple
            hidden
            {...({ webkitdirectory: 'true', directory: 'true' } as Record<string, string>)}
            onChange={(event) => {
              if (event.target.files) void addFiles(event.target.files);
              event.target.value = '';
            }}
          />
        </div>

        <section className="studio-release" aria-label="Общие данные релиза">
          <div className="studio-cover">
            <input
              ref={coverRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                if (coverPreview) URL.revokeObjectURL(coverPreview);
                setCoverFile(file);
                setCoverPreview(file ? URL.createObjectURL(file) : null);
                event.target.value = '';
              }}
            />
            <button
              type="button"
              className="studio-cover__box"
              disabled={busy}
              onClick={() => coverRef.current?.click()}
              aria-label={coverFile ? 'Заменить обложку релиза' : 'Выбрать обложку релиза'}
            >
              {coverPreview ? (
                <img src={coverPreview} alt="Предпросмотр обложки" />
              ) : (
                <>
                  <Icon name="disc" size={26} />
                  <span>Обложка</span>
                </>
              )}
            </button>
            {coverFile && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={busy}
                onClick={() => {
                  if (coverPreview) URL.revokeObjectURL(coverPreview);
                  setCoverFile(null);
                  setCoverPreview(null);
                }}
              >
                Убрать
              </button>
            )}
          </div>

          <div className="studio-release__fields">
            <div className="upload-meta">
              <label>
                <span>Альбом или релиз</span>
                <input
                  value={album}
                  disabled={busy}
                  maxLength={160}
                  onChange={(event) => setAlbum(event.target.value)}
                  placeholder="для всех выбранных файлов"
                />
              </label>
              <label>
                <span>Жанр</span>
                <input
                  value={genre}
                  disabled={busy}
                  maxLength={80}
                  onChange={(event) => setGenre(event.target.value)}
                  placeholder="например, Ambient"
                />
              </label>
            </div>
            <label className="field">
              <span>Описание по умолчанию</span>
              <input
                value={sharedDescription}
                disabled={busy}
                maxLength={2000}
                onChange={(event) => setSharedDescription(event.target.value)}
                placeholder="Заметка к релизу (можно переопределить у каждого трека)"
              />
            </label>
            <p className="studio-access">
              <strong>Доступ:</strong>{' '}
              {IS_LOCAL_MODE
                ? 'файлы сохраняются локально в IndexedDB этого браузера.'
                : 'приватная библиотека владельца; гостям отдельные треки и плейлисты открываются по ссылкам.'}{' '}
              Черновиков, дополнительных тегов и публичного каталога в этой версии нет.
            </p>
          </div>
        </section>

        {items.length > 0 && (
          <div className="upload-list" aria-label="Выбранные треки">
            {items.map((item) => {
              const isPreviewing = previewKey === item.key;
              return (
                <div key={item.key} className={`upload-item upload-item--${item.status}`}>
                  <div className="upload-item__top">
                    <button
                      type="button"
                      className={`iconbtn studio-preview-btn${isPreviewing ? ' is-active' : ''}`}
                      aria-label={isPreviewing ? `Остановить предпросмотр ${item.title}` : `Прослушать ${item.title}`}
                      disabled={busy || item.status === 'decoding'}
                      onClick={() => togglePreview(item)}
                    >
                      <Icon name={isPreviewing ? 'pause' : 'play'} size={15} />
                    </button>
                    <span className="upload-item__file" title={item.file.name}>
                      {item.file.name}
                    </span>
                    <span className="upload-item__size">
                      {formatBytes(item.file.size)} · {formatDuration(item.duration)}
                    </span>
                    <button
                      type="button"
                      className="iconbtn"
                      aria-label="Убрать файл"
                      disabled={busy || item.status === 'done'}
                      onClick={() => removeItem(item.key)}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>

                  {item.peaks && item.peaks.length > 0 && (
                    <div className="studio-wave" aria-hidden="true">
                      <Waveform
                        peaks={item.peaks}
                        progress={isPreviewing ? previewProgress : 0}
                        height={28}
                        compact
                        seekable={false}
                      />
                    </div>
                  )}

                  <div className="upload-item__fields">
                    <label>
                      <span>Название</span>
                      <input
                        value={item.title}
                        maxLength={300}
                        disabled={busy}
                        onChange={(event) => patchItem(item.key, { title: event.target.value })}
                      />
                    </label>
                    <label>
                      <span>Исполнитель</span>
                      <input
                        value={item.artist}
                        maxLength={120}
                        disabled={busy}
                        onChange={(event) => patchItem(item.key, { artist: event.target.value })}
                      />
                    </label>
                  </div>

                  <label className="field">
                    <span>Описание трека</span>
                    <input
                      value={item.description}
                      maxLength={2000}
                      disabled={busy}
                      placeholder={sharedDescription ? `По умолчанию: ${sharedDescription}` : 'необязательно'}
                      onChange={(event) => patchItem(item.key, { description: event.target.value })}
                    />
                  </label>

                  {item.status === 'decoding' && <div className="upload-item__hint">Анализ аудио и пиков волны…</div>}
                  {item.status === 'error' && (
                    <div className="upload-item__hint upload-item__hint--error" role="alert">
                      {item.error} — исправьте или нажмите «Опубликовать в библиотеке» для повтора
                    </div>
                  )}
                  {item.status === 'uploading' && (
                    <div className="progress">
                      <i style={{ width: `${item.progress}%` }} />
                      <span>{item.progress}%</span>
                    </div>
                  )}
                  {item.status === 'done' && (
                    <div className="upload-item__hint upload-item__hint--ok">
                      <Icon name="check" size={14} /> В библиотеке
                    </div>
                  )}
                  {item.status === 'duplicate' && (
                    <div className="upload-item__hint upload-item__hint--warn">
                      <Icon name="check" size={14} /> {item.error ?? 'Уже в библиотеке'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <footer className="modal__foot">
          <span className="modal__summary">
            {items.length ? `${items.length} файлов · ${formatBytes(totalSize)}` : 'Файлы ещё не выбраны'}
            {counts.done > 0 && ` · готово ${counts.done}`}
            {counts.duplicate > 0 && ` · дубликатов ${counts.duplicate}`}
            {counts.error > 0 && ` · ошибок ${counts.error}`}
          </span>
          <div className="modal__actions">
            {items.length > 0 && counts.done + counts.duplicate === items.length && !busy && (
              <button type="button" className="btn btn--ghost" onClick={() => setItems([])}>
                Очистить список
              </button>
            )}
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              Закрыть
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={startUpload}
              disabled={busy || counts.actionable === 0}
              aria-busy={busy}
            >
              {busy
                ? 'Загружаем…'
                : counts.error > 0 && counts.ready === 0
                  ? `Повторить (${counts.error})`
                  : `Опубликовать в библиотеке${counts.actionable > 1 ? ` (${counts.actionable})` : ''}`}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
