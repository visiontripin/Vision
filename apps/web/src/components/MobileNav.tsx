import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IS_LOCAL_MODE } from '../api';
import { isTopDialog, trapDialogTab } from '../keyboard';
import { isRouteActive, MOBILE_PRIMARY, NAV_GROUPS } from '../nav';
import { useAuth } from '../state/auth';
import { Icon } from '../ui';

/**
 * Навигация для экранов уже 1100 px (этап C, ADR-0025).
 *
 * - Планшет (720–1099 px): горизонтальные чипы под шапкой, все разделы на виду.
 * - Телефон (<720 px): нижняя панель из четырёх главных разделов и кнопки «Ещё»;
 *   остальные разделы и выход — в нижнем листе.
 *
 * Набор разделов общий с сайдбаром (`nav.ts`). Разметка одна, вид задаёт CSS:
 * на телефоне чипы второстепенных разделов и кнопка «Ещё» на планшете скрыты.
 */
export function MobileNav({ route }: { route: string }) {
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  const isPrimary = (href: string) => MOBILE_PRIMARY.includes(href);
  const primary = NAV_GROUPS.flatMap((group) => group.items).filter((item) => isPrimary(item.href));
  const secondaryGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !isPrimary(item.href)),
  })).filter((group) => group.items.length > 0);
  const secondary = secondaryGroups.flatMap((group) => group.items);
  const moreActive = secondary.some((item) => isRouteActive(item.href, route));

  /* Escape закрывает лист, но только если поверх него нет другого окна; Tab удерживается внутри. */
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isTopDialog(sheetRef.current)) setOpen(false);
      trapDialogTab(event, sheetRef.current);
    };
    document.addEventListener('keydown', onKey);
    // пока лист открыт, страница под ним не ездит
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  /* Переход по разделу закрывает лист. */
  useEffect(() => {
    setOpen(false);
  }, [route]);

  /* На планшете чипов больше ширины экрана: активный раздел подкручиваем к центру. */
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('.mobileNav__item.is-active');
    if (!nav || !active) return;
    nav.scrollLeft = Math.max(0, active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2);
  }, [route]);

  /* Фокус: при открытии — на кнопку закрытия, при закрытии — обратно на «Ещё». */
  useEffect(() => {
    if (open) {
      sheetRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (wasOpen.current) {
      triggerRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  const link = (item: (typeof primary)[number], extraClass = '') => {
    const active = isRouteActive(item.href, route);
    return (
      <a
        key={item.href}
        href={item.href}
        className={`mobileNav__item${extraClass}${active ? ' is-active' : ''}`}
        aria-current={active ? 'page' : undefined}
      >
        <Icon name={item.icon} size={20} />
        <span>{item.short ?? item.label}</span>
      </a>
    );
  };

  return (
    <>
      <nav className="mobileNav" aria-label="Разделы" ref={navRef}>
        {primary.map((item) => link(item))}
        {secondary.map((item) => link(item, ' mobileNav__item--secondary'))}
        <button
          ref={triggerRef}
          type="button"
          className={`mobileNav__item mobileNav__more${moreActive ? ' is-active' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Icon name="more" size={20} />
          <span>Ещё</span>
        </button>
      </nav>

      {open &&
        createPortal(
          <div className="moreSheet" role="dialog" aria-modal="true" aria-label="Ещё" ref={sheetRef}>
            <button
              type="button"
              className="moreSheet__backdrop"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => setOpen(false)}
            />
            <div className="moreSheet__panel">
              <span className="moreSheet__grab" aria-hidden="true" />
              <header className="moreSheet__head">
                <h2>Ещё</h2>
                <button
                  type="button"
                  className="iconbtn"
                  aria-label="Закрыть меню"
                  data-autofocus
                  onClick={() => setOpen(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </header>

              {secondaryGroups.map((group) => (
                <section key={group.title} aria-label={group.title}>
                  <p className="moreSheet__title" aria-hidden="true">
                    {group.title}
                  </p>
                  <ul className="moreSheet__list">
                    {group.items.map((item) => {
                      const active = isRouteActive(item.href, route);
                      return (
                        <li key={item.href}>
                          <a
                            href={item.href}
                            className={`moreSheet__link${active ? ' is-active' : ''}`}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => setOpen(false)}
                          >
                            <Icon name={item.icon} size={20} />
                            {item.label}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}

              {!IS_LOCAL_MODE && (
                <button type="button" className="btn btn--block" onClick={logout}>
                  Выйти
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
