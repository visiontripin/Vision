import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import type { Track } from '@vision/shared';
import { api } from '../api';
import { ensureMedia, getMedia, invalidateMedia } from '../media';
import { offlinePlayable } from '../offline';
import { isInteractiveTarget } from '../keyboard';
import { derivePlayerStatus, type PlayerStatus } from '../player-status';
import { useLibrary } from './library';
import {
  DEFAULT_EFFECTS_STATE,
  EQ_FREQUENCIES,
  loadEffectsState,
  saveEffectsState,
  type SoundEffectsState,
} from '../effects';

export type RepeatMode = 'off' | 'all' | 'one';

const SAVED_KEY = 'vision.player';

type SavedState = {
  id: string | null;
  position: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  muted: boolean;
};

type PlayerValue = {
  queue: Track[];
  index: number;
  current: Track | null;
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  queueOpen: boolean;
  /** Состояние плеера для интерфейса (ТЗ, часть I, §7). */
  status: PlayerStatus;
  /** Текст ошибки загрузки текущего трека, если она есть. */
  error: string | null;
  /** Повторить загрузку текущего трека: заново подписать ссылку и перезапустить. */
  retry: () => void;
  play: (track: Track, list?: Track[]) => void;
  /** Воспроизведение с сохранённой позиции — для «Продолжить слушать». */
  playAt: (track: Track, list: Track[] | undefined, position: number) => void;
  playQueue: (list: Track[], startIndex?: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  seekFraction: (fraction: number) => void;
  setVolume: (value: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setQueueOpen: (open: boolean) => void;
  removeFromQueue: (id: string) => void;
  moveInQueue: (from: number, to: number) => void;
  clearQueue: () => void;
  clearUpcoming: () => void;
  replaceTrack: (track: Track) => void;
  effects: SoundEffectsState;
  effectsOpen: boolean;
  setEffectsOpen: (open: boolean) => void;
  setEffects: (updater: SoundEffectsState | ((prev: SoundEffectsState) => SoundEffectsState)) => void;
  resetEffects: () => void;
};

const PlayerContext = createContext<PlayerValue | null>(null);

function readSaved(): SavedState | null {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    return {
      id: typeof parsed.id === 'string' ? parsed.id : null,
      position: Number(parsed.position) || 0,
      volume: typeof parsed.volume === 'number' ? Math.min(1, Math.max(0, parsed.volume)) : 0.9,
      shuffle: Boolean(parsed.shuffle),
      repeat: parsed.repeat === 'one' || parsed.repeat === 'all' ? parsed.repeat : 'off',
      muted: Boolean(parsed.muted),
    };
  } catch {
    return null;
  }
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { tracks, patchTrack } = useLibrary();

  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [queueOpen, setQueueOpen] = useState(false);
  /* Факты от аудиоэлемента, из которых складывается статус (см. player-status.ts). */
  const [loading, setLoading] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Растёт при ручном повторе: эффект смены трека отрабатывает ещё раз. */
  const [reloadTick, setReloadTick] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingRef = useRef(playing);
  const currentIdRef = useRef<string | null>(null);
  const pendingSeek = useRef(0);
  const counted = useRef(new Set<string>());
  const restored = useRef(false);
  const lastPersist = useRef(0);
  const endedRef = useRef<() => void>(() => {});
  const retried = useRef(new Set<string>());

  const current = queue[index] ?? null;
  const currentId = current?.id ?? null;

  playingRef.current = playing;
  currentIdRef.current = currentId;

  /* ---- единственный аудио-элемент на приложение ---- */
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.volume = 0.9;
    audioRef.current = audio;

    const onTime = () => setPosition(audio.currentTime);
    const onDuration = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onLoaded = () => {
      if (pendingSeek.current > 0) {
        try {
          audio.currentTime = pendingSeek.current;
        } catch {
          /* метаданные ещё не готовы */
        }
        pendingSeek.current = 0;
      }
      onDuration();
      setLoading(false);
    };
    /** Ошибка источника: показываем её, только если это всё ещё текущий трек. */
    const fail = (id: string, message: string) => {
      if (currentIdRef.current && id !== currentIdRef.current) return;
      setError(message);
      setLoading(false);
      setBuffering(false);
      setPlaying(false);
    };
    const onLoadStart = () => {
      setLoading(true);
      setError(null);
    };
    const onWaiting = () => setBuffering(true);
    const onPlaying = () => setBuffering(false);
    const onEnded = () => {
      setBuffering(false);
      endedRef.current();
    };
    const onError = () => {
      const id = audio.dataset.trackId;
      if (!id) return;
      // подпись могла истечь (вкладка спала) — переподписываем один раз
      if (retried.current.has(id)) {
        fail(id, 'Не удалось загрузить трек');
        return;
      }
      retried.current.add(id);
      invalidateMedia(id);
      void ensureMedia([id])
        .then(() => {
          const fresh = getMedia(id)?.stream;
          if (!fresh) {
            fail(id, 'Не удалось получить ссылку на трек');
            return;
          }
          const at = audio.currentTime;
          audio.src = fresh;
          audio.load();
          if (at > 0) {
            try {
              audio.currentTime = at;
            } catch {
              /* noop */
            }
          }
          if (playingRef.current) audio.play().catch(() => setPlaying(false));
        })
        .catch(() => fail(id, 'Не удалось загрузить трек'));
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => {
      setPlaying(false);
      setBuffering(false);
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('durationchange', onDuration);
    audio.addEventListener('loadstart', onLoadStart);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);

    return () => {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('durationchange', onDuration);
      audio.removeEventListener('loadstart', onLoadStart);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audioRef.current = null;
    };
  }, []);

  /* ---- смена трека ---- */
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentId) return;
    if (audio.dataset.trackId === currentId) return;

    let cancelled = false;
    setError(null);
    setBuffering(false);
    setLoading(true);

    const fail = (message: string) => {
      if (cancelled) return;
      setError(message);
      setLoading(false);
      setBuffering(false);
      setPlaying(false);
    };

    const attach = async () => {
      try {
        // ссылки подписанные и короткоживущие — берём свежую перед загрузкой
        await ensureMedia([currentId]);
        if (cancelled) return;
        const url = getMedia(currentId)?.stream;
        if (!url) {
          fail(
            current?.available === false
              ? 'Ни одно устройство сейчас не раздаёт этот файл'
              : 'Не удалось получить ссылку на трек',
          );
          return;
        }
        retried.current.delete(currentId);
        audio.dataset.trackId = currentId;
        // офлайн-копия важнее сети: играем без запросов и без трафика
        const cached = await offlinePlayable(current).catch(() => null);
        if (cancelled) return;
        audio.src = cached ?? url;
        audio.load();
        setPosition(0);
        setDuration(current?.duration ?? 0);
        if (playingRef.current) audio.play().catch(() => setPlaying(false));
      } catch {
        fail('Не удалось получить ссылку на трек');
      }
    };

    void attach();

    if (!counted.current.has(currentId)) {
      counted.current.add(currentId);
      api
        .registerPlay(currentId)
        .then(() => patchTrack(currentId, { plays: (current?.plays ?? 0) + 1 }))
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, reloadTick]);

  /* ---- очередь опустела: плеер без трека, состояния сброшены ---- */
  useEffect(() => {
    if (currentId) return;
    setLoading(false);
    setBuffering(false);
    setError(null);
  }, [currentId]);

  /* ---- прогрев следующего трека (первые 256 КБ в HTTP-кэш) ---- */
  useEffect(() => {
    if (!currentId || !playing || !queue.length) return;
    const next = queue[(index + 1) % queue.length];
    if (!next || next.id === currentId) return;

    let cancelled = false;
    void ensureMedia([next.id]).then(async () => {
      if (cancelled) return;
      // уже скачано офлайн — греть нечего
      if (await offlinePlayable(next).catch(() => null)) return;
      const url = getMedia(next.id)?.stream;
      if (!url) return;
      void fetch(url, { headers: { Range: 'bytes=0-262143' } }).catch(() => {});
    });

    return () => {
      cancelled = true;
    };
  }, [currentId, playing, queue, index]);

  /* ---- прогресс прослушивания (питает «Продолжить слушать») ---- */
  useEffect(() => {
    if (!currentId || !playing) return;
    let alive = true;

    const report = (completed = false) => {
      if (!alive) return;
      const audio = audioRef.current;
      const pos = audio?.currentTime ?? 0;
      if (pos < 2) return;
      const total = Number.isFinite(audio?.duration) ? (audio?.duration ?? 0) : duration;
      api.listen(currentId, { position: pos, duration: total, completed }).catch(() => {});
    };

    const timer = window.setInterval(() => report(), 10000);
    return () => {
      alive = false;
      window.clearInterval(timer);
      report(position > 0 && duration > 0 && position / duration > 0.9);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, playing]);

  /* ---- play / pause ---- */
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentId) return;
    if (playing) {
      audio.play().catch(() => setPlaying(false));
    } else {
      audio.pause();
    }
  }, [playing, currentId]);

  /* ---- громкость ---- */
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.volume = muted ? 0 : volume;
  }, [volume, muted]);

  /* ---- восстановление сессии ---- */
  useEffect(() => {
    if (restored.current || !audioRef.current || tracks.length === 0) return;
    restored.current = true;
    const saved = readSaved();
    if (!saved) {
      setQueue(tracks);
      return;
    }
    setVolumeState(saved.volume);
    setShuffle(saved.shuffle);
    setRepeat(saved.repeat);
    setMuted(saved.muted);

    const startIndex = saved.id ? tracks.findIndex((t) => t.id === saved.id) : -1;
    setQueue(tracks);
    if (startIndex >= 0) {
      pendingSeek.current = saved.position;
      setIndex(startIndex);
    }
  }, [tracks]);

  /* ---- сохранение сессии ---- */
  useEffect(() => {
    const now = Date.now();
    if (now - lastPersist.current < 1500 && playing) return;
    lastPersist.current = now;
    const payload: SavedState = {
      id: currentId,
      position,
      volume,
      shuffle,
      repeat,
      muted,
    };
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(payload));
    } catch {
      /* приватный режим */
    }
  }, [currentId, position, volume, shuffle, repeat, muted, playing]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const max = Number.isFinite(audio.duration) ? audio.duration : duration;
    const value = Math.max(0, Math.min(max || 0, seconds));
    try {
      audio.currentTime = value;
    } catch {
      /* noop */
    }
    setPosition(value);
  }, [duration]);

  const seekFraction = useCallback(
    (fraction: number) => {
      const total = duration || current?.duration || 0;
      if (total > 0) seek(fraction * total);
    },
    [duration, current?.duration, seek]
  );

  const play = useCallback(
    (track: Track, list?: Track[]) => {
      if (list && list.length) {
        setQueue(list);
        setIndex(Math.max(0, list.findIndex((t) => t.id === track.id)));
      } else {
        const existing = queue.findIndex((t) => t.id === track.id);
        if (existing >= 0) {
          setIndex(existing);
        } else {
          setQueue([...queue, track]);
          setIndex(queue.length);
        }
      }
      setQueueOpen(false);
      setPlaying(true);
    },
    [queue]
  );

  const playAt = useCallback(
    (track: Track, list: Track[] | undefined, position: number) => {
      pendingSeek.current = Math.max(0, position);
      if (list && list.length) {
        setQueue(list);
        setIndex(Math.max(0, list.findIndex((t) => t.id === track.id)));
      } else {
        setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
      }
      setQueueOpen(false);
      setPlaying(true);
    },
    []
  );

  const playQueue = useCallback((list: Track[], startIndex = 0) => {
    if (!list.length) return;
    setQueue(list);
    setIndex(Math.min(Math.max(0, startIndex), list.length - 1));
    setPlaying(true);
  }, []);

  /**
   * Повторить загрузку текущего трека: заново подписать ссылку и перезапустить
   * источник с той же позиции. Счётчик прослушиваний не увеличивается.
   */
  const retry = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentId) return;
    retried.current.delete(currentId);
    invalidateMedia(currentId);
    pendingSeek.current = audio.currentTime > 0 ? audio.currentTime : 0;
    delete audio.dataset.trackId;
    setReloadTick((tick) => tick + 1);
  }, [currentId]);

  const toggle = useCallback(() => {
    if (!currentId) {
      if (tracks.length) playQueue(tracks, 0);
      return;
    }
    // после ошибки кнопка воспроизведения повторяет загрузку
    if (error) {
      retry();
      return;
    }
    setPlaying((p) => !p);
  }, [currentId, tracks, playQueue, error, retry]);

  const next = useCallback(
    (auto = false) => {
      if (!queue.length) return;
      if (auto && repeat === 'one') {
        seek(0);
        return;
      }
      let target: number;
      if (shuffle && queue.length > 1) {
        do {
          target = Math.floor(Math.random() * queue.length);
        } while (target === index);
      } else {
        target = index + 1;
        if (target >= queue.length) {
          if (auto && repeat !== 'all') {
            setPlaying(false);
            seek(0);
            return;
          }
          target = 0;
        }
      }
      setIndex(target);
      setPlaying(true);
    },
    [queue, index, repeat, shuffle, seek]
  );

  const prev = useCallback(() => {
    if (!queue.length) return;
    if (position > 3) {
      seek(0);
      return;
    }
    setIndex((i) => (i - 1 + queue.length) % queue.length);
    setPlaying(true);
  }, [queue.length, position, seek]);

  endedRef.current = () => next(true);

  /* ---- клавиатура ---- */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // Space и стрелки на кнопке, ссылке, поле или ползунке принадлежат этому элементу
      if (isInteractiveTarget(event.target)) return;

      if (event.code === 'Space') {
        event.preventDefault();
        toggle();
      } else if (event.key === 'ArrowRight' && event.shiftKey) {
        next();
      } else if (event.key === 'ArrowLeft' && event.shiftKey) {
        prev();
      } else if (event.key === 'ArrowRight') {
        seek((audioRef.current?.currentTime ?? 0) + 5);
      } else if (event.key === 'ArrowLeft') {
        seek((audioRef.current?.currentTime ?? 0) - 5);
      } else if (event.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, next, prev, seek]);

  /* ---- системные медиа-контролы ---- */
  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.title,
        artist: current.artist,
        album: current.album ?? '',
      });
      navigator.mediaSession.setActionHandler('play', () => setPlaying(true));
      navigator.mediaSession.setActionHandler('pause', () => setPlaying(false));
      navigator.mediaSession.setActionHandler('nexttrack', () => next());
      navigator.mediaSession.setActionHandler('previoustrack', () => prev());
    } catch {
      /* частичная поддержка */
    }
  }, [current, next, prev]);

  const setVolume = useCallback((value: number) => {
    setVolumeState(Math.max(0, Math.min(1, value)));
    setMuted(false);
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);
  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(
    () => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off')),
    []
  );

  const removeFromQueue = useCallback(
    (id: string) => {
      setQueue((prev) => {
        const removeIndex = prev.findIndex((t) => t.id === id);
        if (removeIndex < 0) return prev;
        const nextQueue = prev.filter((t) => t.id !== id);
        if (removeIndex < index) setIndex((i) => Math.max(0, i - 1));
        else if (removeIndex === index) {
          setIndex((i) => Math.min(i, Math.max(0, nextQueue.length - 1)));
          if (!nextQueue.length) setPlaying(false);
        }
        return nextQueue;
      });
    },
    [index]
  );

  const moveInQueue = useCallback(
    (from: number, to: number) => {
      setQueue((prev) => {
        if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
        const nextQueue = [...prev];
        const [moved] = nextQueue.splice(from, 1);
        nextQueue.splice(to, 0, moved);
        setIndex((curr) => {
          if (curr === from) return to;
          if (from < curr && to >= curr) return curr - 1;
          if (from > curr && to <= curr) return curr + 1;
          return curr;
        });
        return nextQueue;
      });
    },
    []
  );

  const clearQueue = useCallback(() => {
    setPlaying(false);
    setQueue([]);
    setIndex(0);
    setQueueOpen(false);
  }, []);

  const clearUpcoming = useCallback(() => {
    setQueue((prev) => (prev.length ? prev.slice(0, index + 1) : prev));
  }, [index]);

  const replaceTrack = useCallback((track: Track) => {
    setQueue((prev) => prev.map((t) => (t.id === track.id ? track : t)));
  }, []);

  /* ---- Менеджер звуковых эффектов (AIMP-style DSP) ---- */
  const [effects, setEffectsState] = useState<SoundEffectsState>(() => loadEffectsState());
  const [effectsOpen, setEffectsOpen] = useState(false);

  const setEffects = useCallback(
    (updater: SoundEffectsState | ((prev: SoundEffectsState) => SoundEffectsState)) => {
      setEffectsState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        saveEffectsState(next);
        return next;
      });
    },
    []
  );

  const resetEffects = useCallback(() => {
    const fresh: SoundEffectsState = {
      ...DEFAULT_EFFECTS_STATE,
      eqBands: [...DEFAULT_EFFECTS_STATE.eqBands],
    };
    saveEffectsState(fresh);
    setEffectsState(fresh);
  }, []);

  const dspRef = useRef<{
    ctx: AudioContext;
    bass: BiquadFilterNode;
    eq: BiquadFilterNode[];
    delay: DelayNode;
    delayGain: GainNode;
    reverbGain: GainNode;
    flangerGain: GainNode;
    chorusGain: GainNode;
    ll: GainNode;
    lr: GainNode;
    rl: GainNode;
    rr: GainNode;
    panner: StereoPannerNode;
    preamp: GainNode;
  } | null>(null);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const baseRate = Math.max(0.5, Math.min(2, (effects.speed / 100) * (effects.tempo / 100)));
    const pitchFactor = Math.pow(2, effects.pitch / 12);
    if ('preservesPitch' in audio) {
      audio.preservesPitch = effects.pitch === 0;
    }
    audio.playbackRate = Math.max(0.25, Math.min(4, baseRate * (effects.pitch === 0 ? 1 : pitchFactor)));

    if (!dspRef.current && playing) {
      try {
        const Ctor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (typeof Ctor === 'function') {
          const ctx = new Ctor();
          const source = ctx.createMediaElementSource(audio);
          const bass = ctx.createBiquadFilter();
          bass.type = 'lowshelf';
          bass.frequency.value = 90;

          const eq = EQ_FREQUENCIES.map((freq) => {
            const filter = ctx.createBiquadFilter();
            filter.type = 'peaking';
            filter.frequency.value = freq;
            filter.Q.value = 1.4;
            return filter;
          });

          // Эхо (Delay с обратной связью, как в AIMP/Image-Line)
          const delay = ctx.createDelay(1.0);
          delay.delayTime.value = 0.28;
          const delayFeedback = ctx.createGain();
          delayFeedback.gain.value = 0.42;
          delay.connect(delayFeedback);
          delayFeedback.connect(delay);
          const delayGain = ctx.createGain();
          delayGain.gain.value = 0;

          // Реверберация (Convolver с синтезированным импульсом)
          const convolver = ctx.createConvolver();
          const irLen = Math.floor(ctx.sampleRate * 2.2);
          const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
          for (let ch = 0; ch < 2; ch++) {
            const data = irBuf.getChannelData(ch);
            for (let i = 0; i < irLen; i++) {
              data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.2);
            }
          }
          convolver.buffer = irBuf;
          const reverbGain = ctx.createGain();
          reverbGain.gain.value = 0;

          // Фланжер (короткая задержка + LFO + обратная связь для гребенчатого фильтра)
          const flangerDelay = ctx.createDelay(0.05);
          flangerDelay.delayTime.value = 0.004;
          const flangerFeedback = ctx.createGain();
          flangerFeedback.gain.value = 0.65;
          flangerDelay.connect(flangerFeedback);
          flangerFeedback.connect(flangerDelay);
          const flangerLfo = ctx.createOscillator();
          flangerLfo.frequency.value = 0.35;
          const flangerDepth = ctx.createGain();
          flangerDepth.gain.value = 0.0028;
          flangerLfo.connect(flangerDepth);
          flangerDepth.connect(flangerDelay.delayTime);
          flangerLfo.start();
          const flangerGain = ctx.createGain();
          flangerGain.gain.value = 0;

          // Хорус (задержка ~20мс + LFO с глубиной 6мс)
          const chorusDelay = ctx.createDelay(0.05);
          chorusDelay.delayTime.value = 0.02;
          const chorusLfo = ctx.createOscillator();
          chorusLfo.frequency.value = 0.85;
          const chorusDepth = ctx.createGain();
          chorusDepth.gain.value = 0.006;
          chorusLfo.connect(chorusDepth);
          chorusDepth.connect(chorusDelay.delayTime);
          chorusLfo.start();
          const chorusGain = ctx.createGain();
          chorusGain.gain.value = 0;

          // Стереобаза и подавление голоса (Mid/Side матрица)
          const splitter = ctx.createChannelSplitter(2);
          const merger = ctx.createChannelMerger(2);
          const ll = ctx.createGain();
          const lr = ctx.createGain();
          const rl = ctx.createGain();
          const rr = ctx.createGain();
          splitter.connect(ll, 0);
          splitter.connect(lr, 1);
          splitter.connect(rl, 0);
          splitter.connect(rr, 1);
          ll.connect(merger, 0, 0);
          lr.connect(merger, 0, 0);
          rl.connect(merger, 0, 1);
          rr.connect(merger, 0, 1);

          const panner = ctx.createStereoPanner();
          const preamp = ctx.createGain();

          let head: AudioNode = source;
          head.connect(bass);
          head = bass;
          for (const band of eq) {
            head.connect(band);
            head = band;
          }

          // Сухой сигнал -> стереоматрица
          head.connect(splitter);
          // Параллельные посылы эффектов -> стереоматрица
          head.connect(delay);
          delay.connect(delayGain);
          delayGain.connect(splitter);

          head.connect(convolver);
          convolver.connect(reverbGain);
          reverbGain.connect(splitter);

          head.connect(flangerDelay);
          flangerDelay.connect(flangerGain);
          flangerGain.connect(splitter);

          head.connect(chorusDelay);
          chorusDelay.connect(chorusGain);
          chorusGain.connect(splitter);

          merger.connect(panner);
          panner.connect(preamp);
          preamp.connect(ctx.destination);

          dspRef.current = {
            ctx, bass, eq, delay, delayGain, reverbGain, flangerGain, chorusGain,
            ll, lr, rl, rr, panner, preamp,
          };
        }
      } catch {
        /* CORS или отсутствие Web Audio API — работаем через стандартный <audio> */
      }
    }

    const dsp = dspRef.current;
    if (dsp) {
      if (dsp.ctx.state === 'suspended' && playing) {
        dsp.ctx.resume().catch(() => {});
      }
      dsp.bass.gain.value = (effects.bass / 100) * 12;
      dsp.eq.forEach((band, i) => {
        band.gain.value = effects.eqEnabled ? effects.eqBands[i] ?? 0 : 0;
      });
      dsp.delayGain.gain.value = (effects.echo / 100) * 0.45;
      dsp.reverbGain.gain.value = (effects.reverb / 100) * 0.65;
      dsp.flangerGain.gain.value = (effects.flanger / 100) * 0.6;
      dsp.chorusGain.gain.value = (effects.chorus / 100) * 0.6;

      if (effects.vocalSuppress) {
        dsp.ll.gain.value = 0.7;
        dsp.lr.gain.value = -0.7;
        dsp.rl.gain.value = -0.7;
        dsp.rr.gain.value = 0.7;
      } else {
        const w = effects.stereoWidth / 100;
        dsp.ll.gain.value = (1 + w) / 2;
        dsp.lr.gain.value = (1 - w) / 2;
        dsp.rl.gain.value = (1 - w) / 2;
        dsp.rr.gain.value = (1 + w) / 2;
      }

      dsp.panner.pan.value = Math.max(-1, Math.min(1, effects.balance / 100));
      dsp.preamp.gain.value = Math.pow(10, effects.preamp / 20);
    }
  }, [effects, playing]);

  const status = derivePlayerStatus({ hasTrack: Boolean(current), loading, buffering, playing, error });

  const value = useMemo<PlayerValue>(
    () => ({
      queue, index, current, playing, position, duration, volume, muted, shuffle, repeat, queueOpen,
      status, error, retry,
      play, playAt, playQueue, toggle, next: () => next(false), prev, seek, seekFraction, setVolume, toggleMute,
      toggleShuffle, cycleRepeat, setQueueOpen, removeFromQueue, moveInQueue, clearQueue, clearUpcoming, replaceTrack,
      effects, effectsOpen, setEffectsOpen, setEffects, resetEffects,
    }),
    [queue, index, current, playing, position, duration, volume, muted, shuffle, repeat, queueOpen,
      status, error, retry,
      play, playAt, playQueue, toggle, next, prev, seek, seekFraction, setVolume, toggleMute, toggleShuffle,
      cycleRepeat, removeFromQueue, moveInQueue, clearQueue, clearUpcoming, replaceTrack,
      effects, effectsOpen, setEffects, resetEffects]
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}
