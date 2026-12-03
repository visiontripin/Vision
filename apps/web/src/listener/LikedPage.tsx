import { useMemo, useState } from 'react';
import { formatDuration } from '@vision/shared';
import { TrackList } from '../components/TrackList';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Icon } from '../ui';
import { shuffleTracks, sortTracks, totalDuration, tracksCount, type SortValue } from './music';

/**
 * Лайкнутое (ТЗ §6.4): сохранённые треки, сортировка, быстрый запуск.
 * Убрать трек из избранного можно прямо в строке — сердечком или через меню.
 */

const LIKED_SORTS: { value: SortValue; label: string }[] = [
  { value: 'recent', label: 'Сначала недавно добавленные' },
  { value: 'title', label: 'По названию' },
  { value: 'plays', label: 'По прослушиваниям' },
  { value: 'duration', label: 'По длительности' },
];

export function LikedPage() {
  const { tracks, loading } = useLibrary();
  const player = usePlayer();
  const [sort, setSort] = useState<SortValue>('recent');
  const liked = useMemo(() => sortTracks(tracks.filter((track) => track.liked), sort), [tracks, sort]);

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1>Лайкнутое</h1>
          <p>
            {tracksCount(liked.length)} · {formatDuration(totalDuration(liked))}
          </p>
        </div>
        <div className="page__tools">
          <select
            className="select"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortValue)}
            aria-label="Сортировка"
          >
            {LIKED_SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!liked.length}
            onClick={() => player.playQueue(liked, 0)}
          >
            <Icon name="play" size={16} />
            Слушать
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={liked.length < 2}
            onClick={() => player.playQueue(shuffleTracks(liked, Date.now()), 0)}
          >
            <Icon name="shuffle" size={16} />
            Перемешать
          </button>
        </div>
      </header>

      {loading ? (
        <div className="skeleton-list">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton-row" />
          ))}
        </div>
      ) : (
        <TrackList
          tracks={liked}
          onPlay={(track) => player.play(track, liked)}
          emptyTitle="Пока ничего не лайкнуто"
          emptyHint="Нажмите на сердечко в списке треков или в плеере — избранное соберётся здесь."
          emptyAction={{
            label: 'Перейти в библиотеку',
            onClick: () => {
              window.location.hash = '#/library';
            },
          }}
        />
      )}
    </section>
  );
}
