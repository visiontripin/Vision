/**
 * Дизайн-токены apps/web не расходятся с ТЗ дизайн-программы (ADR-0025).
 * Проверяем палитру и то, что цвет акцента не зашит в CSS и canvas.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(path.join(ROOT, 'apps/web/src/styles.css'), 'utf8');
const ui = readFileSync(path.join(ROOT, 'apps/web/src/ui.tsx'), 'utf8');
const main = readFileSync(path.join(ROOT, 'apps/web/src/main.tsx'), 'utf8');
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'apps/web/package.json'), 'utf8'));
const components = readFileSync(path.join(ROOT, 'apps/web/src/styles/components.css'), 'utf8');
const shell = readFileSync(path.join(ROOT, 'apps/web/src/styles/shell.css'), 'utf8');
const pages = readFileSync(path.join(ROOT, 'apps/web/src/pages.tsx'), 'utf8');

const PALETTE = {
  '--vision-bg': '#09090c',
  '--vision-sidebar': '#0d0d11',
  '--vision-surface': '#111116',
  '--vision-surface-raised': '#17171e',
  '--vision-text': '#f4f2f7',
  '--vision-text-secondary': '#92919d',
  '--vision-text-muted': '#686873',
  '--vision-orange': '#ff6338',
  '--vision-violet': '#9b83ff',
  '--vision-mint': '#78dfbd',
};

test('палитра ТЗ зафиксирована в токенах', () => {
  for (const [name, value] of Object.entries(PALETTE)) {
    assert.match(css, new RegExp(`${name}:\\s*${value}\\s*;`, 'i'), `${name} должен быть ${value}`);
  }
  assert.match(css, /--vision-border:\s*rgba\(255,\s*255,\s*255,\s*0\.075\)\s*;/);
});

test('цвет акцента не зашит в CSS и canvas', () => {
  assert.doesNotMatch(css, /#ff5a1f/i);
  assert.doesNotMatch(css, /rgba\(\s*255,\s*90,\s*31/);
  assert.doesNotMatch(ui, /#ff5a1f/i);
  assert.match(css, /--accent-rgb:\s*255,\s*99,\s*56\s*;/);
  assert.match(ui, /tokenColor\('--accent'/);
});

test('токены шрифтов, отступов и движения объявлены', () => {
  for (const name of ['--font-display', '--font-ui', '--font-mono', '--motion-button', '--motion-page', '--motion-card', '--radius-card', '--radius-hero']) {
    assert.match(css, new RegExp(`${name}:`), `${name} не объявлен`);
  }
  assert.match(css, /font-family:\s*var\(--font-ui\)/);
});

test('шрифты подключены локально, без внешних запросов', () => {
  for (const dep of ['@fontsource-variable/manrope', '@fontsource-variable/dm-sans', '@fontsource/dm-mono']) {
    assert.ok(pkg.dependencies[dep], `${dep} не в зависимостях apps/web`);
  }
  for (const cssFile of ['@fontsource-variable/manrope/wght.css', '@fontsource-variable/dm-sans/wght.css', '@fontsource/dm-mono/400.css', '@fontsource/dm-mono/500.css']) {
    assert.ok(main.includes(cssFile), `${cssFile} не импортирован в main.tsx`);
  }
  assert.doesNotMatch(main + css, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  // У DM Sans и DM Mono нет кириллицы: в стеке интерфейса после них стоит Manrope
  assert.match(css, /--font-ui:\s*'DM Sans Variable',\s*'Manrope Variable'/);
});

test('шкала размеров объявлена', () => {
  for (const name of ['--text-display', '--text-h1', '--text-h2', '--text-h3', '--text-body', '--text-meta', '--text-micro']) {
    assert.match(css, new RegExp(`${name}:`), `${name} не объявлен`);
  }
});

/** Вырезает блок правила по селектору (первое вхождение). */
function rule(source, selector) {
  const start = source.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `нет правила ${selector}`);
  return source.slice(start, source.indexOf('}', start));
}

test('слой компонентов подключён после styles.css', () => {
  const base = main.indexOf("'./styles.css'");
  const layer = main.indexOf("'./styles/components.css'");
  assert.ok(base !== -1, 'styles.css должен быть импортирован');
  assert.ok(layer > base, 'components.css должен импортироваться после styles.css');
});

test('слой оболочки подключён после слоя компонентов', () => {
  const componentsIndex = main.indexOf("'./styles/components.css'");
  const shellIndex = main.indexOf("'./styles/shell.css'");
  assert.ok(componentsIndex !== -1, 'components.css должен быть импортирован');
  assert.ok(shellIndex > componentsIndex, 'shell.css должен импортироваться после components.css');
});

test('слой разделов слушателя подключён после оболочки', () => {
  const shellIndex = main.indexOf("'./styles/shell.css'");
  const listenerIndex = main.indexOf("'./styles/listener.css'");
  const creatorIndex = main.indexOf("'./styles/creator.css'");
  const supportingIndex = main.indexOf("'./styles/supporting.css'");
  assert.ok(shellIndex !== -1, 'shell.css должен быть импортирован');
  assert.ok(listenerIndex > shellIndex, 'listener.css должен импортироваться после shell.css');
  assert.ok(creatorIndex > listenerIndex, 'creator.css должен импортироваться после listener.css');
  assert.ok(supportingIndex > creatorIndex, 'supporting.css должен импортироваться после creator.css');
});

test('оболочка: ширины и точки перелома из ТЗ', () => {
  assert.match(css, /--sidebar:\s*236px\s*;/, 'сайдбар около 236 px');
  assert.match(css, /--player:\s*82px\s*;/, 'плеер около 82 px');
  for (const name of ['--sidebar-pad', '--content-max', '--mobile-nav-h', '--player-mobile-h', '--safe-bottom']) {
    assert.match(shell, new RegExp(`${name}:`), `${name} не объявлен в слое оболочки`);
  }
  // ТЗ, часть I, §9: desktop ≥ 1100, tablet 720–1099, mobile < 720
  assert.match(shell, /@media \(max-width: 1099px\)/, 'планшет: до 1099 px');
  assert.match(shell, /@media \(max-width: 719px\)/, 'телефон: до 719 px');
  assert.match(css, /@media \(max-width: 1099px\) \{\n  \.app \{/, 'старый блок оболочки перенесён на 1099 px');
  assert.doesNotMatch(css, /@media \(max-width: 980px\) \{\n  \.app \{/, 'точка 980 px у оболочки больше не используется');
});

test('токены компонентов и состояний объявлены', () => {
  for (const name of [
    '--control-h', '--control-h-sm', '--control-h-lg', '--touch',
    '--accent-2-rgb', '--ok-rgb', '--error-rgb', '--on-accent', '--card-hover-scale',
  ]) {
    assert.match(components, new RegExp(`${name}:`), `${name} не объявлен`);
  }
});

test('цвета состояний не зашиты в CSS', () => {
  for (const literal of [
    /rgba\(\s*255,\s*118,\s*46/, /rgba\(\s*255,\s*138,\s*61/, /rgba\(\s*255,\s*96,\s*96/,
    /#ff9f6b/i, /#49d18a/i, /#111117/i, /#1a1a22/i, /#101016/i,
  ]) {
    assert.doesNotMatch(css, literal);
  }
  // у текста поверх оранжевого один проверенный цвет
  for (const ink of ['#140a05', '#180c05', '#120a05', '#0b0b0f', '#0a0a0d']) {
    assert.doesNotMatch(css, new RegExp(ink, 'i'));
  }
  assert.match(components, /--on-accent:\s*#140a05\s*;/);
});

test('фокус видим на всех контролах', () => {
  const ring = rule(css, ':focus-visible');
  assert.doesNotMatch(ring, /border-radius/, 'кольцо фокуса не должно менять радиус самого элемента');
  const fields = /input:focus,\s*select:focus \{[^}]*\}/.exec(css)?.[0] ?? '';
  assert.ok(fields, 'у полей должно быть правило фокуса');
  assert.doesNotMatch(fields, /outline:\s*none/, 'у полей должен оставаться видимый фокус');
  // там, где outline снят, кольцо рисует обёртка или отдельное правило
  assert.match(components, /\.search:focus-within/);
  assert.match(components, /\.volume:focus-visible/);
  assert.match(components, /\.btn--primary:focus-visible/);
});

test('длительности движения компонентов берутся из токенов', () => {
  for (const selector of [
    '.btn', '.iconbtn', '.playbtn', '.playlist-card', '.continue-card', '.modal__backdrop', '.modal__card',
    '.drawer', '.drawer__backdrop', '.toast', '.page',
  ]) {
    const block = rule(css, selector);
    assert.match(block, /var\(--motion-/, `${selector}: длительность должна быть токеном`);
  }
  // скелетон — спокойное мерцание; при reduced motion его выключает слой компонентов
  assert.match(rule(css, '.skeleton-row'), /animation:\s*shimmer/);
  assert.match(components, /@media \(prefers-reduced-motion: reduce\)/);
});

test('styles.css и pages.tsx не растут (ADR-0025)', () => {
  const lines = (source) => (source.match(/\n/g) ?? []).length;
  assert.ok(lines(css) <= 4068, `styles.css вырос до ${lines(css)} строк`);
  assert.ok(lines(pages) <= 640, `pages.tsx вырос до ${lines(pages)} строк`);
});
