import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isTopDialog, trapDialogTab } from '../keyboard';
import {
  DEFAULT_EFFECTS_STATE,
  DSP_PLUGINS,
  EQ_FREQUENCIES,
  applyDspPreset,
  type DspPluginId,
  type EffectsTab,
  type SoundEffectsState,
} from '../effects';
import { usePlayer } from '../state/player';
import { Icon } from '../ui';

const TABS: { id: EffectsTab; label: string }[] = [
  { id: 'effects', label: 'Звуковые эффекты' },
  { id: 'equalizer', label: 'Эквалайзер' },
  { id: 'volume', label: 'Громкость' },
  { id: 'mixing', label: 'Сведение' },
  { id: 'silence', label: 'Удаление тишины' },
];

type SliderDef = {
  key: keyof Pick<
    SoundEffectsState,
    'echo' | 'reverb' | 'flanger' | 'chorus' | 'bass' | 'stereoWidth' | 'speed' | 'tempo' | 'pitch'
  >;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
};

const EFFECT_SLIDERS: SliderDef[] = [
  { key: 'echo', label: 'Эхо', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'chorus', label: 'Хорус', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'speed', label: 'Скорость', min: 50, max: 200, step: 1, unit: '%' },
  { key: 'reverb', label: 'Реверберация', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'bass', label: 'Бас', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'tempo', label: 'Темп', min: 50, max: 200, step: 1, unit: '%' },
  { key: 'flanger', label: 'Фланжер', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'stereoWidth', label: 'Стереобаза', min: 0, max: 200, step: 1, unit: '%' },
  { key: 'pitch', label: 'Тональность', min: -12, max: 12, step: 1, unit: ' ст' },
];

export function EffectsModal() {
  const { effectsOpen, setEffectsOpen, effects, setEffects, resetEffects } = usePlayer();
  const [tab, setTab] = useState<EffectsTab>('effects');
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!effectsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isTopDialog(dialogRef.current)) setEffectsOpen(false);
      trapDialogTab(event, dialogRef.current);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [effectsOpen, setEffectsOpen]);

  if (!effectsOpen) return null;

  const updateField = <K extends keyof SoundEffectsState>(key: K, value: SoundEffectsState[K]) => {
    setEffects((prev) => ({ ...prev, [key]: value }));
  };

  return createPortal(
    <div
      className="effects-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) setEffectsOpen(false);
      }}
    >
      <div
        ref={dialogRef}
        className="effects-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Менеджер звуковых эффектов"
      >
        <header className="effects-modal__head">
          <div className="effects-modal__brand">
            <span className="effects-modal__badge" aria-hidden="true">DSP</span>
            <h2>Менеджер звуковых эффектов</h2>
          </div>
          <button
            type="button"
            className="iconbtn"
            aria-label="Закрыть менеджер эффектов"
            onClick={() => setEffectsOpen(false)}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="effects-tabs" role="tablist" aria-label="Разделы эффектов">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`effects-tab${tab === t.id ? ' is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="effects-body" role="tabpanel">
          {tab === 'effects' && (
            <>
              <div className="effects-grid">
                {EFFECT_SLIDERS.map((s) => {
                  const val = effects[s.key];
                  return (
                    <label
                      key={s.key}
                      className="effects-slider"
                      onContextMenu={(e) => {
                        e.preventDefault();
                        updateField(s.key, DEFAULT_EFFECTS_STATE[s.key]);
                      }}
                    >
                      <span className="effects-slider__top">
                        <span>{s.label}</span>
                        <span className="effects-slider__val">
                          {val > 0 && s.key === 'pitch' ? `+${val}` : val}
                          {s.unit}
                        </span>
                      </span>
                      <input
                        type="range"
                        min={s.min}
                        max={s.max}
                        step={s.step}
                        value={val}
                        aria-label={s.label}
                        onChange={(e) => updateField(s.key, Number(e.target.value))}
                      />
                    </label>
                  );
                })}
              </div>

              <p className="effects-hint">
                * Вернуть значения по умолчанию можно правой кнопкой мыши
              </p>

              <div className="effects-dsp-row">
                <label className="effects-dsp-label" htmlFor="dsp-plugin-select">
                  DSP Плагины:
                </label>
                <select
                  id="dsp-plugin-select"
                  className="effects-select"
                  value={effects.dspPlugin}
                  onChange={(e) =>
                    setEffects((prev) => applyDspPreset(prev, e.target.value as DspPluginId))
                  }
                >
                  {DSP_PLUGINS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="effects-bottom">
                <div className="effects-checks">
                  <label className="effects-check">
                    <input
                      type="checkbox"
                      checked={effects.vocalSuppress}
                      onChange={(e) => updateField('vocalSuppress', e.target.checked)}
                    />
                    <span>Подавление голоса (только для стерео)</span>
                  </label>
                  <label className="effects-check">
                    <input
                      type="checkbox"
                      checked={effects.fadeOnPause}
                      onChange={(e) => updateField('fadeOnPause', e.target.checked)}
                    />
                    <span>Затухание звука при паузе / продолжении</span>
                  </label>
                  <label className="effects-check">
                    <input
                      type="checkbox"
                      checked={effects.fadeOnSeek}
                      onChange={(e) => updateField('fadeOnSeek', e.target.checked)}
                    />
                    <span>Затухание звука при навигации по файлу</span>
                  </label>
                </div>

                <label
                  className="effects-balance"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    updateField('balance', 0);
                  }}
                >
                  <span className="effects-slider__top">
                    <span>Баланс</span>
                    <span className="effects-slider__val">
                      {effects.balance === 0 ? 'Центр' : effects.balance < 0 ? `L ${Math.abs(effects.balance)}` : `R ${effects.balance}`}
                    </span>
                  </span>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={1}
                    value={effects.balance}
                    aria-label="Баланс"
                    onChange={(e) => updateField('balance', Number(e.target.value))}
                  />
                </label>
              </div>
            </>
          )}

          {tab === 'equalizer' && (
            <div className="effects-eq">
              <label className="effects-check">
                <input
                  type="checkbox"
                  checked={effects.eqEnabled}
                  onChange={(e) => updateField('eqEnabled', e.target.checked)}
                />
                <span>Включить 10-полосный эквалайзер</span>
              </label>
              <div className="effects-eq__bands">
                {EQ_FREQUENCIES.map((freq, idx) => (
                  <label key={freq} className="effects-eq__band">
                    <span className="effects-slider__val">{effects.eqBands[idx]} dB</span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      disabled={!effects.eqEnabled}
                      value={effects.eqBands[idx]}
                      aria-label={`${freq} Гц`}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setEffects((prev) => ({
                          ...prev,
                          eqBands: prev.eqBands.map((b, i) => (i === idx ? val : b)),
                        }));
                      }}
                    />
                    <span>{freq >= 1000 ? `${freq / 1000}k` : freq}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {tab === 'volume' && (
            <div className="effects-simple">
              <label className="effects-slider">
                <span className="effects-slider__top">
                  <span>Предусиление (Preamp)</span>
                  <span className="effects-slider__val">{effects.preamp} dB</span>
                </span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={effects.preamp}
                  aria-label="Предусиление"
                  onChange={(e) => updateField('preamp', Number(e.target.value))}
                />
              </label>
              <label className="effects-check">
                <input
                  type="checkbox"
                  checked={effects.normalize}
                  onChange={(e) => updateField('normalize', e.target.checked)}
                />
                <span>Автоматическая нормализация громкости</span>
              </label>
            </div>
          )}

          {tab === 'mixing' && (
            <div className="effects-simple">
              <label className="effects-slider">
                <span className="effects-slider__top">
                  <span>Плавный переход между треками (Crossfade)</span>
                  <span className="effects-slider__val">{effects.crossfadeSeconds} сек</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={0.5}
                  value={effects.crossfadeSeconds}
                  aria-label="Плавный переход между треками"
                  onChange={(e) => updateField('crossfadeSeconds', Number(e.target.value))}
                />
              </label>
            </div>
          )}

          {tab === 'silence' && (
            <div className="effects-simple">
              <label className="effects-check">
                <input
                  type="checkbox"
                  checked={effects.silenceTrim}
                  onChange={(e) => updateField('silenceTrim', e.target.checked)}
                />
                <span>Удалять тишину в начале и конце трека</span>
              </label>
              <label className="effects-slider">
                <span className="effects-slider__top">
                  <span>Порог тишины</span>
                  <span className="effects-slider__val">{effects.silenceThresholdDb} dB</span>
                </span>
                <input
                  type="range"
                  min={-60}
                  max={-20}
                  step={1}
                  disabled={!effects.silenceTrim}
                  value={effects.silenceThresholdDb}
                  aria-label="Порог тишины"
                  onChange={(e) => updateField('silenceThresholdDb', Number(e.target.value))}
                />
              </label>
            </div>
          )}
        </div>

        <footer className="effects-footer">
          <button type="button" className="btn btn--ghost" onClick={resetEffects}>
            По умолчанию
          </button>
          <button type="button" className="btn btn--primary" onClick={() => setEffectsOpen(false)}>
            Закрыть
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}
