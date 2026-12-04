import { useEffect, useMemo, useState } from 'react';
import { formatDuration, type Track } from '@vision/shared';
import { api } from '../api';
import { TrackList } from '../components/TrackList';
import { artistPlaylists, summarizeArtist } from '../creator/metrics';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Cover, Icon } from '../ui';
import { groupAlbums, groupArtists, libraryHref, plural, shuffleTracks, sortTracks, tracksCount } from './music';
import { AlbumTiles, EmptyState, Note, PlaylistCard, SectionHead } from './shared';

/**
 * Профиль артиста (ТЗ §6.7, этап E).
 *
 * Артист в legacy-контуре — не отдельная сущность БД: профиль собирается из
 * реальных треков с одинаковым полем `artist`, их альбомов, описаний и
 * собственных плейлистов пользователя, куда входят эти треки. Подписки (Follow),
 * биографии, локации, ссылок и публичных социальных метрик продукт не хранит —
 * кнопки Follow и вымышленных цифр здесь нет (AUDIT §8).
 */
export function ArtistPage({ name, onUpload }: { name: string; onUpload?: () => void }) {
  const { tracks, playlists, loading } = useLibrary();
  const player = usePlayer();
  const [playlistMap, setPlaylistMap] = useState<Record<string, Track[]>>({});

  const artist = useMemo(
    () => groupArtists(tracks).find((group) => group.name === name) ?? null,
    [tracks, name]
  );
  const albums = useMemo(() => (artist ? groupAlbums(artist.tracks) : []), [artist]);
  const popular = useMemo(() => (artist ? sortTracks(artist.tracks, 'plays') : []), [artist]);
  const summary = useMemo(() => (artist ? summarizeArtist(artist.tracks) : null), [artist]);
  const artistIds = useMemo(() => new Set((artist?.tracks ?? []).map((track) => track.id)), [artist]);

  /* Находим собственные плейлисты, где есть треки этого артиста (до 24 непустых коллекций). */
  useEffect(() => {
    if (!artist || playlists.length === 0) {
      setPlaylistMap({});
      return;
    }
    const candidates = playlists.filter((playlist) => playlist.trackCount > 0).slice(0, 24);
    if (!candidates.length) {
      setPlaylistMap({});
      return;
    }
    let alive = true;
    Promise.all(
      candidates.map(async (playlist) => {
        try {
          return [playlist.id, await api.playlistTracks(playlist.id)] as const;
        } catch {
          return [playlist.id, [] as Track[]] as const;
        }
      })
    ).then((entries) => {
      if (alive) setPlaylistMap(Object.fromEntries(entries));
    });
    return () => {
      alive = false;
    };
  }, [artist, playlists]);

  const relatedPlaylists = useMemo(
    () => artistPlaylists(playlists, playlistMap, artistIds),
    [playlists, playlistMap, artistIds]
  );

  if (loading) {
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

  if (!artist || !summary) {
    return (
      <section className="page">
        <EmptyState
          icon="music"
          title="Артист не найден"
          action={
            <a className="btn" href={libraryHref({ tab: 'artists' })}>
              Ко всем артистам
            </a>
          }
        >
          В библиотеке нет треков с таким именем артиста.
        </EmptyState>
      </section>
    );
  }

  const leadDescription = summary.descriptions[0] ?? null;

  return (
    <section className="page">
      <header className="artist-banner">
        <div className="artist-banner__glow" aria-hidden="true" />
        <div className="artist-hero">
          <span className="artist-hero__avatar">
            <Cover track={artist.cover} />
          </span>
          <div className="artist-hero__body page__head--playlist">
            <a className="backlink" href={libraryHref({ tab: 'artists' })}>
              ← Артисты в библиотеке
            </a>
            <p className="creator-eyebrow">Профиль артиста · из вашей медиатеки</p>
            <h1>{artist.name}</h1>
            <p className="artist-hero__meta">
              {tracksCount(summary.tracks)} · {summary.albums}{' '}
              {plural(summary.albums, 'релиз', 'релиза', 'релизов')} · {formatDuration(summary.duration)} ·{' '}
              {summary.plays} {plural(summary.plays, 'прослушивание', 'прослушивания', 'прослушиваний')}
              {summary.liked > 0 && ` · в любимом: ${summary.liked}`}
            </p>
            {leadDescription && <p className="artist-hero__bio">{leadDescription}</p>}
            {artist.genres.length > 0 && (
              <div className="chips" aria-label="Жанры артиста">
                {artist.genres.map((genre) => (
                  <a className="chip" key={genre} href={libraryHref({ genre })}>
                    {genre}
                  </a>
                ))}
              </div>
            )}
            <div className="page__tools">
              <button type="button" className="btn btn--primary" onClick={() => player.playQueue(popular, 0)}>
                <Icon name="play" size={16} />
                Слушать
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={popular.length < 2}
                onClick={() => player.playQueue(shuffleTracks(popular, Date.now()), 0)}
              >
                <Icon name="shuffle" size={16} />
                Перемешать
              </button>
              {onUpload && (
                <button type="button" className="btn btn--ghost" onClick={onUpload}>
                  <Icon name="upload" size={16} />
                  Загрузить релиз
                </button>
              )}
            </div>
          </div>
        </div>

        <dl className="artist-kpis" aria-label="Сводка по артисту в библиотеке">
          <div>
            <dt>Треков</dt>
            <dd>{summary.tracks}</dd>
          </div>
          <div>
            <dt>Прослушиваний</dt>
            <dd>{summary.plays}</dd>
          </div>
          <div>
            <dt>В любимом</dt>
            <dd>{summary.liked}</dd>
          </div>
          <div>
            <dt>Длительность</dt>
            <dd>{formatDuration(summary.duration)}</dd>
          </div>
        </dl>
      </header>

      <section className="section">
        <SectionHead
          title="Популярные треки"
          hint="Сортировка по числу прослушиваний в вашей библиотеке; меню «⋯» открывает редактирование и ссылку"
        />
        <TrackList
          tracks={popular}
          onPlay={(track) => player.play(track, popular)}
          showArtist={false}
          emptyTitle="Треков нет"
          emptyHint="В библиотеке не осталось треков этого артиста."
        />
      </section>

      {albums.length > 0 && (
        <section className="section">
          <SectionHead
            title="Релизы и альбомы"
            hint={`${albums.length} ${plural(albums.length, 'альбом', 'альбома', 'альбомов')} по метаданным треков`}
          />
          <AlbumTiles albums={albums} onPlay={(album) => player.playQueue(album.tracks, 0)} />
        </section>
      )}

      {relatedPlaylists.length > 0 && (
        <section className="section">
          <SectionHead title="В ваших плейлистах" hint="Подборки, куда входят треки этого артиста" href="#/playlists" />
          <div className="playlist-grid">
            {relatedPlaylists.map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} />
            ))}
          </div>
        </section>
      )}

      <Note title="О профиле">
        Страница собрана из метаданных вашей библиотеки. Описания профиля, города, внешних ссылок и подписки на артиста здесь нет
        — этих данных продукт не хранит (требование к платформе v2).
      </Note>
    </section>
  );
}
