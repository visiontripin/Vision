import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { hasOpenDialog, isEditableTarget, isSearchCommand } from './keyboard';
import { isRouteActive, MOBILE_PRIMARY, NAV_GROUPS } from './nav';

/**
 * Оболочка приложения (этап C, ADR-0025): навигация, команда поиска, плеер.
 *
 * Поведение клавиатуры проверяем в jsdom, остальное — по исходникам: в проекте
 * нет компонентных тестов и браузера для визуальной проверки, поэтому важные
 * договорённости (диалог листа «Ещё», Escape, aria-current, точки перелома)
 * зафиксированы здесь.
 */

const root = path.resolve(import.meta.dirname, '..');
const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8');

type JsdomWindow = {
  document: Document;
  Element: typeof Element;
  KeyboardEvent: typeof KeyboardEvent;
};

const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string) => { window: JsdomWindow };
};

const { window } = new JSDOM(`<!doctype html><html><body>
  <input id="text" />
  <button id="btn">ok</button>
  <div id="plain"><p id="para">текст</p></div>
</body></html>`);

Object.assign(globalThis, { Element: window.Element, document: window.document });

const el = (id: string) => window.document.getElementById(id);
const key = (init: KeyboardEventInit) => new window.KeyboardEvent('keydown', init);

test('команда поиска: `/` и Ctrl/⌘+K в любой раскладке', () => {
  assert.equal(isSearchCommand(key({ code: 'Slash', key: '/' })), true);
  // русская раскладка: на той же клавише точка
  assert.equal(isSearchCommand(key({ code: 'Slash', key: '.' })), true);
  assert.equal(isSearchCommand(key({ code: 'KeyK', key: 'k', ctrlKey: true })), true);
  assert.equal(isSearchCommand(key({ code: 'KeyK', key: 'k', metaKey: true })), true);
  assert.equal(isSearchCommand(key({ code: 'KeyK', key: 'л', ctrlKey: true })), true);
});

test('команда поиска не срабатывает на других клавишах и с лишними модификаторами', () => {
  assert.equal(isSearchCommand(key({ code: 'KeyK', key: 'k' })), false);
  assert.equal(isSearchCommand(key({ code: 'Slash', key: '/', ctrlKey: true })), false);
  assert.equal(isSearchCommand(key({ code: 'Slash', key: '/', shiftKey: true })), false);
  assert.equal(isSearchCommand(key({ code: 'KeyK', key: 'k', ctrlKey: true, altKey: true })), false);
  assert.equal(isSearchCommand(key({ code: 'KeyF', key: 'f', ctrlKey: true })), false);
});

test('команду поиска не отдают полям, но отдают кнопкам и странице', () => {
  assert.equal(isEditableTarget(el('text')), true);
  assert.equal(isEditableTarget(el('btn')), false);
  assert.equal(isEditableTarget(el('para')), false);
  assert.equal(isEditableTarget(null), false);
});

test('при открытом окне клавиатура принадлежит окну', () => {
  assert.equal(hasOpenDialog(), false);
  const dialog = window.document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  window.document.body.append(dialog);
  assert.equal(hasOpenDialog(), true);
  dialog.remove();
  assert.equal(hasOpenDialog(), false);
});

test('активный раздел определяется по маршруту, а не по префиксу', () => {
  assert.equal(isRouteActive('#/', '/'), true);
  assert.equal(isRouteActive('#/', ''), true);
  assert.equal(isRouteActive('#/', '/liked'), false);
  assert.equal(isRouteActive('#/liked', '/liked'), true);
  assert.equal(isRouteActive('#/playlists', '/playlists'), true);
  assert.equal(isRouteActive('#/playlists', '/playlists/abc'), true);
  assert.equal(isRouteActive('#/stats', '/statsx'), false);
  assert.equal(isRouteActive('#/for-you', '/for-you'), true);
});

test('набор разделов один на все экраны', () => {
  const items = NAV_GROUPS.flatMap((group) => group.items);
  const hrefs = items.map((item) => item.href);

  assert.equal(new Set(hrefs).size, hrefs.length, 'ссылки не повторяются');
  assert.equal(new Set(items.map((item) => item.label)).size, items.length, 'подписи не повторяются');
  for (const href of MOBILE_PRIMARY) assert.ok(hrefs.includes(href), `${href} есть в группах`);
  assert.equal(MOBILE_PRIMARY.length, 4, 'нижняя панель: четыре главных раздела');

  // маршруты, которые были в старой мобильной полосе, никуда не пропали
  for (const href of ['#/', '#/liked', '#/playlists', '#/stats', '#/crashes', '#/external', '#/shares']) {
    assert.ok(hrefs.includes(href), `${href} должен остаться в навигации`);
  }
  // и те, что были только в сайдбаре
  for (const href of ['#/for-you', '#/dashboard']) assert.ok(hrefs.includes(href), `${href} должен остаться в навигации`);
});

test('лист «Ещё» — диалог: Escape закрывает, фокус возвращается', () => {
  const source = read('src/components/MobileNav.tsx');

  assert.match(source, /role="dialog"/, 'лист должен быть диалогом');
  assert.match(source, /aria-modal="true"/, 'у листа должна быть семантика модального окна');
  assert.match(source, /event\.key === 'Escape' && isTopDialog\(sheetRef\.current\)/, 'Escape закрывает лист');
  assert.match(source, /aria-expanded=\{open\}/, 'кнопка «Ещё» сообщает о состоянии листа');
  assert.match(source, /data-autofocus/, 'при открытии фокус переходит в лист');
  assert.match(source, /triggerRef\.current\?\.focus\(\)/, 'при закрытии фокус возвращается на кнопку');
  assert.match(source, /createPortal\(/, 'лист рендерится порталом в body');
  assert.match(source, /aria-current=\{active \? 'page' : undefined\}/, 'активный раздел помечен aria-current');
});

test('сайдбар: группы разделов и aria-current', () => {
  const source = read('src/components/Sidebar.tsx');

  assert.match(source, /NAV_GROUPS/, 'сайдбар берёт разделы из общего набора');
  assert.match(source, /aria-current=\{active \? 'page' : undefined\}/, 'активная ссылка помечена aria-current');
  assert.match(source, /className="nav__list"/, 'ссылки лежат в списке');
});

test('шапка: команда поиска, Escape и ссылка «К содержимому»', () => {
  const source = read('src/App.tsx');

  assert.match(source, /isSearchCommand\(event\)/, 'поиск вызывается командой с клавиатуры');
  assert.match(source, /aria-keyshortcuts="\/ Control\+K"/, 'у поля объявлены горячие клавиши');
  assert.match(source, /event\.key !== 'Escape' \|\| hasOpenDialog\(\)/, 'Escape в поле не мешает открытому окну');
  assert.match(source, /className="skipLink"/, 'есть ссылка «К содержимому»');
  assert.match(source, /id="main-content" tabIndex=\{-1\}/, 'у основной области есть цель для ссылки');
  assert.match(source, /<MobileNav route=\{route\} \/>/, 'мобильная навигация — отдельный компонент');
});

test('плеер показывает состояния и умеет повторить загрузку', () => {
  const bar = read('src/components/PlayerBar.tsx');
  const player = read('src/state/player.tsx');

  assert.match(bar, /playerStatusText\(player\.status, player\.error, online\)/, 'строка состояния');
  assert.match(bar, /role="status"/, 'состояние объявляется скринридеру');
  assert.match(bar, /is-busy/, 'кнопка воспроизведения показывает занятость');
  assert.match(bar, /onClick=\{player\.retry\}/, 'ошибку можно повторить');
  assert.match(bar, /height=\{30\}/, 'волна помещается в плеер высотой 82 px');

  // «Сейчас играет» — кнопка: вложенная кнопка повтора внутри неё недопустима
  const metaStart = bar.indexOf('className={`player__meta');
  const meta = bar.slice(metaStart, bar.indexOf('</div>', metaStart));
  assert.ok(metaStart !== -1, 'блок метаданных найден');
  assert.doesNotMatch(meta, /<button/, 'внутри кнопки плеера не должно быть вложенной кнопки');
  assert.match(meta, /role="status"/, 'строка состояния объявляется скринридеру');

  assert.match(player, /derivePlayerStatus\(/, 'статус выводится из фактов аудиоэлемента');
  for (const event of ['loadstart', 'waiting', 'playing']) {
    assert.match(player, new RegExp(`addEventListener\\('${event}'`), `событие ${event} обрабатывается`);
  }
  assert.match(player, /const retry = useCallback/, 'есть ручное повторение загрузки');
});

test('оболочка: точки перелома 1100 и 720 px, области нажатия 44 px', () => {
  const shell = read('src/styles/shell.css');
  const base = read('src/styles.css');
  const main = read('src/main.tsx');

  assert.ok(main.indexOf("'./styles/shell.css'") > main.indexOf("'./styles/components.css'"), 'слой оболочки подключается последним');
  assert.match(base, /--sidebar:\s*236px/, 'сайдбар 236 px');
  assert.match(base, /--player:\s*82px/, 'плеер 82 px');
  assert.match(shell, /--content-max:\s*1500px/, 'контент ограничен 1500 px');
  assert.match(shell, /@media \(max-width: 1099px\)/, 'планшет: до 1099 px');
  assert.match(shell, /@media \(max-width: 719px\)/, 'телефон: до 719 px');
  assert.match(shell, /@media \(pointer: coarse\)[\s\S]*?min-width: var\(--touch\)/, 'сенсорные области 44 px');
  assert.match(shell, /\.content--player \{\s*padding-bottom: calc\(var\(--mobile-nav-h\) \+ var\(--player-mobile-h\)/, 'контент не прячется за панелью и плеером');

  // панель плеера не должна становиться containing block для fixed-потомков
  const playerBlock = shell.slice(shell.indexOf('.player {'), shell.indexOf('}', shell.indexOf('.player {')));
  assert.doesNotMatch(playerBlock, /position:\s*relative/, 'у .player не должно быть position: relative');
  assert.doesNotMatch(playerBlock, /transform|filter/, 'у .player не должно быть transform/filter');
});
