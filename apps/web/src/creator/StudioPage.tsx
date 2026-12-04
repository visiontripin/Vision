import { useMemo } from 'react';
import { formatBytes, formatDuration } from '@vision/shared';
import { IS_LOCAL_MODE } from '../api';
import { TrackList } from '../components/TrackList';
import { artistHref, groupAlbums, groupArtists, plural, sortTracks, tracksCount } from '../listener/music';
import { AlbumTiles, ArtistTiles, EmptyState, Note, SectionHead } from '../listener/shared';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Icon } from '../ui';

/**
 * Студия и управление релизами (этап E, ТЗ §6.9).
 *
 * Отдельный рабочий экран автора (`#/studio`) поверх реальной библиотеки:
 * быстрый запуск окна загрузки релиза с предпросмотром волны, последние
 * опубликованные в медиатеке треки (редактирование и ссылки — в меню «⋯»),
 * альбомы и артисты из метаданных. Черновиков, очередей модерации и тегов
 * сверх жанра в legacy-контуре нет — это честно отмечено внизу страницы.
 */
export function StudioPage({ onUpload }: { onUpload: () => void }) {
  const { tracks, stats, loading } = useLibrary();
  const player = usePlayer();

  const recent = useMemo(() => sortTracks(tracks, 'recent').slice(0, 12), [tracks]);
  const albums = useMemo(() => groupAlbums(tracks), [tracks]);
  const artists = useMemo(() => groupArtists(tracks), [tracks]);
  const withoutCover = useMemo(() => tracks.filter((track) => !track.cover).length, [tracks]);
  const withoutGenre = useMemo(() => tracks.filter((track) => !track.genre?.trim()).length, [tracks]);

  return (
    <section className="page">
      <header className="creator-hero creator-hero--studio">
        <div className="creator-hero__main">
          <p className="creator-eyebrow">Студия · загрузка и управление релизами</p>
          <h1>Публикация в библиотеке</h1>
          <p className="creator-hero__lead">
            Загружайте отдельные треки, папки и .zip-архивы с расчётом пиков волны в браузере, обложкой и описанием, а
            затем управляйте метаданными и приватными ссылками.
          </p>
          <div className="hero__actions">
            <button type="button" className="btn btn--primary" onClick={onUpload}>
              <Icon name="upload" size={16} />
              Загрузить релиз или треки
            </button>
            {!IS_LOCAL_MODE && (
              <a className="btn btn--ghost" href="#/shares">
                <Icon name="share" size={16} />
                Приватные ссылки
              </a>
            )}
            <a className="btn btn--ghost" href="#/stats">
              <Icon name="stats" size={16} />
              Статистика
            </a>
          </div>
        </div>

        <dl className="studio-summary" aria-label="Сводка медиатеки">
          <div>
            <dt>Треков</dt>
            <dd>{stats?.tracks ?? tracks.length}</dd>
          </div>
          <div>
            <dt>Альбомов</dt>
            <dd>{albums.length}</dd>
          </div>
          <div>
            <dt>Артистов</dt>
            <dd>{artists.length}</dd>
          </div>
          <div>
            <dt>Объём</dt>
            <dd>{formatBytes(stats?.bytes ?? 0)}</dd>
          </div>
          <div>
            <dt>Звучание</dt>
            <dd>{formatDuration(stats?.duration ?? 0)}</dd>
          </div>
          <div>
            <dt>Без обложки / жанра</dt>
            <dd>
              {withoutCover} / {withoutGenre}
            </dd>
          </div>
        </dl>
      </header>

      {loading && !tracks.length ? (
        <div className="skeleton-list">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      ) : tracks.length === 0 ? (
        <EmptyState
          icon="upload"
          title="В студии пока нет загруженных треков"
          action={
            <button type="button" className="btn btn--primary" onClick={onUpload}>
              <Icon name="upload" size={16} />
              Выбрать аудиофайлы
            </button>
          }
        >
          Перетащите mp3, wav, flac, ogg, m4a или архив .zip прямо в окно браузера — откроется форма релиза с
          предпрослушиванием и пиками волны.
        </EmptyState>
      ) : (
        <>
          <section className="section">
            <SectionHead
              title="Последние загрузки"
              hint="Откройте меню «⋯» у трека, чтобы изменить название, альбом, жанр, описание, обложку или выпустить ссылку"
              href="#/library"
              linkLabel={`Все (${tracksCount(tracks.length)})`}
            />
            <TrackList
              tracks={recent}
              onPlay={(track) => player.play(track, recent)}
              emptyTitle="Пусто"
              emptyHint="Загрузите первый трек."
            />
          </section>

          {albums.length > 0 && (
            <section className="section">
              <SectionHead
                title="Собранные релизы"
                hint={`${albums.length} ${plural(albums.length, 'альбом', 'альбома', 'альбомов')} по полю альбома`}
                href="#/library?tab=albums"
              />
              <AlbumTiles albums={albums.slice(0, 8)} onPlay={(album) => player.playQueue(album.tracks, 0)} />
            </section>
          )}

          {artists.length > 0 && (
            <section className="section">
              <SectionHead
                title="Профили артистов"
                hint={
                  artists.length === 1
                    ? `Откройте профиль «${artists[0].name}»`
                    : `${artists.length} ${plural(artists.length, 'профиль', 'профиля', 'профилей')} из метаданных треков`
                }
                href={artists.length === 1 ? artistHref(artists[0].name) : '#/library?tab=artists'}
                linkLabel={artists.length === 1 ? 'Открыть профиль' : 'Все'}
              />
              <ArtistTiles artists={artists.slice(0, 8)} />
            </section>
          )}
        </>
      )}

      <Note title="Возможности студии">
        Треки попадают напрямую в вашу приватную медиатеку; для гостей выпускаются ссылки с лимитом и отзывом.
        Черновиков, отложенной публикации, пользовательских тегов сверх жанра и модерации в этом контуре нет — они
        относятся к платформе v2.
      </Note>
    </section>
  );
}
