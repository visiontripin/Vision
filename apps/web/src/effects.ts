/**
 * Менеджер звуковых эффектов в стиле AIMP:
 * состояние DSP-эффектов, 10-полосного эквалайзера, громкости, сведения и удаления тишины.
 */

export type EffectsTab = 'effects' | 'equalizer' | 'volume' | 'mixing' | 'silence';

export type DspPluginId = 'none' | 'concert' | 'club' | 'warm_vinyl' | 'soft_bass';

export interface SoundEffectsState {
  // Вкладка «Звуковые эффекты»
  echo: number; // 0..100 (%)
  reverb: number; // 0..100 (%)
  flanger: number; // 0..100 (%)
  chorus: number; // 0..100 (%)
  bass: number; // 0..100 (%)
  stereoWidth: number; // 0..200 (%, 100 = норма)
  speed: number; // 50..200 (%, 100 = 1.0x)
  tempo: number; // 50..200 (%, 100 = 1.0x)
  pitch: number; // -12..12 (полутона, 0 = норма)
  dspPlugin: DspPluginId;
  vocalSuppress: boolean;
  fadeOnPause: boolean;
  fadeOnSeek: boolean;
  balance: number; // -100..100 (0 = центр)

  // Вкладка «Эквалайзер»
  eqEnabled: boolean;
  eqBands: number[]; // 10 полос: -12..12 dB

  // Вкладка «Громкость»
  preamp: number; // -12..12 dB
  normalize: boolean;

  // Вкладка «Сведение»
  crossfadeSeconds: number; // 0..12 сек

  // Вкладка «Удаление тишины»
  silenceTrim: boolean;
  silenceThresholdDb: number; // -60..-20 dB
}

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const DSP_PLUGINS: { id: DspPluginId; label: string }[] = [
  { id: 'none', label: '(отключено)' },
  { id: 'concert', label: 'Концертный зал' },
  { id: 'club', label: 'Клуб' },
  { id: 'warm_vinyl', label: 'Винил / Тёплый' },
  { id: 'soft_bass', label: 'Мягкий бас' },
];

export const DEFAULT_EFFECTS_STATE: SoundEffectsState = {
  echo: 0,
  reverb: 0,
  flanger: 0,
  chorus: 0,
  bass: 0,
  stereoWidth: 100,
  speed: 100,
  tempo: 100,
  pitch: 0,
  dspPlugin: 'none',
  vocalSuppress: false,
  fadeOnPause: false,
  fadeOnSeek: false,
  balance: 0,
  eqEnabled: false,
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  preamp: 0,
  normalize: false,
  crossfadeSeconds: 0,
  silenceTrim: false,
  silenceThresholdDb: -45,
};

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function sanitizeEffectsState(raw: Partial<SoundEffectsState> | null | undefined): SoundEffectsState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_EFFECTS_STATE, eqBands: [...DEFAULT_EFFECTS_STATE.eqBands] };
  }

  const dspIds = new Set<DspPluginId>(DSP_PLUGINS.map((p) => p.id));
  const dspPlugin: DspPluginId =
    typeof raw.dspPlugin === 'string' && dspIds.has(raw.dspPlugin as DspPluginId)
      ? (raw.dspPlugin as DspPluginId)
      : DEFAULT_EFFECTS_STATE.dspPlugin;

  const eqBands = Array.isArray(raw.eqBands) && raw.eqBands.length === 10
    ? raw.eqBands.map((v) => clamp(Number(v), -12, 12))
    : [...DEFAULT_EFFECTS_STATE.eqBands];

  return {
    echo: clamp(Number(raw.echo ?? DEFAULT_EFFECTS_STATE.echo), 0, 100),
    reverb: clamp(Number(raw.reverb ?? DEFAULT_EFFECTS_STATE.reverb), 0, 100),
    flanger: clamp(Number(raw.flanger ?? DEFAULT_EFFECTS_STATE.flanger), 0, 100),
    chorus: clamp(Number(raw.chorus ?? DEFAULT_EFFECTS_STATE.chorus), 0, 100),
    bass: clamp(Number(raw.bass ?? DEFAULT_EFFECTS_STATE.bass), 0, 100),
    stereoWidth: clamp(Number(raw.stereoWidth ?? DEFAULT_EFFECTS_STATE.stereoWidth), 0, 200),
    speed: clamp(Number(raw.speed ?? DEFAULT_EFFECTS_STATE.speed), 50, 200),
    tempo: clamp(Number(raw.tempo ?? DEFAULT_EFFECTS_STATE.tempo), 50, 200),
    pitch: clamp(Number(raw.pitch ?? DEFAULT_EFFECTS_STATE.pitch), -12, 12),
    dspPlugin,
    vocalSuppress: Boolean(raw.vocalSuppress),
    fadeOnPause: Boolean(raw.fadeOnPause),
    fadeOnSeek: Boolean(raw.fadeOnSeek),
    balance: clamp(Number(raw.balance ?? DEFAULT_EFFECTS_STATE.balance), -100, 100),
    eqEnabled: Boolean(raw.eqEnabled),
    eqBands,
    preamp: clamp(Number(raw.preamp ?? DEFAULT_EFFECTS_STATE.preamp), -12, 12),
    normalize: Boolean(raw.normalize),
    crossfadeSeconds: clamp(Number(raw.crossfadeSeconds ?? DEFAULT_EFFECTS_STATE.crossfadeSeconds), 0, 12),
    silenceTrim: Boolean(raw.silenceTrim),
    silenceThresholdDb: clamp(Number(raw.silenceThresholdDb ?? DEFAULT_EFFECTS_STATE.silenceThresholdDb), -60, -20),
  };
}

const EFFECTS_STORAGE_KEY = 'vision.effects';

export function loadEffectsState(): SoundEffectsState {
  try {
    const raw = localStorage.getItem(EFFECTS_STORAGE_KEY);
    if (!raw) return sanitizeEffectsState(null);
    return sanitizeEffectsState(JSON.parse(raw) as Partial<SoundEffectsState>);
  } catch {
    return sanitizeEffectsState(null);
  }
}

export function saveEffectsState(state: SoundEffectsState): void {
  try {
    localStorage.setItem(EFFECTS_STORAGE_KEY, JSON.stringify(sanitizeEffectsState(state)));
  } catch {
    // ignore storage quota errors
  }
}

export function applyDspPreset(state: SoundEffectsState, plugin: DspPluginId): SoundEffectsState {
  switch (plugin) {
    case 'concert':
      return { ...state, dspPlugin: plugin, reverb: 45, echo: 18, stereoWidth: 130, bass: 15 };
    case 'club':
      return { ...state, dspPlugin: plugin, reverb: 25, echo: 10, bass: 45, stereoWidth: 115 };
    case 'warm_vinyl':
      return { ...state, dspPlugin: plugin, reverb: 12, bass: 25, chorus: 8, stereoWidth: 95 };
    case 'soft_bass':
      return { ...state, dspPlugin: plugin, bass: 35, reverb: 5, echo: 0 };
    case 'none':
    default:
      return { ...state, dspPlugin: 'none', reverb: 0, echo: 0, bass: 0, chorus: 0, flanger: 0, stereoWidth: 100 };
  }
}
