/**
 * Состояния плеера (ТЗ, часть I, §7; этап C, ADR-0025).
 *
 * Аудиоэлемент сообщает факты («метаданных ещё нет», «данных не хватает»,
 * «источник сломался»), а интерфейс показывает одно из состояний. Логика
 * вынесена отдельно от `state/player.tsx`, чтобы её можно было проверить без
 * браузера и без настоящего `<audio>`.
 */

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';

export type PlayerStatusInput = {
  hasTrack: boolean;
  loading: boolean;
  buffering: boolean;
  playing: boolean;
  error: string | null;
};

export function derivePlayerStatus(input: PlayerStatusInput): PlayerStatus {
  if (!input.hasTrack) return 'idle';
  if (input.error) return 'error';
  if (input.loading) return 'loading';
  if (input.buffering) return 'buffering';
  return input.playing ? 'playing' : 'paused';
}

/**
 * Подпись состояния для строки плеера. `null` — состояние не требует текста:
 * в этот момент показывается артист.
 */
export function playerStatusText(status: PlayerStatus, error: string | null, online: boolean): string | null {
  switch (status) {
    case 'idle':
    case 'playing':
    case 'paused':
      return null;
    case 'loading':
      return 'Загрузка…';
    case 'buffering':
      return 'Буферизация…';
    case 'error':
      if (!online) return 'Нет сети — трек не загружен';
      return error ?? 'Не удалось загрузить трек';
  }
}

/** Состояния, в которых кнопка воспроизведения занята и показывает индикатор. */
export function isPlayerBusy(status: PlayerStatus): boolean {
  return status === 'loading' || status === 'buffering';
}
