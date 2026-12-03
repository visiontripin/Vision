import test from 'node:test';
import assert from 'node:assert/strict';
import { derivePlayerStatus, isPlayerBusy, playerStatusText } from './player-status';

/**
 * Состояния плеера (ТЗ, часть I, §7; этап C, ADR-0025): idle, loading, playing,
 * paused, buffering, error. «Трек недоступен» и офлайн — частные случаи ошибки
 * с собственным текстом.
 */

const idle = { hasTrack: false, loading: false, buffering: false, playing: false, error: null };
const base = { hasTrack: true, loading: false, buffering: false, playing: false, error: null };

test('состояние выводится из фактов аудиоэлемента', () => {
  assert.equal(derivePlayerStatus(idle), 'idle');
  assert.equal(derivePlayerStatus(base), 'paused');
  assert.equal(derivePlayerStatus({ ...base, playing: true }), 'playing');
  assert.equal(derivePlayerStatus({ ...base, playing: true, loading: true }), 'loading');
  assert.equal(derivePlayerStatus({ ...base, playing: true, buffering: true }), 'buffering');
  assert.equal(derivePlayerStatus({ ...base, playing: true, error: 'сломалось' }), 'error');
});

test('без трека состояние всегда idle, даже если остались флаги', () => {
  assert.equal(derivePlayerStatus({ ...idle, loading: true, buffering: true, playing: true, error: 'x' }), 'idle');
});

test('ошибка важнее загрузки и буферизации', () => {
  assert.equal(derivePlayerStatus({ ...base, loading: true, buffering: true, error: 'x' }), 'error');
});

test('подпись нужна только для загрузки, буферизации и ошибки', () => {
  assert.equal(playerStatusText('idle', null, true), null);
  assert.equal(playerStatusText('playing', null, true), null);
  assert.equal(playerStatusText('paused', null, true), null);
  assert.equal(playerStatusText('loading', null, true), 'Загрузка…');
  assert.equal(playerStatusText('buffering', null, true), 'Буферизация…');
  assert.equal(playerStatusText('error', 'Не удалось загрузить трек', true), 'Не удалось загрузить трек');
  assert.equal(playerStatusText('error', null, true), 'Не удалось загрузить трек');
});

test('ошибка без сети объясняется сетью, а не ссылкой', () => {
  assert.equal(playerStatusText('error', 'Не удалось загрузить трек', false), 'Нет сети — трек не загружен');
});

test('кнопка воспроизведения занята только при загрузке и буферизации', () => {
  for (const status of ['loading', 'buffering'] as const) assert.equal(isPlayerBusy(status), true);
  for (const status of ['idle', 'playing', 'paused', 'error'] as const) assert.equal(isPlayerBusy(status), false);
});
