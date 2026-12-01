import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EFFECTS_STATE,
  applyDspPreset,
  clamp,
  sanitizeEffectsState,
} from './effects.ts';

test('clamp ограничивает значения и защищает от NaN', () => {
  assert.equal(clamp(50, 0, 100), 50);
  assert.equal(clamp(-20, 0, 100), 0);
  assert.equal(clamp(150, 0, 100), 100);
  assert.equal(clamp(Number.NaN, 10, 100), 10);
});

test('sanitizeEffectsState возвращает чистую копию по умолчанию', () => {
  const s = sanitizeEffectsState(null);
  assert.deepEqual(s, DEFAULT_EFFECTS_STATE);
  assert.notEqual(s.eqBands, DEFAULT_EFFECTS_STATE.eqBands);
});

test('sanitizeEffectsState клампит некорректные значения и отбрасывает чужой dspPlugin', () => {
  const s = sanitizeEffectsState({
    echo: 500,
    balance: -999,
    speed: 10,
    pitch: 42,
    dspPlugin: 'unknown_plugin' as never,
    eqBands: [20, -20, 0, 0, 0, 0, 0, 0, 0, 0],
  });
  assert.equal(s.echo, 100);
  assert.equal(s.balance, -100);
  assert.equal(s.speed, 50);
  assert.equal(s.pitch, 12);
  assert.equal(s.dspPlugin, 'none');
  assert.equal(s.eqBands[0], 12);
  assert.equal(s.eqBands[1], -12);
});

test('applyDspPreset применяет пресеты иммутабельно', () => {
  const base = sanitizeEffectsState(null);
  const concert = applyDspPreset(base, 'concert');
  assert.equal(concert.dspPlugin, 'concert');
  assert.equal(concert.reverb, 45);
  assert.equal(base.reverb, 0);

  const reset = applyDspPreset(concert, 'none');
  assert.equal(reset.dspPlugin, 'none');
  assert.equal(reset.reverb, 0);
});
