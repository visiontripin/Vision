/**
 * Клавиатура: общие правила для глобальных шорткатов плеера.
 *
 * Space, стрелки, M и F обрабатываются на уровне окна (state/player.tsx,
 * components/PlayerBar.tsx). Если фокус стоит на элементе, который сам
 * обрабатывает клавиатуру, шорткат срабатывать не должен: иначе Space на
 * кнопке не нажимает её, а стрелка на ползунке дёргает воспроизведение
 * (ТЗ, часть I, §10; ADR-0025, этап B3).
 */
const INTERACTIVE =
  'input, textarea, select, button, a[href], [contenteditable="true"], ' +
  '[role="button"], [role="slider"], [role="switch"], [role="checkbox"], ' +
  '[role="tab"], [role="menuitem"], [role="option"], [role="link"]';

export function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(INTERACTIVE) !== null;
}

/** Поле, в котором пользователь печатает: команды окна туда не отдаём. */
const EDITABLE = 'input, textarea, select, [contenteditable="true"]';

export function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE) !== null;
}

/**
 * Команда поиска (этап C): физическая клавиша `/` или Ctrl/⌘+K. Смотрим `code`,
 * а не `key`: в русской раскладке на этих клавишах другие символы, а команда
 * должна работать в любой.
 */
export function isSearchCommand(event: KeyboardEvent): boolean {
  if (event.altKey || event.shiftKey) return false;
  if (event.code === 'Slash') return !event.metaKey && !event.ctrlKey;
  return event.code === 'KeyK' && (event.metaKey || event.ctrlKey);
}

/** Открыто ли модальное окно: тогда клавиатура принадлежит ему. */
export function hasOpenDialog(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

/**
 * Escape закрывает только верхнее окно. В документе может быть одновременно
 * открыто два диалога (например, ShareModal поверх NowPlaying или EffectsModal
 * поверх QueueDrawer), поэтому верхним считается последний в порядке DOM.
 */
export function isTopDialog(dialog: Element | null): boolean {
  const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  if (dialogs.length === 0) return true;
  if (!dialog) return false;
  return dialogs[dialogs.length - 1] === dialog;
}

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), ' +
  'select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function focusableElements(container: Element | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true'
  );
}

/**
 * Удержание фокуса (Tab / Shift+Tab) внутри верхнего модального диалога.
 * Если фокус оказался снаружи или упирается в край, он переходит по кругу.
 */
export function trapDialogTab(event: KeyboardEvent, dialog: Element | null): boolean {
  if (event.key !== 'Tab' || !dialog || !isTopDialog(dialog)) return false;
  const items = focusableElements(dialog);
  if (!items.length) return false;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !dialog.contains(active)) {
      event.preventDefault();
      last.focus();
      return true;
    }
  } else if (active === last || !dialog.contains(active)) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

