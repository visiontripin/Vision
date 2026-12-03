import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Оверлеи и клавиатура (ADR-0025, этап B3).
 *
 * Проверяем то, что нельзя увидеть в типах: у очереди есть Escape и семантика
 * диалога, строки очереди — настоящие кнопки, а глобальные шорткаты плеера
 * пропускают интерактивные элементы.
 */

const root = path.resolve(import.meta.dirname, '..');

const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8');

test('очередь — диалог: Escape закрывает, строки — кнопки', () => {
  const source = read('src/components/PlayerBar.tsx');
  const drawer = source.slice(source.indexOf('export function QueueDrawer()'));

  assert.match(drawer, /role="dialog"/, 'очередь должна быть диалогом');
  assert.match(drawer, /aria-modal="true"/, 'у очереди должна быть семантика модального окна');
  assert.match(drawer, /event\.key === 'Escape' && isTopDialog\(drawerRef\.current\)/, 'Escape закрывает очередь');
  assert.match(drawer, /className="drawer__main"/, 'строка очереди — кнопка трека');
  assert.match(drawer, /role="list"/, 'список очереди объявлен списком');
  // кнопка удаления больше не вложена в кликабельный div: onClick у строки нет
  const rowStart = drawer.indexOf('className={`drawer__row');
  const rowTag = drawer.slice(rowStart, drawer.indexOf('>', rowStart));
  assert.match(rowTag, /role="listitem"/, 'строка очереди — элемент списка');
  assert.doesNotMatch(rowTag, /onClick/, 'у строки не должно быть собственного onClick');
});

test('шорткаты плеера пропускают интерактивные элементы', () => {
  for (const file of ['src/state/player.tsx', 'src/components/PlayerBar.tsx']) {
    const source = read(file);
    assert.match(source, /isInteractiveTarget\(event\.target\)/, `${file}: нужен общий фильтр`);
    assert.doesNotMatch(source, /tagName === 'INPUT'/, `${file}: старая проверка только полей заменена`);
  }
});

test('полноэкранный плеер не закрывается Escape, пока открыта ссылка на трек', () => {
  const source = read('src/components/NowPlaying.tsx');
  assert.match(source, /event\.key === 'Escape' && !shareOpen/, 'Escape должен закрывать только верхнее окно');
});

test('кнопки отправки сообщают о занятости', () => {
  for (const file of [
    'src/Login.tsx',
    'src/components/UploadModal.tsx',
    'src/components/EditTrackModal.tsx',
    'src/components/SmartPlaylistForm.tsx',
  ]) {
    assert.match(read(file), /aria-busy=\{/, `${file}: кнопка отправки должна иметь aria-busy`);
  }
});

test('поле пароля связано с текстом ошибки', () => {
  const source = read('src/Login.tsx');
  assert.match(source, /aria-describedby=\{error \? 'login-error' : undefined\}/);
  assert.match(source, /id="login-error"/);
});
