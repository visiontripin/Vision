import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatDuration, type HistoryEntry, type Playlist, type SmartPlaylist, type Track } from '@vision/shared';
import { api, IS_LOCAL_MODE } from '../api';
import { ensureMedia } from '../media';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Cover, Icon } from '../ui';
import { artistHref, filterTracks, SORTS, tracksCount, type AlbumGroup, type ArtistGroup, type SortValue } from './music';

/**
 * Общие детали разделов слушателя (этап D): фильтры, серверный поиск, история
 * прослушиваний, плитки треков, артистов и альбомов. Страницы собираются из
 * этого, как из конструктора, — поэтому `pages.tsx` больше не растёт.
 */

/* ---------------------------------- фильтры -------------------------------- */

export { SORTS };
export type { SortValue };

export function useFilteredTracks(tracks: Track[], search: string, genre: string | null, sort: SortValue) {
  return useMemo(() => filterTracks(tracks, search, genre, sort), [tracks, search, genre, sort]);
}

export type ServerSearch = {
  /** Что вернул сервер; `null` — он не искал (локальный режим, короткий запрос, ошибка). */
  result: { items: Track[]; total: number } | null;
  loading: boolean;
  failed: boolean;
};

/**
 * Поиск на сервере (FTS5) — используется, когда запрос осмысленный и мы не в
 * локальном режиме. Локальная фильтрация остаётся фолбэком: в IndexedDB-режиме
 * сервера нет вовсе, а при ошибке сети показываем то, что уже загружено.
 */
export function useServerSearch(search: string, sort: SortValue): ServerSearch {
  const [state, setState] = useState<ServerSearch>({ result: null, loading: false, failed: false });
  const query = search.trim();

  useEffect(() => {
    if (IS_LOCAL_MODE || query.length < 2) {
      setState({ result: null, loading: false, failed: false });
      return;
    }
    let alive = true;
    setState((prev) => ({ ...prev, loading: true, failed: false }));
    const timer = window.setTimeout(() => {
      api
        .tracksPage({ q: query, sort: sort === 'recent' ? 'recent' : sort, limit: 100 })
        .then((page) => {
          if (alive) setState({ result: page, loading: false, failed: false });
        })
        .catch(() => {
          if (alive) setState({ result: null, loading: false, failed: true });
        });
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, sort]);

  return state;
}

/* ---------------------------------- история -------------------------------- */

/**
 * История прослушиваний. `entries === null` — ещё грузится; в локальном режиме
 * истории нет вовсе (её ведёт сервер), и это не ошибка.
 */
export function useHistory(limit = 12) {
  const player = usePlayer();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(IS_LOCAL_MODE ? [] : null);

  useEffect(() => {
    if (IS_LOCAL_MODE) return;
    let alive = true;
    api
      .history(limit)
      .then((list) => {
        if (alive) setEntries(list);
      })
      .catch(() => {
        if (alive) setEntries([]);
      });
    return () => {
      alive = false;
    };
  }, [limit, player.current?.id]);

  const clear = useCallback(() => {
    setEntries([]);
    void api.clearHistory().catch(() => {});
  }, []);

  return { entries, clear };
}

/** Блок «Продолжить слушать»: последние прослушивания с позицией. */
export function ContinueListening() {
  const { tracks } = useLibrary();
  const player = usePlayer();
  const { entries, clear } = useHistory(12);
  const items = (entries ?? []).filter((entry) => !entry.completed && entry.position > 3);

  if (!items.length) return null;

  const list = items
    .map((entry) => tracks.find((track) => track.id === entry.track.id))
    .filter((track): track is Track => Boolean(track));

  return (
    <section className="continue" aria-labelledby="continue-title">
      <div className="continue__head">
        <h2 id="continue-title">Продолжить слушать</h2>
        <button type="button" className="btn btn--ghost btn--small" onClick={clear}>
          Очистить
        </button>
      </div>
      <div className="continue__row">
        {items.map((entry) => {
          const track = tracks.find((item) => item.id === entry.track.id);
          if (!track) return null;
          const percent = entry.duration ? Math.min(100, (entry.position / entry.duration) * 100) : 0;
          return (
            <button
              key={entry.track.id}
              type="button"
              className="continue-card"
              onClick={() => player.playAt(track, list, entry.position)}
            >
              <Cover track={track} size={64} />
              <span className="continue-card__body">
                <strong>{track.title}</strong>
                <span className="muted">{track.artist}</span>
                <span className="continue-card__bar" aria-hidden="true">
                  <i style={{ width: `${percent}%` }} />
                </span>
                <span className="continue-card__time">
                  {formatDuration(entry.position)} / {formatDuration(entry.duration || track.duration)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------------------------------- плитки --------------------------------- */

/** Обложки плиток запрашиваем одной пачкой, а не по одной на карточку. */
function useCovers(tracks: Track[]) {
  const ids = useMemo(
    () =>
      tracks
        .filter((track) => track.cover)
        .map((track) => track.id)
        .join(','),
    [tracks]
  );
  useEffect(() => {
    if (ids) void ensureMedia(ids.split(','));
  }, [ids]);
}

export function TrackTiles({ tracks, onPlay }: { tracks: Track[]; onPlay: (track: Track) => void }) {
  useCovers(tracks);
  return (
    <div className="tiles">
      {tracks.map((track) => (
        <button
          key={track.id}
          type="button"
          className="tile"
          onClick={() => onPlay(track)}
          aria-label={`Слушать: ${track.title} — ${track.artist}`}
        >
          <span className="tile__art">
            <Cover track={track} />
            <span className="tile__play" aria-hidden="true">
              <Icon name="play" size={18} />
            </span>
          </span>
          <span className="tile__title">{track.title}</span>
          <span className="tile__sub">{track.artist}</span>
        </button>
      ))}
    </div>
  );
}

export function ArtistTiles({ artists }: { artists: ArtistGroup[] }) {
  useCovers(artists.map((artist) => artist.cover));
  return (
    <div className="tiles tiles--artists">
      {artists.map((artist) => (
        <a key={artist.name} className="tile tile--artist" href={artistHref(artist.name)}>
          <span className="tile__art tile__art--round">
            <Cover track={artist.cover} />
          </span>
          <span className="tile__title">{artist.name}</span>
          <span className="tile__sub">{tracksCount(artist.tracks.length)}</span>
        </a>
      ))}
    </div>
  );
}

export function AlbumTiles({ albums, onPlay }: { albums: AlbumGroup[]; onPlay: (album: AlbumGroup) => void }) {
  useCovers(albums.map((album) => album.cover));
  return (
    <div className="tiles">
      {albums.map((album) => (
        <button
          key={album.key}
          type="button"
          className="tile"
          onClick={() => onPlay(album)}
          aria-label={`Слушать альбом «${album.album}», ${album.artist}`}
        >
          <span className="tile__art">
            <Cover track={album.cover} />
            <span className="tile__play" aria-hidden="true">
              <Icon name="play" size={18} />
            </span>
          </span>
          <span className="tile__title">{album.album}</span>
          <span className="tile__sub">
            {album.artist} · {tracksCount(album.tracks.length)}
          </span>
        </button>
      ))}
    </div>
  );
}

/* --------------------------------- плейлисты -------------------------------- */

export function PlaylistCard({ playlist }: { playlist: Playlist }) {
  const hue = ((playlist.name.charCodeAt(0) || 0) * 37 + playlist.name.length * 11) % 360;
  return (
    <a className="playlist-card" href={`#/playlists/${playlist.id}`}>
      <div
        className="playlist-card__art"
        style={{ background: `linear-gradient(140deg, hsl(${hue} 72% 40%), hsl(${(hue + 70) % 360} 60% 16%))` }}
      >
        <Icon name="disc" size={30} />
      </div>
      <div className="playlist-card__meta">
        <strong>{playlist.name}</strong>
        <span>
          {playlist.trackCount} треков · {formatDuration(playlist.duration)}
        </span>
        {playlist.description && <em className="playlist-card__rules">{playlist.description}</em>}
      </div>
    </a>
  );
}

export function SmartPlaylistCard({ playlist }: { playlist: SmartPlaylist }) {
  const hue = ((playlist.name.charCodeAt(0) || 0) * 41 + playlist.name.length * 13) % 360;
  return (
    <a className="playlist-card playlist-card--smart" href={`#/smart/${playlist.id}`}>
      <div
        className="playlist-card__art"
        style={{ background: `linear-gradient(140deg, hsl(${hue} 70% 38%), hsl(${(hue + 150) % 360} 55% 14%))` }}
      >
        <Icon name="search" size={28} />
      </div>
      <div className="playlist-card__meta">
        <strong>{playlist.name}</strong>
        <span>{playlist.trackCount} треков · по правилам</span>
        {playlist.summary && <em className="playlist-card__rules">{playlist.summary}</em>}
      </div>
    </a>
  );
}

/* ------------------------------ мелкие детали ------------------------------- */

export function SectionHead({
  title,
  hint,
  href,
  linkLabel = 'Все',
  action,
}: {
  title: string;
  hint?: string;
  href?: string;
  linkLabel?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section__head">
      <div>
        <h2>{title}</h2>
        {hint && <p>{hint}</p>}
      </div>
      {href && (
        <a className="section__link" href={href}>
          {linkLabel}
          <Icon name="next" size={14} />
        </a>
      )}
      {action}
    </div>
  );
}

/** Честное «этого пока нет» — без кнопок, которые ничего не делают. */
export function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <p className="note">
      <strong>{title}.</strong> {children}
    </p>
  );
}

export function EmptyState({
  icon = 'music',
  title,
  children,
  action,
}: {
  icon?: string;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty__icon">
        <Icon name={icon} size={34} />
      </div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Поле фильтра внутри коллекции: библиотека, плейлист. Глобальный поиск — в шапке. */
export function FilterField({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
}) {
  return (
    <div className="filter">
      <Icon name="search" size={16} />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
      />
      {value && (
        <button type="button" className="iconbtn" aria-label="Очистить фильтр" onClick={() => onChange('')}>
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}

export function SkeletonTiles({ count = 6 }: { count?: number }) {
  return (
    <div className="tiles" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="skeleton-tile" />
      ))}
    </div>
  );
}
