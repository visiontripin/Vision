import { formatBytes } from '@vision/shared';
import { IS_LOCAL_MODE } from '../api';
import { isRouteActive, NAV_GROUPS } from '../nav';
import { useAuth } from '../state/auth';
import { useLibrary } from '../state/library';
import { Icon } from '../ui';

/**
 * Сайдбар (этап C, ADR-0025): 236 px, разделы сгруппированы, активная ссылка
 * помечена `aria-current`. Набор разделов общий с мобильной навигацией (`nav.ts`).
 */
export function Sidebar({ route, onUpload }: { route: string; onUpload: () => void }) {
  const { playlists, stats } = useLibrary();
  const { logout } = useAuth();

  return (
    <aside className="sidebar">
      <a className="brand" href="#/" aria-label="Vision Audio — на главную">
        <span className="brand__mark">
          <Icon name="logo" size={22} />
        </span>
        <span>
          <strong>Vision</strong>
          <em>audio</em>
        </span>
      </a>

      <button type="button" className="btn btn--primary btn--block" onClick={onUpload}>
        <Icon name="upload" size={17} />
        Загрузить
      </button>

      <nav className="nav" aria-label="Разделы">
        {NAV_GROUPS.map((group) => (
          <div className="nav__group" key={group.title} role="group" aria-label={group.title}>
            <p className="nav__title" aria-hidden="true">
              {group.title}
            </p>
            <ul className="nav__list">
              {group.items.map((item) => {
                const active = isRouteActive(item.href, route);
                return (
                  <li key={item.href}>
                    <a
                      href={item.href}
                      className={`nav__link${active ? ' is-active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                    >
                      <Icon name={item.icon} size={18} />
                      {item.label}
                      {item.href === '#/liked' && stats?.liked ? (
                        <span className="nav__badge">{stats.liked}</span>
                      ) : null}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="sidebar__section">
        <div className="sidebar__title">
          <span>Мои плейлисты</span>
          <a href="#/playlists" className="sidebar__add" aria-label="Все плейлисты">
            <Icon name="plus" size={14} />
          </a>
        </div>
        <div className="sidebar__playlists">
          {playlists.length === 0 && <p className="sidebar__hint">Пока пусто — создайте первый плейлист.</p>}
          {playlists.map((playlist) => (
            <a
              key={playlist.id}
              href={`#/playlists/${playlist.id}`}
              className={`sidebar__playlist${route === `/playlists/${playlist.id}` ? ' is-active' : ''}`}
              aria-current={route === `/playlists/${playlist.id}` ? 'page' : undefined}
              title={playlist.name}
            >
              <span>{playlist.name}</span>
              <span className="sidebar__count">{playlist.trackCount}</span>
            </a>
          ))}
        </div>
      </div>

      <footer className="sidebar__foot">
        <div className="storage">
          <div className="storage__row">
            <span>{IS_LOCAL_MODE ? 'Локальный режим' : 'Свободно на диске'}</span>
            <strong>
              {IS_LOCAL_MODE
                ? 'в браузере'
                : stats?.diskFreeMb
                  ? formatBytes(stats.diskFreeMb * 1024 * 1024)
                  : '—'}
            </strong>
          </div>
          <div className="storage__bar">
            <i style={{ width: `${Math.min(100, ((stats?.tracks ?? 0) / 200) * 100)}%` }} />
          </div>
          <p>{stats?.tracks ?? 0} треков · {Math.round((stats?.duration ?? 0) / 60)} мин</p>
        </div>
        {IS_LOCAL_MODE ? (
          <p className="sidebar__note" title="Треки хранятся в IndexedDB этого браузера">
            Данные — только в этом браузере
          </p>
        ) : (
          <button type="button" className="sidebar__logout" onClick={logout}>
            Выйти
          </button>
        )}
      </footer>
    </aside>
  );
}
