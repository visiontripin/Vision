import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isInteractiveTarget, isTopDialog } from './keyboard';

/**
 * Глобальные шорткаты плеера (Space, стрелки, M, F) не должны перехватывать
 * клавиатуру у элементов, которые сами её обрабатывают: иначе Space на кнопке
 * не нажимает её, а стрелка на ползунке дёргает воспроизведение
 * (ТЗ, часть I, §10; ADR-0025, этап B3).
 */

type JsdomWindow = { document: Document; Element: typeof Element };

// jsdom — dev-зависимость корня; типов для неё в проекте нет.
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string) => { window: JsdomWindow };
};

const { window } = new JSDOM(`<!doctype html><html><body>
  <button id="btn"><span id="inside">ok</span></button>
  <input id="text" />
  <input id="range" type="range" />
  <textarea id="area"></textarea>
  <select id="sel"><option>1</option></select>
  <a id="link" href="#/liked">Лайки</a>
  <a id="anchor">без href</a>
  <div id="slider" role="slider" tabindex="0"></div>
  <div id="row" role="button" tabindex="0"></div>
  <div id="editable" contenteditable="true"></div>
  <div id="plain"><p id="para">текст</p></div>
</body></html>`);

// Функции смотрят на глобальные Element и document — в Node их нет, подменяем.
Object.assign(globalThis, { Element: window.Element, document: window.document });

const el = (id: string) => window.document.getElementById(id);

test('шорткаты плеера не срабатывают на кнопках, полях, ссылках и ползунках', () => {
  for (const id of ['btn', 'inside', 'text', 'range', 'area', 'sel', 'link', 'slider', 'row', 'editable']) {
    assert.equal(isInteractiveTarget(el(id)), true, `${id} должен перехватывать клавиатуру`);
  }
});

test('шорткаты плеера работают на странице и на элементах без роли', () => {
  for (const id of ['plain', 'para', 'anchor']) {
    assert.equal(isInteractiveTarget(el(id)), false, `${id} не должен перехватывать клавиатуру`);
  }
  assert.equal(isInteractiveTarget(window.document.body), false);
  assert.equal(isInteractiveTarget(window.document), false);
  assert.equal(isInteractiveTarget(null), false);
});

test('Escape закрывает только верхнее окно', () => {
  const dialog = () => {
    const node = window.document.createElement('div');
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-modal', 'true');
    return node;
  };

  assert.equal(isTopDialog(null), true, 'без окон Escape не мешает');

  const first = dialog();
  window.document.body.append(first);
  assert.equal(isTopDialog(first), true, 'единственное окно — верхнее');

  const second = dialog();
  window.document.body.append(second);
  assert.equal(isTopDialog(first), false, 'нижнее окно не должно закрываться');
  assert.equal(isTopDialog(second), true, 'верхнее окно в стеке закрывает себя по Escape');

  second.remove();
  assert.equal(isTopDialog(first), true, 'после закрытия верхнего отвечает нижнее');
  first.remove();
});
