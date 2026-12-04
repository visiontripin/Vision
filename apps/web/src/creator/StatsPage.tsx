import { useMemo, useState } from 'react';
import { formatBytes, formatDuration } from '@vision/shared';
import { apiBase, IS_LOCAL_MODE } from '../api';
import { readSnapshot, snapshotAge } from '../library-cache';
import { clearOffline, formatBytes as formatOfflineBytes, setOfflineLimitMb, useOffline } from '../offline';
import { ArtistHrefLink } from './shared';
import { averageTrackDuration } from './metrics';
import { artistHref, groupAlbums, groupArtists, libraryHref, plural, tracksCount } from '../listener/music';
import { Note } from '../listener/shared';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Cover, Icon } from '../ui';

/**
 * Статистика медиатеки и релизов (этап E, ТЗ §6.10).
 *
 * Работает и с сервером, и в локальном браузерном режиме (IndexedDB): считает
 * реальные показатели библиотеки, жанры, ведущих артистов и альбомы, объём
 * хранилища и офлайн-кэш на устройстве.
 */
export function StatsPage({ onUpload }: { onUpload?: () => void }) {
  const { stats, tracks, loading } = useLibrary();
  const player = usePlayer();
  const offline = useOffline();
  const [limit, setLimit] = useState(() => String(offline.limitMb));

  const snapshot = useMemo(() => readSnapshot({ base: apiBase() }), []);
  const libraryCache = IS_LOCAL_MODE
    ? 'не нужен: в локальном режиме библиотека уже в браузере'
    : snapshot
      ? `${snapshot.tracks.length}${snapshot.total > snapshot.tracks.length ? ` из ${snapshot.total}` : ''} треков, ${snapshotAge(snapshot.savedAt)}`
      : 'ещё не сохранён — появится после первой загрузки библиотеки при связи с сервером';

  const topArtists = useMemo(
    () => [...groupArtists(tracks)].sort((a, b) => b.plays - a.plays || b.tracks.length - a.tracks.length).slice(0, 6),
    [tracks]
  );
  const topAlbums = useMemo(
    () =>
      [...groupAlbums(tracks)]
        .map((album) => ({ ...album, plays: album.tracks.reduce((sum, track) => sum + track.plays, 0) }))
        .sort((a, b) => b.plays - a.plays || b.tracks.length - a.tracks.length)
        .slice(0, 6),
    [tracks]
  );

  const cards = [
    {
      label: 'Треков',
      value: String(stats?.tracks ?? tracks.length),
      hint: `${topAlbums.length ? `${groupAlbums(tracks).length} альбомов` : 'в коллекции'}`,
      icon: 'music',
      tone: 'accent',
    },
    {
      label: 'Прослушиваний',
      value: String(stats?.plays ?? 0),
      hint: 'сумма по всем трекам',
      icon: 'play',
      tone: 'mint',
    },
    {
      label: 'В любимом',
      value: String(stats?.liked ?? tracks.filter((track) => track.liked).length),
      hint: 'отмечено сердечком',
      icon: 'heart',
      tone: 'violet',
    },
    {
      label: 'Плейлистов',
      value: String(stats?.playlists ?? 0),
      hint: formatDuration(stats?.duration ?? 0),
      icon: 'disc',
      tone: 'default',
    },
  ] as const;

  const genres = stats?.genres ?? [];
  const maxGenre = Math.max(1, ...genres.map((item) => item.count));

  return (
    <section className="page">
      <header className="creator-hero">
        <div className="creator-hero__main">
          <p className="creator-eyebrow">Медиатека · состав и хранилище</p>
          <h1>Статистика</h1>
          <p className="creator-hero__lead">
            Реальные показатели вашей коллекции: жанры, артисты, релизы, объём файлов и офлайн-кэш устройства.
          </p>
        </div>
        <div className="creator-hero__tools">
          {!IS_LOCAL_MODE && (
            <a className="btn btn--ghost btn--sm" href="#/dashboard">
              <Icon name="chart" size={15} />
              По дням
            </a>
          )}
          {onUpload && (
            <button type="button" className="btn btn--primary btn--sm" onClick={onUpload}>
              <Icon name="upload" size={15} />
              Загрузить треки
            </button>
          )}
        </div>
      </header>

      <div className="creator-kpis">
        {cards.map((card) => (
          <div key={card.label} className={`creator-kpi creator-kpi--${card.tone}`}>
            <span className="creator-kpi__icon">
              <Icon name={card.icon} size={18} />
            </span>
            <strong className="creator-kpi__value">{card.value}</strong>
            <span className="creator-kpi__label">{card.label}</span>
            <small className="creator-kpi__hint">{card.hint}</small>
          </div>
        ))}
      </div>

      {loading && !stats && (
        <div className="skeleton-list">
          {Array.from({ length: 2 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      )}

      <div className="panel-grid">
        <section className="panel" aria-labelledby="stats-genres-title">
          <div className="creator-panel-head">
            <div>
              <h2 id="stats-genres-title">Жанры коллекции</h2>
              <p className="muted">Нажмите на жанр, чтобы открыть его в библиотеке</p>
            </div>
          </div>
          {genres.length === 0 ? (
            <p className="muted">Жанры появятся после загрузки треков с заполненным полем жанра.</p>
          ) : (
            <div className="genre-bars">
              {genres.slice(0, 8).map((item) => (
                <a key={item.genre} className="genre-bar genre-bar--link" href={libraryHref({ genre: item.genre })}>
                  <span>{item.genre}</span>
                  <div>
                    <i style={{ width: `${(item.count / maxGenre) * 100}%` }} />
                  </div>
                  <b>{item.count}</b>
                </a>
              ))}
            </div>
          )}
        </section>

        <section className="panel" aria-labelledby="stats-artists-title">
          <div className="creator-panel-head">
            <div>
              <h2 id="stats-artists-title">Артисты и релизы</h2>
              <p className="muted">По суммарным прослушиваниям в медиатеке</p>
            </div>
            <a className="section__link" href={libraryHref({ tab: 'artists' })}>
              Все
              <Icon name="next" size={14} />
            </a>
          </div>
          {topArtists.length === 0 ? (
            <p className="muted">Добавьте треки, чтобы увидеть сводку по артистам и релизам.</p>
          ) : (
            <ol className="creator-top-list">
              {topArtists.map((artist) => (
                <li key={artist.name} className="creator-top-row">
                  <a className="creator-top-avatar" href={artistHref(artist.name)} aria-label={artist.name}>
                    <Cover track={artist.cover} size={40} />
                  </a>
                  <div className="creator-top-meta">
                    <a className="creator-top-title" href={artistHref(artist.name)}>
                      {artist.name}
                    </a>
                    <span className="muted">
                      {tracksCount(artist.tracks.length)}
                      {artist.albums.length > 0 &&
                        ` · ${artist.albums.length} ${plural(artist.albums.length, 'альбом', 'альбома', 'альбомов')}`}
                    </span>
                  </div>
                  <div className="creator-top-stats">
                    <strong>{artist.plays}</strong>
                    <small>{plural(artist.plays, 'запуск', 'запуска', 'запусков')}</small>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        {topAlbums.length > 0 && (
          <section className="panel" aria-labelledby="stats-albums-title">
            <div className="creator-panel-head">
              <div>
                <h2 id="stats-albums-title">Популярные альбомы</h2>
                <p className="muted">Группировка по полю альбома в метаданных</p>
              </div>
              <a className="section__link" href={libraryHref({ tab: 'albums' })}>
                Все
                <Icon name="next" size={14} />
              </a>
            </div>
            <ol className="creator-top-list">
              {topAlbums.map((album) => (
                <li key={album.key} className="creator-top-row">
                  <button
                    type="button"
                    className="creator-top-play"
                    onClick={() => player.playQueue(album.tracks, 0)}
                    aria-label={`Слушать альбом ${album.album}`}
                  >
                    <Cover track={album.cover} size={40} />
                  </button>
                  <div className="creator-top-meta">
                    <button
                      type="button"
                      className="creator-link-btn"
                      onClick={() => player.playQueue(album.tracks, 0)}
                    >
                      {album.album}
                    </button>
                    <span>
                      <ArtistHrefLink artist={album.artist} /> · {tracksCount(album.tracks.length)}
                    </span>
                  </div>
                  <div className="creator-top-stats">
                    <strong>{album.plays}</strong>
                    <small>{formatDuration(album.duration)}</small>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className="panel" aria-labelledby="stats-storage-title">
          <h2 id="stats-storage-title">Хранилище</h2>
          <dl className="facts">
            <div>
              <dt>Общее звучание</dt>
              <dd>{formatDuration(stats?.duration ?? 0)}</dd>
            </div>
            <div>
              <dt>Размер медиатеки</dt>
              <dd>{formatBytes(stats?.bytes ?? 0)}</dd>
            </div>
            <div>
              <dt>Свободно на диске</dt>
              <dd>{stats?.diskFreeMb ? `${(stats.diskFreeMb / 1024).toFixed(1)} ГБ` : '—'}</dd>
            </div>
            <div>
              <dt>Средняя длительность</dt>
              <dd>{averageTrackDuration(stats)}</dd>
            </div>
            <div>
              <dt>Версия API</dt>
              <dd>{stats?.version ?? '—'}</dd>
            </div>
            <div>
              <dt>Лайкнуто</dt>
              <dd>
                {tracks.filter((track) => track.liked).length} из {tracks.length}
              </dd>
            </div>
          </dl>
        </section>

        <section className="panel" aria-labelledby="stats-offline-title">
          <h2 id="stats-offline-title">Офлайн-копии на устройстве</h2>
          {!offline.supported ? (
            <p className="muted">
              Браузер отдаёт Cache Storage только на HTTPS или localhost. Откройте сервер через защищённый туннель — и
              кнопка «Скачать офлайн» появится в меню трека.
            </p>
          ) : (
            <>
              <dl className="facts">
                <div>
                  <dt>Треков в кэше</dt>
                  <dd>
                    {offline.entries.length} из {tracks.length}
                  </dd>
                </div>
                <div>
                  <dt>Занято</dt>
                  <dd>
                    {formatOfflineBytes(offline.bytes)} из {offline.limitMb} МБ
                  </dd>
                </div>
                <div>
                  <dt>Как сохранить</dt>
                  <dd>Меню трека «⋯» → «Скачать офлайн»</dd>
                </div>
                <div>
                  <dt>Снимок списка</dt>
                  <dd>{libraryCache}</dd>
                </div>
              </dl>

              <div className="offline-actions">
                <label className="field field--inline">
                  <span>Лимит, МБ</span>
                  <input
                    type="number"
                    min={32}
                    max={8192}
                    step={32}
                    value={limit}
                    onChange={(event) => setLimit(event.target.value)}
                    onBlur={() => {
                      const value = Number(limit);
                      if (Number.isFinite(value) && value > 0) setOfflineLimitMb(value);
                      else setLimit(String(offline.limitMb));
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={offline.entries.length === 0}
                  onClick={() => {
                    if (!window.confirm('Удалить все офлайн-копии с этого устройства?')) return;
                    void clearOffline();
                  }}
                >
                  Очистить офлайн-кэш
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      <Note title="Границы статистики">
        Здесь отражены данные вашей личной медиатеки. Счётчики уникальных слушателей и подписчиков появятся только в
        многопользовательском контуре v2.
      </Note>
    </section>
  );
}
