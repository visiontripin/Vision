import type { IconName } from './ui';

/**
 * Навигация приложения — один набор разделов на все экраны (этап C, ADR-0025).
 *
 * До этапа C сайдбар и `mobileNav` держали разные списки: «Падения» были только
 * в мобильной полосе, «Для вас» и «Дашборд» — только в сайдбаре. Теперь источник
 * один: сайдбар показывает группы, планшет — чипы, телефон — нижнюю панель и
 * лист «Ещё».
 *
 * Этап D: главная — «Обзор» (`#/`), библиотека переехала на `#/library`, у
 * «Моей волны» свой адрес. «Для вас» остаётся серверной подборкой по истории.
 */

export type NavItem = {
  href: string;
  label: string;
  /** короткая подпись для узких мест (нижняя панель, чипы) */
  short?: string;
  icon: IconName;
};

export type NavGroup = { title: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Музыка',
    items: [
      { href: '#/', label: 'Обзор', icon: 'compass' },
      { href: '#/wave', label: 'Моя волна', short: 'Волна', icon: 'wave' },
      { href: '#/library', label: 'Библиотека', icon: 'music' },
      { href: '#/liked', label: 'Лайкнутое', short: 'Лайки', icon: 'heart' },
      { href: '#/playlists', label: 'Плейлисты', icon: 'disc' },
      { href: '#/for-you', label: 'Для вас', icon: 'sparkle' },
    ],
  },
  {
    title: 'Сервис',
    items: [
      { href: '#/studio', label: 'Студия', icon: 'upload' },
      { href: '#/dashboard', label: 'Дашборд', icon: 'chart' },
      { href: '#/stats', label: 'Статистика', icon: 'stats' },
      { href: '#/shares', label: 'Ссылки', icon: 'share' },
      { href: '#/external', label: 'Из SoundCloud', icon: 'external' },
      { href: '#/crashes', label: 'Падения', icon: 'alert' },
      { href: '#/settings', label: 'Настройки', icon: 'settings' },
    ],
  },
];

/** Нижняя панель телефона: четыре главных раздела; остальные — в листе «Ещё». */
export const MOBILE_PRIMARY = ['#/', '#/library', '#/liked', '#/playlists'];

export function isRouteActive(href: string, route: string): boolean {
  const path = href.slice(1);
  if (path === '/') return route === '/' || route === '';
  return route === path || route.startsWith(`${path}/`);
}
