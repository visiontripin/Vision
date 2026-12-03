import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDuration, type SmartPlaylist, type Track } from '@vision/shared';
import { api } from '../api';
import { ShareModal } from '../components/ShareModal';
import { SmartPlaylistForm } from '../components/SmartPlaylistForm';
import { TrackList } from '../components/TrackList';
import { toRules } from '../smart-form';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Cover, Icon, useToast } from '../ui';
import { normalize, shuffleTracks, trackMatches, tracksCount } from './music';
import { EmptyState, FilterField } from './shared';

/**
 * Страница плейлиста (ТЗ §6.6): обложка, описание, счётчики, Play / Shuffle,
 * приватная ссылка, редактирование и удаление.
 *
 * Кнопки «Сохранить» (подписки) здесь нет: подписок у продукта нет, а кнопка
 * без действия была бы обманом. Плейлист приватный: его видит только владелец.
 */

/** Сколько строк показываем без поля фильтра. */
const FILTER_AFTER = 6;

const playlistHue = (name: string) => ((name.charCodeAt(0) || 0) * 37 + name.length * 11) % 360;

export function PlaylistPage({ id }: { id: string }) {
  const { playlists, reload } = useLibrary();
  const player = usePlayer();
  const { push } = useToast();
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const playlist = playlists.find((item) => item.id === id);

  const load = useCallback(() => {
    let cancelled = false;
    setTracks(null);
    setFailed(null);
    api
      .playlistTracks(id)
      .then((result) => {
        if (!cancelled) setTracks(result);
      })
      .catch((error) => {
        if (!cancelled) {
          setFailed(error instanceof Error ? error.message : 'Не удалось загрузить треки плейлиста');
          setTracks([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => load(), [load]);

  const visible = useMemo(() => {
    if (!tracks) return [];
    const needle = normalize(filter);
    if (!needle) return tracks;
    return tracks.filter((track) => trackMatches(track, needle));
  }, [tracks, filter]);

  const remove = async (track: Track) => {
    try {
      await api.removeFromPlaylist(id, track.id);
      setTracks((prev) => (prev ? prev.filter((item) => item.id !== track.id) : prev));
      await reload();
      push('Трек убран из плейлиста');
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось убрать трек', 'error');
    }
  };

  const removePlaylist = async () => {
    if (!playlist || !window.confirm(`Удалить плейлист «${playlist.name}»? Треки останутся в библиотеке.`)) return;
    try {
      await api.deletePlaylist(id);
      await reload();
      push('Плейлист удалён');
      window.location.hash = '#/playlists';
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось удалить плейлист', 'error');
    }
  };

  const startEditing = () => {
    if (!playlist) return;
    setName(playlist.name);
    setDescription(playlist.description ?? '');
    setEditing(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!playlist || !name.trim()) return;
    setBusy(true);
    try {
      await api.updatePlaylist(id, { name: name.trim(), description: description.trim() });
      await reload();
      setEditing(false);
      push('Плейлист обновлён');
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось сохранить плейлист', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!playlist) {
    return (
      <section className="page">
        <EmptyState
          icon="disc"
          title="Плейлист не найден"
          action={
            <a className="btn" href="#/playlists">
              Ко всем плейлистам
            </a>
          }
        >
          Возможно, он был удалён.
        </EmptyState>
      </section>
    );
  }

  const hue = playlistHue(playlist.name);
  const cover = tracks?.find((track) => track.cover) ?? null;

  return (
    <section className="page">
      <header className="playlist-hero">
        <div
          className="playlist-hero__art"
          style={{ background: `linear-gradient(140deg, hsl(${hue} 72% 40%), hsl(${(hue + 70) % 360} 60% 16%))` }}
        >
          {cover ? <Cover track={cover} /> : <Icon name="disc" size={64} />}
        </div>
        <div className="playlist-hero__body page__head--playlist">
          <a className="backlink" href="#/playlists">
            ← Плейлисты
          </a>
          <h1>{playlist.name}</h1>
          {playlist.description && <p className="playlist-hero__desc">{playlist.description}</p>}
          <p className="playlist-hero__meta">
            Ваш плейлист · {tracksCount(playlist.trackCount)} · {formatDuration(playlist.duration)}
          </p>
          <div className="page__tools">
            <button
              type="button"
              className="btn btn--primary"
              disabled={!visible.length}
              onClick={() => player.playQueue(visible, 0)}
            >
              <Icon name="play" size={16} />
              Слушать
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={visible.length < 2}
              onClick={() => player.playQueue(shuffleTracks(visible, Date.now()), 0)}
            >
              <Icon name="shuffle" size={16} />
              Перемешать
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setShareOpen(true)}>
              <Icon name="share" size={16} />
              Ссылка
            </button>
            <button type="button" className="btn btn--ghost" onClick={startEditing}>
              <Icon name="settings" size={16} />
              Изменить
            </button>
            <button type="button" className="btn btn--ghost" onClick={removePlaylist}>
              <Icon name="trash" size={16} />
              Удалить
            </button>
          </div>
        </div>
      </header>

      {editing && (
        <form className="playlist-edit" onSubmit={save}>
          <label className="field">
            Название
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required />
          </label>
          <label className="field">
            Описание
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Необязательно"
            />
          </label>
          <div className="playlist-edit__actions">
            <button type="submit" className="btn btn--primary" disabled={busy || !name.trim()} aria-busy={busy}>
              Сохранить
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setEditing(false)}>
              Отмена
            </button>
          </div>
        </form>
      )}

      {failed ? (
        <EmptyState
          icon="alert"
          title="Треки плейлиста не загрузились"
          action={
            <button type="button" className="btn btn--primary" onClick={load}>
              Повторить
            </button>
          }
        >
          {failed}
        </EmptyState>
      ) : tracks === null ? (
        <div className="skeleton-list">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      ) : (
        <>
          {tracks.length > FILTER_AFTER && (
            <FilterField
              value={filter}
              onChange={setFilter}
              label="Фильтр по плейлисту"
              placeholder="Фильтр по плейлисту"
            />
          )}
          <TrackList
            tracks={visible}
            onPlay={(track) => player.play(track, visible)}
            onRemove={remove}
            emptyTitle={filter ? 'В плейлисте нет таких треков' : 'В плейлисте пусто'}
            emptyHint={
              filter
                ? 'Сбросьте фильтр, чтобы увидеть весь плейлист.'
                : 'Откройте библиотеку и добавьте треки через меню «⋯» рядом с треком.'
            }
          />
        </>
      )}

      {shareOpen && (
        <ShareModal
          target={{
            kind: 'playlist',
            id: playlist.id,
            name: playlist.name,
            cover: visible[0] ?? null,
          }}
          onClose={() => setShareOpen(false)}
        />
      )}
    </section>
  );
}

/**
 * Умный плейлист (C7): тот же список, что у обычного, но состав вычисляет
 * сервер. Правила можно поправить на месте — иначе «умный» превращался бы в
 * «одноразовый мастер».
 */
export function SmartPlaylistPage({ id }: { id: string }) {
  const player = usePlayer();
  const { push } = useToast();
  const [playlist, setPlaylist] = useState<SmartPlaylist | null>(null);
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    try {
      const [meta, list] = await Promise.all([api.smartPlaylist(id), api.smartPlaylistTracks(id)]);
      setPlaylist(meta);
      setTracks(list);
    } catch (error) {
      setFailed(error instanceof Error ? error.message : 'Не удалось открыть плейлист');
      setTracks([]);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    if (!tracks) return [];
    const needle = normalize(filter);
    if (!needle) return tracks;
    return tracks.filter((track) => trackMatches(track, needle));
  }, [tracks, filter]);

  const save = async (draft: Parameters<typeof toRules>[0] & { name: string }) => {
    setBusy(true);
    setFormError(null);
    try {
      const updated = await api.updateSmartPlaylist(id, { name: draft.name, rules: toRules(draft) });
      setPlaylist(updated);
      setTracks(await api.smartPlaylistTracks(id));
      setEditing(false);
      push('Правила обновлены');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Не удалось сохранить правила');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!playlist || !window.confirm(`Удалить «${playlist.name}»? Треки останутся в библиотеке.`)) return;
    try {
      await api.deleteSmartPlaylist(id);
      push('Умный плейлист удалён');
      window.location.hash = '#/playlists';
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось удалить', 'error');
    }
  };

  if (failed) {
    return (
      <section className="page">
        <EmptyState
          icon="alert"
          title="Плейлист не открылся"
          action={
            <a className="btn" href="#/playlists">
              Ко всем плейлистам
            </a>
          }
        >
          {failed}
        </EmptyState>
      </section>
    );
  }

  if (!playlist) {
    return (
      <section className="page">
        <div className="skeleton-list">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      </section>
    );
  }

  const initialDraft = {
    name: playlist.name,
    match: playlist.rules?.match ?? ('all' as const),
    sort: playlist.rules?.sort ?? ('recent' as const),
    limit: playlist.rules?.limit ?? 40,
    rules: (playlist.rules?.rules ?? []).map((rule) => ({
      field: rule.field,
      op: rule.op,
      value: rule.value === undefined || rule.value === null ? '' : String(rule.value),
    })),
  };

  return (
    <section className="page">
      <header className="page__head page__head--playlist">
        <div>
          <a className="backlink" href="#/playlists">
            ← Плейлисты
          </a>
          <h1>{playlist.name}</h1>
          <p>
            {tracksCount(playlist.trackCount)} по правилам · {playlist.summary}
          </p>
        </div>
        <div className="page__tools">
          <button
            type="button"
            className="btn btn--primary"
            disabled={!visible.length}
            onClick={() => player.playQueue(visible, 0)}
          >
            <Icon name="play" size={16} />
            Слушать
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={visible.length < 2}
            onClick={() => player.playQueue(shuffleTracks(visible, Date.now()), 0)}
          >
            <Icon name="shuffle" size={16} />
            Перемешать
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => setEditing((prev) => !prev)}>
            <Icon name="settings" size={16} />
            {editing ? 'Свернуть' : 'Правила'}
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => void remove()}>
            <Icon name="trash" size={16} />
            Удалить
          </button>
        </div>
      </header>

      {editing && (
        <SmartPlaylistForm
          title="Правила подборки"
          submitLabel="Сохранить"
          initial={initialDraft}
          busy={busy}
          error={formError}
          onSubmit={(draft) => void save(draft)}
          onCancel={() => setEditing(false)}
        />
      )}

      {tracks === null ? (
        <div className="skeleton-list">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      ) : (
        <>
          {tracks.length > FILTER_AFTER && (
            <FilterField
              value={filter}
              onChange={setFilter}
              label="Фильтр по плейлисту"
              placeholder="Фильтр по плейлисту"
            />
          )}
          <TrackList
            tracks={visible}
            onPlay={(track) => player.play(track, visible)}
            emptyTitle={filter ? 'В подборке нет таких треков' : 'Под правила пока ничего не подходит'}
            emptyHint={
              filter
                ? 'Сбросьте фильтр, чтобы увидеть всю подборку.'
                : 'Правила можно ослабить: уберите условие или уменьшите число дней.'
            }
          />
        </>
      )}
    </section>
  );
}
