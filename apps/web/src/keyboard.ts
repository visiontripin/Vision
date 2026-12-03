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
 * Escape закрывает только верхнее окно. Все модальные окна приложения закрываются
 * по Escape сами, поэтому окно, которое открыто последним, — единственное в
 * документе. Если рядом открыто ещё одно, Escape принадлежит ему.
 */
export function isTopDialog(dialog: Element | null): boolean {
  const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  return dialogs.length === 0 || (dialogs.length === 1 && dialogs[0] === dialog);
}
