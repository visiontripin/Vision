import { useEffect, useMemo, useState } from 'react';
import { formatDuration, type SmartPlaylist } from '@vision/shared';
import { api, IS_LOCAL_MODE } from '../api';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { useWave } from '../state/wave';
import { Cover, Icon } from '../ui';
import {
  greeting,
  groupArtists,
  libraryHref,
  sortTracks,
  totalDuration,
  tracksCount,
  WAVE_MOODS,
  waveHref,
} from './music';
import {
  ArtistTiles,
  Note,
  PlaylistCard,
  SectionHead,
  SkeletonTiles,
  SmartPlaylistCard,
  TrackTiles,
  useHistory,
} from './shared';

/**
 * Обзор (Discover, ТЗ §6.1) — точка входа в музыку.
 *
 * Публичного каталога и редакционных подборок у продукта нет, поэтому обзор
 * собирается только из реальных данных библиотеки: новые поступления, ещё не
 * прослушанное, жанры, артисты, плейлисты и история. Чего нет — не выдумываем.
 */

const TILE_LIMIT = 8;
const GENRE_LIMIT = 12;

export function DiscoverPage({ onUpload }: { onUpload: () => void }) {
  const { tracks, playlists, stats, loading } = useLibrary();
  const player = usePlayer();
  const wave = useWave();
  const [smart, setSmart] = useState<SmartPlaylist[]>([]);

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

  const fresh = useMemo(() => sortTracks(tracks, 'recent').slice(0, TILE_LIMIT), [tracks]);
  const unheard = useMemo(
    () => sortTracks(tracks.filter((track) => track.plays === 0), 'recent').slice(0, TILE_LIMIT),
    [tracks]
  );
  const artists = useMemo(
    () =>
      [...groupArtists(tracks)]
        .sort((a, b) => b.tracks.length - a.tracks.length || a.name.localeCompare(b.name, 'ru'))
        .slice(0, TILE_LIMIT),
    [tracks]
  );
  const genres = stats?.genres ?? [];
  const empty = !loading && tracks.length === 0;

  return (
    <section className="page discover">
      <header className="hero">
        <div className="hero__body">
          <p className="hero__eyebrow">
            {wave.onAir ? 'Волна в эфире' : IS_LOCAL_MODE ? 'Локальная библиотека' : 'Ваша библиотека'}
          </p>
          <h1 className="hero__title">{empty ? 'Добро пожаловать в Vision' : greeting(new Date().getHours())}</h1>
          <p className="hero__lead">
            {empty
              ? 'Библиотека пуста. Загрузите первый трек — обложка, волна и плеер появятся сразу.'
              : `${tracksCount(tracks.length)} · ${formatDuration(totalDuration(tracks))} звучания`}
          </p>
          <div className="hero__actions">
            {empty ? (
              <button type="button" className="btn btn--primary btn--lg" onClick={onUpload}>
                <Icon name="upload" size={18} />
                Загрузить трек
              </button>
            ) : wave.onAir ? (
              <a className="btn btn--primary btn--lg" href="#/wave">
                <Icon name="wave" size={18} />
                Вернуться к волне
              </a>
            ) : wave.preview.length ? (
              <button type="button" className="btn btn--primary btn--lg" onClick={() => wave.start()}>
                <Icon name="play" size={18} />
                Слушать волну
              </button>
            ) : (
              <a className="btn btn--primary btn--lg" href="#/wave">
                <Icon name="wave" size={18} />
                Настроить волну
              </a>
            )}
            {!empty && (
              <a className="btn btn--lg" href="#/library">
                Открыть библиотеку
              </a>
            )}
          </div>
        </div>
        {fresh.length > 0 && (
          <div className="hero__stack" aria-hidden="true">
            {fresh.slice(0, 4).map((track, index) => (
              <span className={`hero__cover hero__cover--${index}`} key={track.id}>
                <Cover track={track} />
              </span>
            ))}
          </div>
        )}
      </header>

      {loading ? (
        <SkeletonTiles count={6} />
      ) : (
        <>
          <RecentListening />

          {fresh.length > 0 && (
            <section className="section">
              <SectionHead title="Новые поступления" hint="Последние загрузки" href="#/library" />
              <TrackTiles tracks={fresh} onPlay={(track) => player.play(track, fresh)} />
            </section>
          )}

          {unheard.length > 0 && (
            <section className="section">
              <SectionHead
                title="Открытия"
                hint="Треки, которые вы ещё не включали"
                action={
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={() => player.playQueue(unheard, 0)}
                  >
                    <Icon name="play" size={14} />
                    Слушать всё
                  </button>
                }
              />
              <TrackTiles tracks={unheard} onPlay={(track) => player.play(track, unheard)} />
            </section>
          )}

          {genres.length > 0 && (
            <section className="section">
              <SectionHead
                title="Жанры и настроения"
                hint="Откройте библиотеку по жанру или соберите волну под настроение"
              />
              <div className="chips" role="group" aria-label="Жанры">
                {genres.slice(0, GENRE_LIMIT).map((item) => (
                  <a key={item.genre} className="chip" href={libraryHref({ genre: item.genre })}>
                    {item.genre}
                    <span>{item.count}</span>
                  </a>
                ))}
              </div>
              <div className="chips" role="group" aria-label="Настроения волны">
                {WAVE_MOODS.map((mood) => (
                  <a key={mood.id} className="chip" href={waveHref(mood.id)}>
                    {mood.label}
                  </a>
                ))}
              </div>
            </section>
          )}

          {artists.length > 0 && (
            <section className="section">
              <SectionHead
                title="Артисты"
                hint="Больше всего треков в вашей библиотеке"
                href={libraryHref({ tab: 'artists' })}
              />
              <ArtistTiles artists={artists} />
            </section>
          )}

          {(playlists.length > 0 || smart.length > 0) && (
            <section className="section">
              <SectionHead title="Подборки" hint="Ваши плейлисты и подборки по правилам" href="#/playlists" />
              <div className="playlist-grid">
                {playlists.slice(0, TILE_LIMIT).map((playlist) => (
                  <PlaylistCard key={playlist.id} playlist={playlist} />
                ))}
                {smart.slice(0, TILE_LIMIT).map((playlist) => (
                  <SmartPlaylistCard key={playlist.id} playlist={playlist} />
                ))}
              </div>
            </section>
          )}

          {!empty && (
            <Note title="Чего здесь нет">
              Редакционных подборок и публичного каталога в этой версии нет: всё на странице собрано из вашей
              библиотеки.
            </Note>
          )}
        </>
      )}
    </section>
  );
}

/** Недавно слушали: карточки с прогрессом, если прослушивание не закончено. */
function RecentListening() {
  const { tracks } = useLibrary();
  const player = usePlayer();
  const { entries, clear } = useHistory(12);

  if (IS_LOCAL_MODE) {
    return <Note title="Недавно прослушанное">История прослушиваний ведётся на сервере — в локальном режиме её нет.</Note>;
  }
  if (entries === null) return null;

  const items = entries
    .map((entry) => ({ entry, track: tracks.find((track) => track.id === entry.track.id) }))
    .filter((item): item is { entry: (typeof entries)[number]; track: NonNullable<typeof item.track> } =>
      Boolean(item.track)
    )
    .slice(0, TILE_LIMIT);

  if (!items.length) return null;
  const list = items.map((item) => item.track);

  return (
    <section className="section" aria-labelledby="recent-title">
      <div className="section__head">
        <div>
          <h2 id="recent-title">Недавно слушали</h2>
          <p>Продолжайте с того же места</p>
        </div>
        <button type="button" className="btn btn--ghost btn--small" onClick={clear}>
          Очистить
        </button>
      </div>
      <div className="continue__row">
        {items.map(({ entry, track }) => {
          const resume = !entry.completed && entry.position > 3;
          const total = entry.duration || track.duration;
          const percent = resume && total ? Math.min(100, (entry.position / total) * 100) : 0;
          return (
            <button
              key={track.id}
              type="button"
              className="continue-card"
              onClick={() =>
                resume ? player.playAt(track, list, entry.position) : player.play(track, list)
              }
            >
              <Cover track={track} size={64} />
              <span className="continue-card__body">
                <strong>{track.title}</strong>
                <span className="muted">{track.artist}</span>
                {resume && (
                  <span className="continue-card__bar" aria-hidden="true">
                    <i style={{ width: `${percent}%` }} />
                  </span>
                )}
                <span className="continue-card__time">
                  {resume
                    ? `${formatDuration(entry.position)} / ${formatDuration(total)}`
                    : formatDuration(track.duration)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
