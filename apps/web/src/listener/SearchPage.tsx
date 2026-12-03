import { useEffect, useMemo, useState } from 'react';
import type { SmartPlaylist } from '@vision/shared';
import { api, IS_LOCAL_MODE } from '../api';
import { TrackList } from '../components/TrackList';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { matchesPlaylist, normalize, searchLibrary, sortTracks } from './music';
import {
  AlbumTiles,
  ArtistTiles,
  EmptyState,
  Note,
  PlaylistCard,
  SectionHead,
  SkeletonTiles,
  SmartPlaylistCard,
  TrackTiles,
  useServerSearch,
} from './shared';

/**
 * Поиск (ТЗ §6.8): треки, артисты, альбомы и плейлисты по одному запросу.
 *
 * Запрос приходит из шапки — это глобальный поиск. Треки ищет сервер (FTS5),
 * если он есть; остальное группируется по библиотеке. История запросов и
 * подсказки хранятся в браузере: это личные данные, а не продуктовая сущность.
 */

const HISTORY_KEY = 'vision.search';
const HISTORY_LIMIT = 8;
const GROUP_LIMIT = 5;
const POPULAR_LIMIT = 6;

const TABS = [
  { id: 'all', label: 'Всё' },
  { id: 'tracks', label: 'Треки' },
  { id: 'artists', label: 'Артисты' },
  { id: 'albums', label: 'Альбомы' },
  { id: 'playlists', label: 'Плейлисты' },
] as const;

type Tab = (typeof TABS)[number]['id'];

function readHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string').slice(0, HISTORY_LIMIT)
      : [];
  } catch {
    /* приватный режим или испорченная запись */
    return [];
  }
}

function writeHistory(items: string[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
  } catch {
    /* приватный режим: история живёт до закрытия вкладки */
  }
}

export function SearchPage({ query, onQuery }: { query: string; onQuery: (value: string) => void }) {
  const { tracks, playlists, stats, loading } = useLibrary();
  const player = usePlayer();
  const [tab, setTab] = useState<Tab>('all');
  const [smart, setSmart] = useState<SmartPlaylist[]>([]);
  const [history, setHistory] = useState<string[]>(readHistory);
  const remote = useServerSearch(query, 'recent');
  const trimmed = query.trim();

  useEffect(() => {
    if (IS_LOCAL_MODE) return;
    let alive = true;
    api
      .smartPlaylists()
      .then((items) => {
        if (alive) setSmart(items);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  /* Запрос «осел» — записываем в историю. Короткие и пустые не нужны. */
  useEffect(() => {
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      setHistory((prev) => {
        const next = [trimmed, ...prev.filter((item) => normalize(item) !== normalize(trimmed))].slice(
          0,
          HISTORY_LIMIT
        );
        writeHistory(next);
        return next;
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [trimmed]);

  const local = useMemo(() => searchLibrary(tracks, trimmed), [tracks, trimmed]);
  const trackResults = remote.result ? remote.result.items : local.tracks;
  const { artists, albums } = local;
  const playlistResults = useMemo(
    () => [
      ...playlists.filter((playlist) => matchesPlaylist(playlist, trimmed)),
      ...smart.filter((playlist) => matchesPlaylist(playlist, trimmed)),
    ],
    [playlists, smart, trimmed]
  );
  const popular = useMemo(() => sortTracks(tracks, 'plays').slice(0, POPULAR_LIMIT), [tracks]);
  const genres = stats?.genres ?? [];
  const counts: Record<Tab, number> = {
    all: trackResults.length + artists.length + albums.length + playlistResults.length,
    tracks: trackResults.length,
    artists: artists.length,
    albums: albums.length,
    playlists: playlistResults.length,
  };
  /* Пока сервер ищет, показываем то, что уже нашли в библиотеке: скелетон — только когда нет ничего. */
  const searching = loading || (remote.loading && counts.all === 0);
  const show = (group: Tab) => tab === 'all' || tab === group;
  const cut = <T,>(items: T[]) => (tab === 'all' ? items.slice(0, GROUP_LIMIT) : items);

  const clearHistory = () => {
    setHistory([]);
    writeHistory([]);
  };

  return (
    <section className="page search">
      <header className="page__head">
        <div>
          <h1>Поиск</h1>
          <p role="status" aria-live="polite">
            {trimmed
              ? `По запросу «${trimmed}»: треков — ${counts.tracks}, артистов — ${counts.artists}, альбомов — ${counts.albums}, плейлистов — ${counts.playlists}`
              : 'Найдите трек, артиста, альбом или плейлист'}
          </p>
        </div>
        {trimmed && (
          <button type="button" className="btn btn--ghost btn--small" onClick={() => onQuery('')}>
            Очистить запрос
          </button>
        )}
      </header>

      {!trimmed ? (
        <>
          {history.length > 0 && (
            <section className="section">
              <SectionHead
                title="Недавние запросы"
                action={
                  <button type="button" className="btn btn--ghost btn--small" onClick={clearHistory}>
                    Очистить историю
                  </button>
                }
              />
              <div className="chips" role="group" aria-label="Недавние запросы">
                {history.map((item) => (
                  <button key={item} type="button" className="chip" onClick={() => onQuery(item)}>
                    {item}
                  </button>
                ))}
              </div>
            </section>
          )}

          {genres.length > 0 && (
            <section className="section">
              <SectionHead title="Жанры" hint="Нажмите, чтобы найти треки этого жанра" />
              <div className="chips" role="group" aria-label="Жанры">
                {genres.slice(0, 12).map((item) => (
                  <button key={item.genre} type="button" className="chip" onClick={() => onQuery(item.genre)}>
                    {item.genre}
                    <span>{item.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {loading ? (
            <SkeletonTiles />
          ) : (
            popular.length > 0 && (
              <section className="section">
                <SectionHead title="Часто слушают" hint="Больше всего прослушиваний в вашей библиотеке" />
                <TrackTiles tracks={popular} onPlay={(track) => player.play(track, popular)} />
              </section>
            )
          )}

          {!loading && !tracks.length && (
            <EmptyState icon="search" title="Искать пока нечего">
              Библиотека пуста — загрузите треки, и поиск заработает.
            </EmptyState>
          )}
        </>
      ) : (
        <>
          <div className="chips" role="group" aria-label="Фильтр результатов">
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

          {remote.failed && (
            <Note title="Серверный поиск недоступен">Показаны результаты по загруженной библиотеке.</Note>
          )}

          {searching ? (
            <div className="skeleton-list" aria-busy="true">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="skeleton-row" />
              ))}
            </div>
          ) : counts.all === 0 ? (
            <EmptyState
              icon="search"
              title="Ничего не нашлось"
              action={
                <button type="button" className="btn btn--primary" onClick={() => onQuery('')}>
                  Очистить запрос
                </button>
              }
            >
              Попробуйте другое слово, часть названия или жанр.
            </EmptyState>
          ) : (
            <>
              {show('tracks') && trackResults.length > 0 && (
                <section className="section" aria-busy={remote.loading}>
                  <SectionHead
                    title="Треки"
                    hint={
                      remote.loading
                        ? 'Ищем на сервере…'
                        : tab === 'all' && trackResults.length > GROUP_LIMIT
                          ? `Показаны первые ${GROUP_LIMIT} из ${trackResults.length}`
                          : undefined
                    }
                    action={
                      tab === 'all' && trackResults.length > GROUP_LIMIT ? (
                        <button type="button" className="btn btn--ghost btn--small" onClick={() => setTab('tracks')}>
                          Все треки
                        </button>
                      ) : undefined
                    }
                  />
                  <TrackList
                    tracks={cut(trackResults)}
                    onPlay={(track) => player.play(track, trackResults)}
                    emptyTitle="Треков не найдено"
                    emptyHint="Попробуйте другое слово."
                  />
                </section>
              )}

              {show('artists') && artists.length > 0 && (
                <section className="section">
                  <SectionHead
                    title="Артисты"
                    hint={
                      tab === 'all' && artists.length > GROUP_LIMIT
                        ? `Показаны первые ${GROUP_LIMIT} из ${artists.length}`
                        : undefined
                    }
                    action={
                      tab === 'all' && artists.length > GROUP_LIMIT ? (
                        <button type="button" className="btn btn--ghost btn--small" onClick={() => setTab('artists')}>
                          Все артисты
                        </button>
                      ) : undefined
                    }
                  />
                  <ArtistTiles artists={cut(artists)} />
                </section>
              )}

              {show('albums') && albums.length > 0 && (
                <section className="section">
                  <SectionHead
                    title="Альбомы"
                    hint={
                      tab === 'all' && albums.length > GROUP_LIMIT
                        ? `Показаны первые ${GROUP_LIMIT} из ${albums.length}`
                        : undefined
                    }
                    action={
                      tab === 'all' && albums.length > GROUP_LIMIT ? (
                        <button type="button" className="btn btn--ghost btn--small" onClick={() => setTab('albums')}>
                          Все альбомы
                        </button>
                      ) : undefined
                    }
                  />
                  <AlbumTiles albums={cut(albums)} onPlay={(album) => player.playQueue(album.tracks, 0)} />
                </section>
              )}

              {show('playlists') && playlistResults.length > 0 && (
                <section className="section">
                  <SectionHead title="Плейлисты" />
                  <div className="playlist-grid">
                    {cut(playlistResults).map((playlist) =>
                      'smart' in playlist ? (
                        <SmartPlaylistCard key={playlist.id} playlist={playlist} />
                      ) : (
                        <PlaylistCard key={playlist.id} playlist={playlist} />
                      )
                    )}
                  </div>
                </section>
              )}

              {tab !== 'all' && counts[tab] === 0 && (
                <EmptyState icon="search" title="В этом разделе ничего нет">
                  В других разделах результаты есть — переключите фильтр.
                </EmptyState>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
