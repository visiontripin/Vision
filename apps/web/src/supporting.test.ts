import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { focusableElements, isTopDialog, trapDialogTab } from './keyboard';
import { isRouteActive, NAV_GROUPS } from './nav';

/**
 * Поддерживающие экраны и финал качества (этапы F–G, ADR-0025):
 * Queue, Now Playing, Settings, Auth, фокус-ловушка в диалогах,
 * системные состояния, touch targets и reduced motion.
 */

const root = path.resolve(import.meta.dirname, '..');
const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8');

type JsdomWindow = {
  document: Document;
  Element: typeof Element;
  HTMLElement: typeof HTMLElement;
  KeyboardEvent: typeof KeyboardEvent;
};

const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string) => { window: JsdomWindow };
};

test('фокус-ловушка и стек диалогов: Tab крутится внутри верхнего окна', () => {
  const { window } = new JSDOM(`<!doctype html><html><body>
    <button id="outside">outside</button>
    <div id="lower" role="dialog" aria-modal="true">
      <button id="lower-btn">lower</button>
    </div>
    <div id="top" role="dialog" aria-modal="true">
      <button id="first">first</button>
      <button id="disabled" disabled>disabled</button>
      <input id="last" />
    </div>
  </body></html>`);

  Object.assign(globalThis, {
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    document: window.document,
  });

  const lower = window.document.getElementById('lower')!;
  const top = window.document.getElementById('top')!;
  const first = window.document.getElementById('first') as HTMLElement;
  const last = window.document.getElementById('last') as HTMLElement;

  assert.equal(isTopDialog(lower), false, 'нижний диалог не перехватывает Escape/Tab');
  assert.equal(isTopDialog(top), true, 'последний диалог считается верхним');
  assert.deepEqual(
    focusableElements(top).map((el) => el.id),
    ['first', 'last'],
    'disabled-элементы пропускаются'
  );

  last.focus();
  const forward = new window.KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
  assert.equal(trapDialogTab(forward, top), true);
  assert.equal(window.document.activeElement, first, 'Tab с последнего элемента возвращает на первый');

  first.focus();
  const backward = new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true });
  assert.equal(trapDialogTab(backward, top), true);
  assert.equal(window.document.activeElement, last, 'Shift+Tab с первого элемента уводит на последний');
});

test('маршрут #/settings, Queue, Now Playing и Auth подключены по правилам ТЗ', () => {
  const hrefs = NAV_GROUPS.flatMap((group) => group.items.map((item) => item.href));
  assert.ok(hrefs.includes('#/settings'), 'Настройки добавлены в навигацию');
  assert.equal(isRouteActive('#/settings', '/settings'), true);

  const app = read('src/App.tsx');
  assert.match(app, /route === '\/settings'/, 'маршрут /settings подключён в App.tsx');
  assert.match(app, /<SettingsPage \/>/, 'SettingsPage рендерится в App.tsx');
  assert.match(app, /Браузер офлайн/, 'системный индикатор офлайна присутствует');

  const queue = read('src/components/PlayerBar.tsx');
  assert.match(queue, /moveInQueue\(index, index - 1\)/, 'в очереди есть перестановка треков вверх');
  assert.match(queue, /moveInQueue\(index, index \+ 1\)/, 'и вниз');
  assert.match(queue, /clearQueue/, 'и очистка очереди');
  assert.match(queue, /trapDialogTab\(event, drawerRef\.current\)/, 'очередь удерживает фокус');

  const np = read('src/components/NowPlaying.tsx');
  assert.match(np, /playerStatusText\(player\.status, player\.error, online\)/, 'Now Playing показывает статусы плеера');
  assert.match(np, /onClick=\{player\.retry\}/, 'Now Playing даёт повторить загрузку при ошибке');
  assert.match(np, /Далее в очереди/, 'Now Playing показывает следующие треки');
  assert.match(np, /trapDialogTab\(event, dialogRef\.current\)/, 'Now Playing удерживает фокус');

  const login = read('src/Login.tsx');
  assert.match(login, /Регистрация и сброс пароля/, 'экран входа честно объясняет отсутствие регистрации');

  const settings = read('src/supporting/SettingsPage.tsx');
  assert.match(settings, /Воспроизведение и звук/, 'настройки звука и DSP');
  assert.match(settings, /Офлайн-память и кэш/, 'настройки офлайн-памяти');
  assert.match(settings, /Клавиатура и доступность/, 'справка по клавиатуре');
  assert.match(settings, /Чего в настройках нет намеренно/, 'честная заметка о границах');
  assert.doesNotMatch(settings, /lorem|placeholder\.com|picsum|unsplash/i);
});

test('этап G: фокус-ловушка во всех диалогах, touch targets 44px и reduced motion', () => {
  for (const dialogFile of [
    'src/components/MobileNav.tsx',
    'src/components/PlayerBar.tsx',
    'src/components/NowPlaying.tsx',
    'src/components/UploadModal.tsx',
    'src/components/EditTrackModal.tsx',
    'src/components/ShareModal.tsx',
    'src/components/SourcesModal.tsx',
    'src/components/EffectsModal.tsx',
  ]) {
    assert.match(read(dialogFile), /trapDialogTab\(/, `${dialogFile} удерживает фокус Tab`);
  }

  const css = read('src/styles/supporting.css');
  assert.match(css, /@media \(max-width: 1099px\)/, 'планшет: 1099px');
  assert.match(css, /@media \(max-width: 719px\)/, 'телефон: 719px');
  assert.match(css, /@media \(pointer: coarse\)[\s\S]*?\.iconbtn[\s\S]*?min-width: var\(--touch\)/, 'все иконочные кнопки >= 44px на touch');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'анимации отключаются при reduced motion');
});
