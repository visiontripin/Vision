import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Track } from '@vision/shared';
import { buildWave, DEFAULT_WAVE, isWaveMood, type WaveMood, type WaveSettings } from '../listener/music';
import { useLibrary } from './library';
import { usePlayer } from './player';

/**
 * «Моя волна» (этап D, ADR-0025).
 *
 * Волна — это очередь, собранная из библиотеки по понятным правилам. Никакого
 * отдельного движка рекомендаций нет: настроение и жанры — фильтры по полям
 * трека, а воспроизведение — обычный `playQueue`. Поэтому волна либо играет
 * по-настоящему, либо честно говорит, что под настройки ничего не нашлось.
 */

const SAVED_KEY = 'vision.wave';

function readSettings(): WaveSettings {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return DEFAULT_WAVE;
    const parsed = JSON.parse(raw) as Partial<WaveSettings> | null;
    const mood = isWaveMood(parsed?.mood) ? parsed.mood : DEFAULT_WAVE.mood;
    const genres = Array.isArray(parsed?.genres)
      ? parsed.genres.filter((genre): genre is string => typeof genre === 'string')
      : [];
    return { mood, genres };
  } catch {
    /* приватный режим или испорченная запись — настройки по умолчанию */
    return DEFAULT_WAVE;
  }
}

function saveSettings(settings: WaveSettings) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(settings));
  } catch {
    /* приватный режим: настройки живут до закрытия вкладки */
  }
}

type WaveValue = {
  settings: WaveSettings;
  setMood: (mood: WaveMood) => void;
  toggleGenre: (genre: string) => void;
  clearGenres: () => void;
  reset: () => void;
  /** Собрать волну заново (новый порядок) и начать воспроизведение. */
  start: () => boolean;
  /** Начать с конкретного места предпросмотра — порядок не перемешивается. */
  playFrom: (index: number) => void;
  /** Выключить волну: музыка останавливается, поток больше не считается волной. */
  stop: () => void;
  /** В эфире: играет трек из собранного потока. */
  onAir: boolean;
  /** Собранный поток, если волна в эфире. */
  stream: Track[];
  /** Настройки, по которым поток собран: объяснения в списке берутся из них. */
  streamSettings: WaveSettings | null;
  /** Что получится по текущим настройкам — до запуска. */
  preview: Track[];
};

const WaveContext = createContext<WaveValue | null>(null);

export function WaveProvider({ children }: { children: ReactNode }) {
  const { tracks } = useLibrary();
  const player = usePlayer();
  const [settings, setSettings] = useState<WaveSettings>(readSettings);
  const [streamIds, setStreamIds] = useState<string[]>([]);
  const [streamSettings, setStreamSettings] = useState<WaveSettings | null>(null);
  const [seed, setSeed] = useState(1);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const preview = useMemo(() => buildWave(tracks, settings, 0), [tracks, settings]);

  const setMood = useCallback((mood: WaveMood) => {
    setSettings((prev) => (prev.mood === mood ? prev : { ...prev, mood }));
  }, []);

  const toggleGenre = useCallback((genre: string) => {
    setSettings((prev) => ({
      ...prev,
      genres: prev.genres.includes(genre) ? prev.genres.filter((item) => item !== genre) : [...prev.genres, genre],
    }));
  }, []);

  const clearGenres = useCallback(() => setSettings((prev) => (prev.genres.length ? { ...prev, genres: [] } : prev)), []);

  const reset = useCallback(() => setSettings(DEFAULT_WAVE), []);

  const start = useCallback(() => {
    const list = buildWave(tracks, settings, seed);
    if (!list.length) return false;
    player.playQueue(list, 0);
    setStreamIds(list.map((track) => track.id));
    setStreamSettings(settings);
    setSeed((value) => value + 1);
    return true;
  }, [tracks, settings, seed, player]);

  const playFrom = useCallback(
    (index: number) => {
      if (!preview.length) return;
      player.playQueue(preview, index);
      setStreamIds(preview.map((track) => track.id));
      setStreamSettings(settings);
    },
    [preview, settings, player]
  );

  const stop = useCallback(() => {
    setStreamIds([]);
    setStreamSettings(null);
    // при ошибке toggle() повторил бы загрузку — выключение не должно запускать музыку
    if (player.playing && !player.error) player.toggle();
  }, [player]);

  const onAir = useMemo(
    () => Boolean(player.current && streamIds.includes(player.current.id)),
    [player.current, streamIds]
  );
  const activeStreamSettings = onAir ? streamSettings : null;

  const value = useMemo(
    () => ({
      settings,
      setMood,
      toggleGenre,
      clearGenres,
      reset,
      start,
      playFrom,
      stop,
      onAir,
      stream: onAir ? player.queue : [],
      streamSettings: activeStreamSettings,
      preview,
    }),
    [
      settings, setMood, toggleGenre, clearGenres, reset, start, playFrom, stop,
      onAir, player.queue, activeStreamSettings, preview,
    ]
  );

  return <WaveContext.Provider value={value}>{children}</WaveContext.Provider>;
}

export function useWave(): WaveValue {
  const ctx = useContext(WaveContext);
  if (!ctx) throw new Error('useWave must be used inside WaveProvider');
  return ctx;
}
