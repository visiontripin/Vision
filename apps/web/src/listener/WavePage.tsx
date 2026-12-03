import { useEffect } from 'react';
import { formatDuration } from '@vision/shared';
import { playerStatusText } from '../player-status';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { useWave } from '../state/wave';
import { Cover, Icon } from '../ui';
import { isWaveMood, totalDuration, tracksCount, WAVE_MOODS, waveReason } from './music';
import { EmptyState, Note, SectionHead, SkeletonTiles } from './shared';

/**
 * «Моя волна» (ТЗ §6.2) — непрерывный поток из библиотеки.
 *
 * Настроение и жанры — фильтры по реальным полям трека, поток — обычная
 * очередь плеера. У каждой строки написано, почему она здесь; состояния
 * «в эфире», «пауза», «загрузка» и «ошибка» берутся из плеера.
 */

const GENRE_LIMIT = 12;

export function WavePage({ mood, onUpload }: { mood?: string | null; onUpload: () => void }) {
  const { tracks, stats, loading } = useLibrary();
  const player = usePlayer();
  const wave = useWave();
  const { settings, onAir, stream, streamSettings, preview } = wave;

  /* ссылка с обзора: `#/wave?mood=loved` */
  useEffect(() => {
    if (isWaveMood(mood)) wave.setMood(mood);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mood]);

  const rows = onAir ? stream : preview;
  const reasons = streamSettings ?? settings;
  /* поток собран по прежним настройкам — их нельзя менять «на лету» */
  const stale =
    onAir &&
    streamSettings !== null &&
    (streamSettings.mood !== settings.mood || streamSettings.genres.join('|') !== settings.genres.join('|'));
  const moodInfo = WAVE_MOODS.find((item) => item.id === reasons.mood) ?? WAVE_MOODS[0];
  const genres = stats?.genres ?? [];
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const statusText = onAir ? playerStatusText(player.status, player.error, online) : null;
  const failed = onAir && player.status === 'error';
  const badge = !onAir
    ? { tone: 'idle', text: 'Готова к запуску' }
    : failed
      ? { tone: 'error', text: statusText ?? 'Не удалось загрузить трек' }
      : statusText
        ? { tone: 'busy', text: statusText }
        : player.playing
          ? { tone: 'on', text: 'В эфире' }
          : { tone: 'paused', text: 'Пауза' };
  const now = Date.now();

  return (
    <section className="page wave">
      <header className="wave__hero">
        <div className="wave__intro">
          <p className={`wave__badge wave__badge--${badge.tone}`} role="status">
            <i aria-hidden="true" />
            {badge.text}
          </p>
          <h1>Моя волна</h1>
          <p className="wave__lead">
            {moodInfo.hint}
            {reasons.genres.length > 0 && ` Жанры: ${reasons.genres.join(', ')}.`}
          </p>
          <div className="wave__actions">
            {!onAir ? (
              <button
                type="button"
                className="btn btn--primary btn--lg"
                disabled={!preview.length}
                onClick={() => wave.start()}
              >
                <Icon name="play" size={18} />
                Слушать волну
              </button>
            ) : failed ? (
              <button type="button" className="btn btn--primary btn--lg" onClick={player.retry}>
                <Icon name="play" size={18} />
                Повторить
              </button>
            ) : (
              <button type="button" className="btn btn--primary btn--lg" onClick={player.toggle}>
                <Icon name={player.playing ? 'pause' : 'play'} size={18} />
                {player.playing ? 'Пауза' : 'Продолжить'}
              </button>
            )}
            {onAir && (
              <>
                <button type="button" className="btn btn--lg" onClick={() => wave.start()}>
                  <Icon name="shuffle" size={17} />
                  Пересобрать
                </button>
                <button type="button" className="btn btn--ghost btn--lg" onClick={wave.stop}>
                  Выключить
                </button>
              </>
            )}
          </div>
          <p className="wave__meta">
            {rows.length
              ? `${tracksCount(rows.length)} · ${formatDuration(totalDuration(rows))}`
              : 'В потоке пока пусто'}
          </p>
          {stale && (
            <p className="wave__stale" role="status">
              Настройки изменены — нажмите «Пересобрать», чтобы применить их.
            </p>
          )}
        </div>

        <div className="wave__now">
          {onAir && player.current ? (
            <div className="wave__current">
              <span className="wave__currentArt">
                <Cover track={player.current} />
              </span>
              <strong>{player.current.title}</strong>
              <span className="muted">{player.current.artist}</span>
            </div>
          ) : (
            <div className="wave__art" aria-hidden="true">
              <Icon name="wave" size={76} />
            </div>
          )}
        </div>
      </header>

      <section className="section">
        <SectionHead
          title="Настроение и жанры"
          hint="Меняйте настройки — поток пересоберётся"
          action={
            settings.mood !== 'all' || settings.genres.length > 0 ? (
              <button type="button" className="btn btn--ghost btn--small" onClick={wave.reset}>
                Сбросить
              </button>
            ) : undefined
          }
        />
        <div className="chips" role="group" aria-label="Настроение волны">
          {WAVE_MOODS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`chip${settings.mood === item.id ? ' is-active' : ''}`}
              aria-pressed={settings.mood === item.id}
              onClick={() => wave.setMood(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {genres.length > 0 && (
          <div className="chips" role="group" aria-label="Жанры волны">
            {genres.slice(0, GENRE_LIMIT).map((item) => (
              <button
                key={item.genre}
                type="button"
                className={`chip${settings.genres.includes(item.genre) ? ' is-active' : ''}`}
                aria-pressed={settings.genres.includes(item.genre)}
                onClick={() => wave.toggleGenre(item.genre)}
              >
                {item.genre}
                <span>{item.count}</span>
              </button>
            ))}
            {settings.genres.length > 0 && (
              <button type="button" className="chip chip--clear" onClick={wave.clearGenres}>
                Все жанры
              </button>
            )}
          </div>
        )}
      </section>

      {loading ? (
        <SkeletonTiles count={4} />
      ) : !tracks.length ? (
        <EmptyState
          icon="wave"
          title="Волне не из чего собираться"
          action={
            <button type="button" className="btn btn--primary" onClick={onUpload}>
              Загрузить трек
            </button>
          }
        >
          Добавьте треки в библиотеку — и волна заиграет.
        </EmptyState>
      ) : !rows.length ? (
        <EmptyState
          icon="wave"
          title="По этим настройкам ничего не нашлось"
          action={
            <button type="button" className="btn btn--primary" onClick={wave.reset}>
              Сбросить настройки
            </button>
          }
        >
          Ослабьте фильтр: выберите другое настроение или снимите жанры.
        </EmptyState>
      ) : (
        <section className="section">
          <SectionHead
            title={onAir ? 'Сейчас в потоке' : 'Поток по настройкам'}
            hint={onAir ? 'Порядок задан при запуске' : 'При запуске порядок перемешается'}
          />
          <ol className="wave__list">
            {rows.map((track, index) => {
              const current = onAir && player.current?.id === track.id;
              return (
                <li key={track.id}>
                  <button
                    type="button"
                    className={`wave-row${current ? ' is-current' : ''}`}
                    onClick={() => (onAir ? player.play(track, stream) : wave.playFrom(index))}
                    aria-label={`Слушать: ${track.title} — ${track.artist}`}
                    aria-current={current ? 'true' : undefined}
                  >
                    <span className="wave-row__num">{index + 1}</span>
                    <Cover track={track} size={44} />
                    <span className="wave-row__info">
                      <strong>{track.title}</strong>
                      <span>
                        {track.artist} · {waveReason(track, reasons.mood, now)}
                      </span>
                    </span>
                    <span className="wave-row__time">{formatDuration(track.duration)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <Note title="Как собрана волна">
        Только ваша библиотека и понятные правила: настроение — фильтр по полям трека. Внешних рекомендаций и
        анализа звука в этой версии нет.
      </Note>
    </section>
  );
}
