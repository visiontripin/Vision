import { useMemo } from 'react';
import { formatDuration } from '@vision/shared';
import { TrackList } from '../components/TrackList';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Cover, Icon } from '../ui';
import { groupAlbums, groupArtists, libraryHref, plural, shuffleTracks, sortTracks, tracksCount } from './music';
import { AlbumTiles, EmptyState, Note, SectionHead } from './shared';

/**
 * Страница артиста (ТЗ §6.7) — первый, «библиотечный» вариант.
 *
 * Артист не сущность продукта: страница собрана из треков с одинаковым полем
 * `artist`. Поэтому здесь нет подписки, описания, локации и ссылок — их негде
 * взять. Полноценный профиль — требование к v2 (этап A, AUDIT §8).
 */
export function ArtistPage({ name }: { name: string }) {
  const { tracks, loading } = useLibrary();
  const player = usePlayer();

  const artist = useMemo(
    () => groupArtists(tracks).find((group) => group.name === name) ?? null,
    [tracks, name]
  );
  const albums = useMemo(() => (artist ? groupAlbums(artist.tracks) : []), [artist]);
  const popular = useMemo(() => (artist ? sortTracks(artist.tracks, 'plays') : []), [artist]);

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

  if (!artist) {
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

  return (
    <section className="page">
      <header className="artist-hero">
        <span className="artist-hero__avatar">
          <Cover track={artist.cover} />
        </span>
        <div className="artist-hero__body page__head--playlist">
          <a className="backlink" href={libraryHref({ tab: 'artists' })}>
            ← Артисты
          </a>
          <h1>{artist.name}</h1>
          <p className="artist-hero__meta">
            {tracksCount(artist.tracks.length)} · {artist.albums.length}{' '}
            {plural(artist.albums.length, 'альбом', 'альбома', 'альбомов')} · {formatDuration(artist.duration)}
          </p>
          {artist.genres.length > 0 && (
            <div className="chips" aria-label="Жанры артиста">
              {artist.genres.map((genre) => (
                <span className="chip" key={genre}>
                  {genre}
                </span>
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
          </div>
        </div>
      </header>

      <section className="section">
        <SectionHead title="Популярные треки" hint="По числу прослушиваний" />
        <TrackList
          tracks={popular}
          onPlay={(track) => player.play(track, popular)}
          emptyTitle="Треков нет"
          emptyHint="В библиотеке не осталось треков этого артиста."
        />
      </section>

      {albums.length > 0 && (
        <section className="section">
          <SectionHead title="Релизы" hint="Альбомы из метаданных треков" />
          <AlbumTiles albums={albums} onPlay={(album) => player.playQueue(album.tracks, 0)} />
        </section>
      )}

      <Note title="О профиле">
        Страница собрана из метаданных вашей библиотеки. Описания, ссылок и подписки на артиста здесь нет — этих
        данных продукт не хранит.
      </Note>
    </section>
  );
}
