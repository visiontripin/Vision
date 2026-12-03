import { useEffect, useRef, useState } from 'react';
import { formatDuration, formatBytes } from '@vision/shared';
import { api } from '../api';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { isInteractiveTarget, isTopDialog } from '../keyboard';
import { isPlayerBusy, playerStatusText } from '../player-status';
import { Cover, Icon, useToast, Waveform } from '../ui';
import { EffectsModal } from './EffectsModal';
import { NowPlaying } from './NowPlaying';

export function PlayerBar() {
  const player = usePlayer();
  const { patchTrack } = useLibrary();
  const { push } = useToast();
  const [expanded, setExpanded] = useState(false);

  const current = player.current;

  /* Клавиша `F` и клик по панели открывают полный экран — как в настольных плеерах. */
  useEffect(() => {
    if (!current) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isInteractiveTarget(event.target)) return;
      if (event.key.toLowerCase() === 'f') setExpanded((value) => !value);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [current]);

  useEffect(() => {
    if (!current) setExpanded(false);
  }, [current]);

  if (!current) return null;

  const progress = player.duration > 0 ? Math.min(1, player.position / player.duration) : 0;

  /* Состояние плеера: загрузка, буферизация, ошибка (ТЗ, часть I, §7). */
  const busy = isPlayerBusy(player.status);
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const statusText = playerStatusText(player.status, player.error, online);

  const toggleLike = async () => {
    try {
      const updated = await api.setLiked(current.id, !current.liked);
      patchTrack(current.id, { liked: updated.liked });
      player.replaceTrack(updated);
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось обновить лайк', 'error');
    }
  };

  return (
    <div className="player" role="region" aria-label="Плеер">
      {/* на мобильных волна скрыта — оставляем тонкий перетаскиваемый прогресс */}
      <input
        className="player__mobileSeek"
        type="range"
        min={0}
        max={Math.max(1, Math.round(player.duration || current.duration))}
        step={0.5}
        value={Math.min(player.position, player.duration || current.duration || 1)}
        aria-label="Позиция воспроизведения"
        onChange={(event) => player.seek(Number(event.target.value))}
      />
      <div className="player__nowWrap">
        <button
          type="button"
          className="player__now"
          onClick={() => setExpanded(true)}
          aria-label={`Открыть плеер: ${current.title}`}
          title="Открыть плеер (F)"
        >
          <Cover track={current} size={52} />
          {/* только текст: кнопка внутри кнопки недопустима, повтор — рядом */}
          <div className={`player__meta${statusText ? ' has-status' : ''}`}>
            <span className="player__title" title={current.title}>
              {current.title}
            </span>
            <span className="player__artist">{current.artist}</span>
            <span
              className={`player__status${player.status === 'error' ? ' player__status--error' : ''}`}
              role="status"
            >
              {statusText}
            </span>
          </div>
          <span className="player__expand" aria-hidden="true">
            <Icon name="chevronDown" size={14} className="player__expandIcon" />
          </span>
        </button>

        {player.status === 'error' ? (
          <button
            type="button"
            className="iconbtn player__retry"
            aria-label="Повторить загрузку"
            title="Повторить загрузку"
            onClick={player.retry}
          >
            <Icon name="repeat" size={18} />
          </button>
        ) : (
          <button
            type="button"
            className={`iconbtn player__like${current.liked ? ' is-active' : ''}`}
            aria-label={current.liked ? 'Убрать лайк' : 'Поставить лайк'}
            aria-pressed={current.liked}
            onClick={toggleLike}
          >
            <Icon name="heart" size={18} />
          </button>
        )}
      </div>

      <div className="player__center">
        <div className="player__controls">
          <button
            type="button"
            className={`iconbtn${player.shuffle ? ' is-active' : ''}`}
            aria-label="Перемешивание"
            aria-pressed={player.shuffle}
            onClick={player.toggleShuffle}
          >
            <Icon name="shuffle" size={17} />
          </button>
          <button type="button" className="iconbtn" aria-label="Предыдущий трек" onClick={player.prev}>
            <Icon name="prev" size={19} />
          </button>
          <button
            type="button"
            className={`playbtn${busy ? ' is-busy' : ''}`}
            aria-label={player.playing ? 'Пауза' : 'Играть'}
            aria-busy={busy || undefined}
            onClick={player.toggle}
          >
            <Icon name={player.playing ? 'pause' : 'play'} size={20} />
          </button>
          <button type="button" className="iconbtn" aria-label="Следующий трек" onClick={player.next}>
            <Icon name="next" size={19} />
          </button>
          <button
            type="button"
            className={`iconbtn${player.repeat !== 'off' ? ' is-active' : ''}`}
            aria-label={
              player.repeat === 'off'
                ? 'Повтор выключен'
                : player.repeat === 'all'
                  ? 'Повтор очереди'
                  : 'Повтор трека'
            }
            aria-pressed={player.repeat !== 'off'}
            onClick={player.cycleRepeat}
          >
            <Icon name={player.repeat === 'one' ? 'repeatOne' : 'repeat'} size={17} />
          </button>
        </div>

        <div className="player__wave">
          <span className="player__time">{formatDuration(player.position)}</span>
          <Waveform
            peaks={current.peaks}
            progress={progress}
            onSeek={player.seekFraction}
            height={30}
          />
          <span className="player__time">{formatDuration(player.duration || current.duration)}</span>
        </div>
      </div>

      <div className="player__right">
        <button
          type="button"
          className="iconbtn player__btn--mute"
          aria-label={player.muted ? 'Включить звук' : 'Выключить звук'}
          onClick={player.toggleMute}
        >
          <Icon name={player.muted || player.volume === 0 ? 'mute' : 'volume'} size={18} />
        </button>
        <input
          className="volume"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={player.muted ? 0 : player.volume}
          aria-label="Громкость"
          onChange={(event) => player.setVolume(Number(event.target.value))}
        />
        <button
          type="button"
          className="iconbtn player__btn--expand"
          aria-label="Развернуть плеер"
          aria-expanded={expanded}
          onClick={() => setExpanded(true)}
        >
          <span className="player__expandIcon">
            <Icon name="chevronDown" size={19} />
          </span>
        </button>
        <button
          type="button"
          className="iconbtn player__btn--effects"
          aria-label="Менеджер звуковых эффектов"
          title="Менеджер звуковых эффектов (DSP)"
          aria-expanded={player.effectsOpen}
          onClick={() => player.setEffectsOpen(true)}
        >
          <Icon name="sliders" size={18} />
        </button>
        <button
          type="button"
          className="iconbtn player__btn--queue"
          aria-label="Очередь воспроизведения"
          aria-expanded={player.queueOpen}
          onClick={() => player.setQueueOpen(!player.queueOpen)}
        >
          <Icon name="queue" size={19} />
        </button>
      </div>

      <NowPlaying open={expanded} onClose={() => setExpanded(false)} />
      <EffectsModal />
    </div>
  );
}

export function QueueDrawer() {
  const player = usePlayer();
  const drawerRef = useRef<HTMLElement>(null);
  const { queueOpen, setQueueOpen } = player;

  /* Escape закрывает очередь, но только если поверх неё нет другого окна. */
  useEffect(() => {
    if (!queueOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isTopDialog(drawerRef.current)) setQueueOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [queueOpen, setQueueOpen]);

  if (!queueOpen) return null;

  return (
    <>
      <div className="drawer__backdrop" onClick={() => setQueueOpen(false)} />
      <aside
        ref={drawerRef}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Очередь воспроизведения"
      >
        <header className="drawer__head">
          <div>
            <h2>Очередь</h2>
            <p>{player.queue.length} треков · {formatBytes(player.queue.reduce((sum, t) => sum + t.size, 0))}</p>
          </div>
          <button
            type="button"
            className="iconbtn"
            aria-label="Закрыть очередь"
            onClick={() => player.setQueueOpen(false)}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="drawer__list" role="list">
          {player.queue.map((track, index) => {
            const isCurrent = player.current?.id === track.id;
            return (
              <div
                key={`${track.id}-${index}`}
                className={`drawer__row${isCurrent ? ' is-current' : ''}`}
                role="listitem"
                aria-current={isCurrent ? 'true' : undefined}
              >
                <button
                  type="button"
                  className="drawer__main"
                  aria-label={`Играть ${track.title} — ${track.artist}`}
                  onClick={() => player.playQueue(player.queue, index)}
                >
                  <span className="drawer__num">{isCurrent ? <Icon name="play" size={12} /> : index + 1}</span>
                  <Cover track={track} size={36} />
                  <span className="drawer__meta">
                    <span className="drawer__title">{track.title}</span>
                    <span className="drawer__artist">{track.artist}</span>
                  </span>
                  <span className="drawer__time">{formatDuration(track.duration)}</span>
                </button>
                <button
                  type="button"
                  className="iconbtn"
                  aria-label="Убрать из очереди"
                  onClick={() => player.removeFromQueue(track.id)}
                >
                  <Icon name="close" size={15} />
                </button>
              </div>
            );
          })}
        </div>
      </aside>
    </>
  );
}
