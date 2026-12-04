import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatBytes, formatDuration } from '@vision/shared';
import { api, IS_LOCAL_MODE } from '../api';
import { trapDialogTab } from '../keyboard';
import { artistHref } from '../listener/music';
import { ensureMedia, getDownloadUrl, getMedia, invalidateMedia } from '../media';
import {
  cacheTrack, isTrackCached, offlineSupported, removeTrackCopy, useOffline,
} from '../offline';
import { isPlayerBusy, playerStatusText } from '../player-status';
import { announceReplica, withdrawReplica } from '../seeds';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Cover, Icon, useToast, Waveform, hashHue } from '../ui';
import { ShareModal } from './ShareModal';

/**
 * Полноэкранный плеер (этап F, ADR-0025): разворачивает обложку-фон, крупную
 * волну, состояния загрузки / буферизации / ошибки, громкость, быстрый переход
 * к артисту и следующие треки из очереди.
 *
 * Рендерится **порталом в `body`**, потому что у `.player` стоит
 * `backdrop-filter: blur(...)`, который делает элемент containing block для
 * `position: fixed` (см. `now-playing.test.ts`).
 */
export function NowPlaying({ open, onClose }: { open: boolean; onClose: () => void }) {
  const player = usePlayer();
  const { patchTrack } = useLibrary();
  const { push } = useToast();
  const [downloading, setDownloading] = useState<number | 'start' | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const touchStart = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useOffline();

  const current = player.current;

  useEffect(() => {
    if (!open) {
      setShareOpen(false);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      // если поверх открыта ссылка на трек, Escape закрывает только её
      if (event.key === 'Escape' && !shareOpen) onClose();
      if (!shareOpen) trapDialogTab(event, dialogRef.current);
    };
    document.addEventListener('keydown', onKey);
    // пока полный экран открыт, страница под ним не ездит
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose, shareOpen]);

  if (!open || !current) return null;

  const media = getMedia(current.id);
  const duration = player.duration || current.duration || 0;
  const progress = duration > 0 ? Math.min(1, player.position / duration) : 0;
  const hue = hashHue(current.title + current.id);
  const cached = isTrackCached(current);
  const canOffline = offlineSupported() && !IS_LOCAL_MODE;
  const busy = isPlayerBusy(player.status);
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const statusText = playerStatusText(player.status, player.error, online);
  const upcoming = player.queue.slice(player.index + 1, player.index + 4);

  const toggleLike = async () => {
    try {
      const updated = await api.setLiked(current.id, !current.liked);
      patchTrack(current.id, { liked: updated.liked });
      player.replaceTrack(updated);
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось обновить лайк', 'error');
    }
  };

  const toggleOffline = async () => {
    if (downloading !== null) return;
    if (cached) {
      await removeTrackCopy(current);
      void withdrawReplica(current);
      push('Офлайн-копия удалена');
      return;
    }
    try {
      setDownloading('start');
      await ensureMedia([current.id]);
      const url = getDownloadUrl(current.id);
      if (!url) throw new Error('Ссылка на файл ещё не готова');
      const entry = await cacheTrack(current, url, {
        onProgress: (ratio) => setDownloading(ratio === null ? 'start' : Math.round(ratio * 100)),
      });
      void announceReplica(current);
      push(`Копия готова: ${formatBytes(entry.bytes)}`);
    } catch (error) {
      push(error instanceof Error ? error.message : 'Не удалось сохранить копию', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const refreshLink = async () => {
    invalidateMedia(current.id);
    await ensureMedia([current.id]);
    push('Ссылка обновлена');
  };

  const artistLink = artistHref(current.artist);

  const content = (
    <div ref={dialogRef} className="np" role="dialog" aria-modal="true" aria-label={`Плеер: ${current.title}`}>
      <div
        className="np__backdrop"
        aria-hidden="true"
        style={{
          background: media?.cover
            ? `linear-gradient(180deg, rgba(var(--bg-rgb), .42), rgba(var(--bg-rgb), .92)), url("${media.cover}")`
            : `radial-gradient(960px 640px at 50% 0%, hsl(${hue} 60% 22%), var(--bg) 72%)`,
          backgroundSize: media?.cover ? 'cover' : undefined,
          backgroundPosition: media?.cover ? `${(progress * 100).toFixed(2)}% 50%` : undefined,
          transition: 'background-position 0.25s linear',
        }}
      />

      <div
        className="np__sheet"
        onTouchStart={(event) => {
          touchStart.current = event.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current;
          const end = event.changedTouches[0]?.clientY ?? null;
          touchStart.current = null;
          if (start !== null && end !== null && end - start > 90) onClose();
        }}
      >
        <header className="np__top">
          <button type="button" className="np__round" aria-label="Свернуть плеер" onClick={onClose}>
            <Icon name="chevronDown" size={20} />
          </button>
          <span className="np__label">
            Сейчас играет · {player.index + 1} из {Math.max(1, player.queue.length)}
          </span>
          <div className="np__topActions">
            <button
              type="button"
              className="np__round"
              aria-label={cached ? 'Удалить офлайн-копию' : 'Скачать офлайн'}
              onClick={() => void toggleOffline()}
              disabled={!canOffline || downloading !== null}
              title={canOffline ? undefined : 'Офлайн-копии недоступны в этом режиме'}
            >
              {downloading !== null ? (
                <span className="np__percent">{downloading === 'start' ? '…' : `${downloading}%`}</span>
              ) : (
                <Icon name={cached ? 'check' : 'download'} size={18} />
              )}
            </button>
            <button
              type="button"
              className="np__round"
              aria-label="Очередь воспроизведения"
              onClick={() => {
                // очередь — отдельная панель поверх списка: полный экран уступает ей место
                onClose();
                player.setQueueOpen(true);
              }}
            >
              <Icon name="queue" size={18} />
            </button>
            <button
              type="button"
              className="np__round"
              aria-label="Менеджер звуковых эффектов"
              title="Менеджер звуковых эффектов (DSP)"
              onClick={() => player.setEffectsOpen(true)}
            >
              <Icon name="sliders" size={18} />
            </button>
            {!IS_LOCAL_MODE && (
              <button type="button" className="np__round" aria-label="Поделиться ссылкой" onClick={() => setShareOpen(true)}>
                <Icon name="share" size={18} />
              </button>
            )}
          </div>
        </header>

        <div className={`np__cover${player.playing ? ' is-playing' : ''}`}>
          <Cover track={current} size={300} />
        </div>

        <div className="np__meta">
          <h1 className="np__title">{current.title}</h1>
          <p className="np__artist">
            {artistLink ? (
              <a
                className="np__artistLink"
                href={artistLink}
                onClick={onClose}
              >
                {current.artist}
              </a>
            ) : (
              current.artist
            )}
            {current.album ? (
              <>
                {' — '}
                <a className="np__artistLink" href="#/library?tab=albums" onClick={onClose}>
                  {current.album}
                </a>
              </>
            ) : null}
          </p>
          {current.description && <p className="np__description">{current.description}</p>}
          <div className="np__badges">
            {cached && <span className="pill">офлайн-копия</span>}
            {IS_LOCAL_MODE && <span className="pill">в браузере</span>}
            {current.genre && (
              <a className="pill" href={`#/library?genre=${encodeURIComponent(current.genre)}`} onClick={onClose}>
                {current.genre}
              </a>
            )}
            {current.available === false && <span className="pill pill--warn">нет источника</span>}
            {!online && !IS_LOCAL_MODE && <span className="pill pill--warn">нет сети</span>}
          </div>
        </div>

        {statusText && (
          <div className={`np__status${player.status === 'error' ? ' is-error' : ''}`} role="status">
            <span>{statusText}</span>
            {player.status === 'error' && (
              <button type="button" className="btn btn--small" onClick={player.retry}>
                <Icon name="repeat" size={14} />
                Повторить
              </button>
            )}
          </div>
        )}

        <div className="np__wave">
          <div className="np__times">
            <strong>{formatDuration(player.position)}</strong>
            <span>{formatDuration(duration)}</span>
          </div>
          <Waveform
            peaks={current.peaks}
            progress={progress}
            onSeek={player.seekFraction}
            height={96}
            timeAt={(fraction) => formatDuration(fraction * duration)}
          />
        </div>

        <div className="np__controls">
          <button
            type="button"
            className={`np__control${player.shuffle ? ' is-active' : ''}`}
            aria-label="Перемешивание"
            aria-pressed={player.shuffle}
            onClick={player.toggleShuffle}
          >
            <Icon name="shuffle" size={20} />
          </button>
          <button type="button" className="np__control" aria-label="Предыдущий трек" onClick={player.prev}>
            <Icon name="prev" size={26} />
          </button>
          <button
            type="button"
            className={`np__play${busy ? ' is-busy' : ''}`}
            aria-label={player.playing ? 'Пауза' : 'Играть'}
            aria-busy={busy || undefined}
            onClick={player.toggle}
          >
            <Icon name={player.playing ? 'pause' : 'play'} size={30} />
          </button>
          <button type="button" className="np__control" aria-label="Следующий трек" onClick={player.next}>
            <Icon name="next" size={26} />
          </button>
          <button
            type="button"
            className={`np__control${player.repeat !== 'off' ? ' is-active' : ''}`}
            aria-label={player.repeat === 'one' ? 'Повтор трека' : player.repeat === 'all' ? 'Повтор очереди' : 'Повтор выключен'}
            aria-pressed={player.repeat !== 'off'}
            onClick={player.cycleRepeat}
          >
            <Icon name={player.repeat === 'one' ? 'repeatOne' : 'repeat'} size={20} />
          </button>
        </div>

        <footer className="np__foot">
          <button type="button" className="np__ghost" onClick={() => player.seek(Math.max(0, player.position - 15))}>
            −15 с
          </button>
          <button
            type="button"
            className={`np__ghost${current.liked ? ' is-active' : ''}`}
            aria-label={current.liked ? 'Убрать лайк' : 'Поставить лайк'}
            aria-pressed={current.liked}
            onClick={() => void toggleLike()}
          >
            <Icon name="heart" size={18} />
          </button>
          <div className="np__volume" role="group" aria-label="Громкость">
            <button
              type="button"
              className="iconbtn"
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
              aria-label="Уровень громкости"
              onChange={(event) => player.setVolume(Number(event.target.value))}
            />
          </div>
          <button type="button" className="np__ghost" onClick={() => player.seek(player.position + 15)}>
            +15 с
          </button>
        </footer>

        {upcoming.length > 0 && (
          <section className="np__upNext" aria-label="Далее в очереди">
            <div className="np__upNextHead">
              <span>Далее в очереди</span>
              <button
                type="button"
                className="np__link"
                onClick={() => {
                  onClose();
                  player.setQueueOpen(true);
                }}
              >
                Вся очередь ({player.queue.length})
              </button>
            </div>
            <div className="np__upNextList">
              {upcoming.map((track, offset) => (
                <button
                  key={`${track.id}-${offset}`}
                  type="button"
                  className="np__upNextItem"
                  onClick={() => player.playQueue(player.queue, player.index + 1 + offset)}
                >
                  <Cover track={track} size={34} />
                  <span className="np__upNextMeta">
                    <strong>{track.title}</strong>
                    <small>{track.artist}</small>
                  </span>
                  <span className="np__upNextTime">{formatDuration(track.duration)}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <p className="np__hint">
          Волна — реальные пики трека: клик или перетаскивание перематывает. Esc закрывает, свайп вниз сворачивает.
          {!IS_LOCAL_MODE && (
            <>
              {' '}
              <button type="button" className="np__link" onClick={() => void refreshLink()}>
                обновить ссылку
              </button>
            </>
          )}
        </p>
      </div>

      {shareOpen && <ShareModal target={{ kind: 'track', track: current }} onClose={() => setShareOpen(false)} />}
    </div>
  );

  // Портал обязателен: см. комментарий к компоненту (backdrop-filter панели).
  return createPortal(content, document.body);
}
