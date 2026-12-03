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
