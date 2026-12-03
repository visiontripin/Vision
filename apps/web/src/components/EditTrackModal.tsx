import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Track } from '@vision/shared';
import { api } from '../api';
import { invalidateMedia } from '../media';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Icon, useToast } from '../ui';

export function EditTrackModal({
  track,
  onClose,
}: {
  track: Track | null;
  onClose: () => void;
}) {
  const { patchTrack } = useLibrary();
  const { replaceTrack } = usePlayer();
  const { push } = useToast();

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [genre, setGenre] = useState('');
  const [coverFile, setCoverFile] = useState<File | null | undefined>(undefined);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const coverRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!track) return;
    setTitle(track.title);
    setArtist(track.artist);
    setAlbum(track.album ?? '');
    setGenre(track.genre ?? '');
    setCoverFile(undefined);
    setCoverPreview(null);
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [track, saving, onClose]);

  if (!track) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      push('Название трека не может быть пустым', 'error');
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateTrack(track.id, {
        title: title.trim(),
        artist: artist.trim() || 'Unknown',
        album: album.trim() || null,
        genre: genre.trim() || null,
        ...(coverFile !== undefined ? { coverBlob: coverFile } : {}),
      } as Parameters<typeof api.updateTrack>[1]);

      if (coverFile !== undefined) {
        invalidateMedia(track.id);
      }
      patchTrack(track.id, updated);
      replaceTrack(updated);
      push('Трек обновлён', 'ok');
      onClose();
    } catch (err) {
      push(err instanceof Error ? err.message : 'Не удалось сохранить изменения', 'error');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="modal__backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form className="modal" onSubmit={(e) => void save(e)} role="dialog" aria-modal="true" aria-label="Редактировать трек">
        <header className="modal__head">
          <h2>Редактировать трек</h2>
          <button type="button" className="iconbtn" aria-label="Закрыть" onClick={onClose} disabled={saving}>
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span>Название</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </label>
          <label className="field">
            <span>Исполнитель</span>
            <input value={artist} onChange={(e) => setArtist(e.target.value)} />
          </label>
          <label className="field">
            <span>Альбом</span>
            <input value={album} onChange={(e) => setAlbum(e.target.value)} placeholder="необязательно" />
          </label>
          <label className="field">
            <span>Жанр</span>
            <input value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="например, Neurofunk" />
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 4 }}>
            <input
              ref={coverRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                if (coverPreview) URL.revokeObjectURL(coverPreview);
                setCoverFile(file);
                setCoverPreview(file ? URL.createObjectURL(file) : null);
                e.target.value = '';
              }}
            />
            {coverPreview && (
              <img
                src={coverPreview}
                alt="Новая обложка"
                style={{ width: 48, height: 48, borderRadius: 8, objectFit: 'cover' }}
              />
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn--ghost" onClick={() => coverRef.current?.click()} disabled={saving}>
                {track.cover || coverFile ? 'Заменить обложку' : 'Добавить обложку'}
              </button>
              {(track.cover || coverFile) && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={saving}
                  onClick={() => {
                    if (coverPreview) URL.revokeObjectURL(coverPreview);
                    setCoverFile(null);
                    setCoverPreview(null);
                  }}
                >
                  Убрать обложку
                </button>
              )}
            </div>
          </div>
        </div>

        <footer className="modal__foot">
          <div />
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
              Отмена
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving} aria-busy={saving}>
              {saving ? 'Сохранение…' : 'Сохранить'}
            </button>
          </div>
        </footer>
      </form>
    </div>,
    document.body
  );
}
