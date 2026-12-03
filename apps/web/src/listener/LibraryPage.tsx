import { useEffect, useMemo, useState } from 'react';
import { formatDuration } from '@vision/shared';
import { TrackList } from '../components/TrackList';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Icon } from '../ui';
import { groupAlbums, groupArtists, normalize, trackMatches, type SortValue } from './music';
import {
  AlbumTiles,
  ArtistTiles,
  ContinueListening,
  EmptyState,
  FilterField,
  Note,
  PlaylistCard,
  SkeletonTiles,
  SORTS,
  useFilteredTracks,
  useServerSearch,
} from './shared';

/**
 * Библиотека (ТЗ §6.3): треки, альбомы, артисты и плейлисты в одном месте.
 *
 * Альбомы и артисты — не сущности продукта, а группировка по строкам `album` и
 * `artist` (этап A, AUDIT §8). Поиск внутри коллекции — свой: глобальный поиск
 * живёт в шапке и ведёт на страницу результатов.
 */

const TABS = [
  { id: 'tracks', label: 'Треки' },
  { id: 'albums', label: 'Альбомы' },
  { id: 'artists', label: 'Артисты' },
  { id: 'playlists', label: 'Плейлисты' },
] as const;

type Tab = (typeof TABS)[number]['id'];

const isTab = (value: string | null | undefined): value is Tab => TABS.some((tab) => tab.id === value);

export function LibraryPage({
  onUpload,
  genre: genreParam,
  tab: tabParam,
}: {
  onUpload: () => void;
  genre?: string | null;
  tab?: string | null;
}) {
  const { tracks, playlists, stats, loading } = useLibrary();
  const player = usePlayer();
  const [tab, setTab] = useState<Tab>(isTab(tabParam) ? tabParam : 'tracks');
  const [genre, setGenre] = useState<string | null>(genreParam ?? null);
  const [sort, setSort] = useState<SortValue>('recent');
  const [search, setSearch] = useState('');

  /* ссылка с обзора: `#/library?genre=Ambient` или `#/library?tab=artists` */
  useEffect(() => {
    setGenre(genreParam ?? null);
  }, [genreParam]);
  useEffect(() => {
    if (isTab(tabParam)) setTab(tabParam);
  }, [tabParam]);

  const localFiltered = useFilteredTracks(tracks, search, genre, sort);
  const remote = useServerSearch(search, sort);
  const filtered = remote.result && !genre ? remote.result.items : localFiltered;
  const searching = Boolean(remote.result && !genre);

  const scoped = useMemo(() => {
    const needle = normalize(search);
    return tracks.filter((track) => (!genre || track.genre === genre) && trackMatches(track, needle));
  }, [tracks, genre, search]);
  const albums = useMemo(() => groupAlbums(scoped), [scoped]);
  const artists = useMemo(() => groupArtists(scoped), [scoped]);
  const counts = useMemo(
    () => ({
      tracks: tracks.length,
      albums: groupAlbums(tracks).length,
      artists: groupArtists(tracks).length,
      playlists: playlists.length,
    }),
    [tracks, playlists]
  );

  const genres = stats?.genres ?? [];

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1>Библиотека</h1>
          <p>
            {searching ? `Найдено: ${remote.result?.total ?? 0}` : `${tracks.length} треков`} ·{' '}
            {formatDuration(stats?.duration ?? 0)} звучания
          </p>
        </div>
        <div className="page__tools">
          {tab === 'tracks' && (
            <select
              className="select"
              value={sort}
              onChange={(event) => setSort(event.target.value as SortValue)}
              aria-label="Сортировка"
            >
              {SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="btn btn--primary" onClick={onUpload}>
            <Icon name="upload" size={16} />
            Загрузить
          </button>
        </div>
      </header>

      <div className="chips" role="group" aria-label="Разделы библиотеки">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`chip${tab === item.id ? ' is-active' : ''}`}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            <span>{counts[item.id]}</span>
          </button>
        ))}
      </div>

      {tab === 'tracks' && (
        <>
          <FilterField
            value={search}
            onChange={setSearch}
            label="Поиск в библиотеке"
            placeholder="Поиск в библиотеке"
          />

          {genres.length > 0 && (
            <div className="chips" role="group" aria-label="Фильтр по жанру">
              <button
                type="button"
                className={`chip${genre === null ? ' is-active' : ''}`}
                onClick={() => setGenre(null)}
              >
                Все жанры
              </button>
              {genres.slice(0, 10).map((item) => (
                <button
                  key={item.genre}
                  type="button"
                  className={`chip${genre === item.genre ? ' is-active' : ''}`}
                  onClick={() => setGenre(genre === item.genre ? null : item.genre)}
                >
                  {item.genre}
                  <span>{item.count}</span>
                </button>
              ))}
            </div>
          )}

          {remote.failed && (
            <Note title="Серверный поиск недоступен">Показаны результаты по загруженной библиотеке.</Note>
          )}

          {!search && !genre && <ContinueListening />}

          {loading ? (
            <div className="skeleton-list">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="skeleton-row" />
              ))}
            </div>
          ) : (
            <TrackList
              tracks={filtered}
              onPlay={(track) => player.play(track, filtered)}
              emptyTitle={search ? 'Ничего не найдено' : 'Библиотека пуста'}
              emptyHint={
                search
                  ? 'Попробуйте другой запрос или сбросьте фильтр по жанру.'
                  : 'Загрузите первый трек — перетащите файл в окно загрузки, волна и плеер появятся сразу.'
              }
              emptyAction={search ? undefined : { label: 'Загрузить трек', onClick: onUpload }}
            />
          )}
        </>
      )}

      {tab === 'albums' &&
        (loading ? (
          <SkeletonTiles />
        ) : albums.length ? (
          <AlbumTiles albums={albums} onPlay={(album) => player.playQueue(album.tracks, 0)} />
        ) : (
          <EmptyState icon="disc" title="Альбомов пока нет">
            Укажите альбом при загрузке или в редактировании трека — он появится здесь.
          </EmptyState>
        ))}

      {tab === 'artists' &&
        (loading ? (
          <SkeletonTiles />
        ) : artists.length ? (
          <ArtistTiles artists={artists} />
        ) : (
          <EmptyState icon="music" title="Артистов пока нет">
            Артист берётся из поля «артист» каждого трека — загрузите музыку, и список соберётся сам.
          </EmptyState>
        ))}

      {tab === 'playlists' &&
        (playlists.length ? (
          <>
            <div className="playlist-grid">
              {playlists.map((playlist) => (
                <PlaylistCard key={playlist.id} playlist={playlist} />
              ))}
            </div>
            <a className="btn btn--ghost btn--small library__more" href="#/playlists">
              Управлять плейлистами
            </a>
          </>
        ) : (
          <EmptyState
            icon="disc"
            title="Плейлистов пока нет"
            action={
              <a className="btn btn--primary" href="#/playlists">
                Создать плейлист
              </a>
            }
          >
            Соберите подборку под настроение или добавьте трек через меню «⋯».
          </EmptyState>
        ))}
    </section>
  );
}
