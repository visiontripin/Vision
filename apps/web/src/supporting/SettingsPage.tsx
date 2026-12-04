import { useState } from 'react';
import { formatDuration } from '@vision/shared';
import { apiBase, IS_LOCAL_MODE, saveApiBase } from '../api';
import { DSP_PLUGINS } from '../effects';
import { clearSnapshot, readSnapshot, snapshotAge } from '../library-cache';
import { Note } from '../listener/shared';
import { clearOffline, formatBytes, removeOffline, setOfflineLimitMb, useOffline } from '../offline';
import { useAuth } from '../state/auth';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { Icon, useToast } from '../ui';

const OFFLINE_LIMITS = [128, 256, 512, 1024, 2048] as const;

const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: '/ или Ctrl/⌘+K', label: 'Перейти в глобальный поиск из любого раздела' },
  { keys: 'Space', label: 'Пауза / воспроизведение (вне полей и кнопок)' },
  { keys: '← / →', label: 'Перемотка на 5 секунд назад или вперёд' },
  { keys: 'Shift+← / Shift+→', label: 'Предыдущий / следующий трек в очереди' },
  { keys: 'M', label: 'Выключить или вернуть звук' },
  { keys: 'F', label: 'Открыть полноэкранный плеер Now Playing' },
  { keys: 'Esc', label: 'Закрыть верхнее модальное окно, очередь или очистить поиск' },
];

/**
 * Настройки (`#/settings`, этап F, ТЗ §6.14): звук и DSP, офлайн-кэш и снимок
 * библиотеки, подключение к серверу или семейному контуру, горячие клавиши и
 * честные границы без фальшивых переключателей.
 */
export function SettingsPage() {
  const player = usePlayer();
  const { tracks, playlists, stats, reload } = useLibrary();
  const { logout } = useAuth();
  const { push } = useToast();
  const offline = useOffline();

  const [serverInput, setServerInput] = useState(() => apiBase());
  const [snapshotCleared, setSnapshotCleared] = useState(false);

  const snapshot = !snapshotCleared && !IS_LOCAL_MODE ? readSnapshot({ base: apiBase() }) : null;
  const dspLabel = DSP_PLUGINS.find((item) => item.id === player.effects.dspPlugin)?.label ?? '(отключено)';
  const activeDspCount = [
    player.effects.eqEnabled,
    player.effects.dspPlugin !== 'none',
    player.effects.bass > 0,
    player.effects.reverb > 0,
    player.effects.echo > 0,
    player.effects.vocalSuppress,
    player.effects.speed !== 100 || player.effects.tempo !== 100 || player.effects.pitch !== 0,
  ].filter(Boolean).length;

  const saveServer = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = serverInput.trim().replace(/\/+$/, '');
    saveApiBase(cleaned);
    push(cleaned ? `Адрес API сохранён: ${cleaned}` : 'Используется текущий домен');
    void reload();
  };

  const wipeOffline = async () => {
    await clearOffline();
    push('Офлайн-копии аудио очищены');
  };

  const wipeSnapshot = () => {
    clearSnapshot();
    setSnapshotCleared(true);
    push('Сохранённый снимок списка очищен');
  };

  const familyLinkAvailable =
    IS_LOCAL_MODE && typeof window !== 'undefined' && window.location.pathname.startsWith('/Vision');

  return (
    <section className="page">
      <header className="creator-hero">
        <div className="creator-hero__main">
          <p className="creator-eyebrow">Параметры · звук, хранилище и режим работы</p>
          <h1>Настройки</h1>
          <p className="creator-hero__lead">
            Реальные параметры воспроизведения, DSP-обработки, офлайн-памяти и подключения без декоративных переключателей.
          </p>
        </div>
        <div className="creator-hero__tools">
          <button type="button" className="btn btn--primary" onClick={() => player.setEffectsOpen(true)}>
            <Icon name="sliders" size={16} />
            Открыть DSP и эквалайзер
          </button>
          {!IS_LOCAL_MODE && (
            <button type="button" className="btn btn--ghost" onClick={logout}>
              Выйти
            </button>
          )}
        </div>
      </header>

      <div className="settings-grid">
        {/* Воспроизведение и звук */}
        <article className="panel settings-card">
          <div className="creator-panel-head">
            <div>
              <h2>Воспроизведение и звук</h2>
              <p className="muted">Громкость, порядок очереди и Web Audio DSP</p>
            </div>
            <span className={`creator-badge${activeDspCount > 0 ? ' creator-badge--ok' : ' creator-badge--muted'}`}>
              {activeDspCount > 0 ? `DSP активен (${activeDspCount})` : 'Чистый тракт'}
            </span>
          </div>

          <div className="settings-rows">
            <label className="settings-row">
              <div className="settings-row__text">
                <strong>Громкость плеера</strong>
                <span>{player.muted ? 'Звук выключен (M)' : `${Math.round(player.volume * 100)}%`}</span>
              </div>
              <div className="settings-row__control">
                <input
                  className="volume"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={player.muted ? 0 : player.volume}
                  aria-label="Громкость плеера"
                  onChange={(event) => player.setVolume(Number(event.target.value))}
                />
              </div>
            </label>

            <div className="settings-row">
              <div className="settings-row__text">
                <strong>Перемешивание и повтор</strong>
                <span>Сохраняются между перезапусками вкладки</span>
              </div>
              <div className="settings-row__actions">
                <button
                  type="button"
                  className={`btn btn--ghost btn--small${player.shuffle ? ' is-active' : ''}`}
                  aria-pressed={player.shuffle}
                  onClick={player.toggleShuffle}
                >
                  <Icon name="shuffle" size={14} />
                  {player.shuffle ? 'Shuffle: вкл' : 'Shuffle: выкл'}
                </button>
                <button
                  type="button"
                  className={`btn btn--ghost btn--small${player.repeat !== 'off' ? ' is-active' : ''}`}
                  aria-pressed={player.repeat !== 'off'}
                  onClick={player.cycleRepeat}
                >
                  <Icon name={player.repeat === 'one' ? 'repeatOne' : 'repeat'} size={14} />
                  {player.repeat === 'one' ? 'Повтор трека' : player.repeat === 'all' ? 'Повтор очереди' : 'Без повтора'}
                </button>
              </div>
            </div>

            <div className="settings-row">
              <div className="settings-row__text">
                <strong>Эквалайзер и эффекты (10 полос)</strong>
                <span>Профиль: {dspLabel} · Предусиление: {player.effects.preamp} дБ</span>
              </div>
              <div className="settings-row__actions">
                <button type="button" className="btn btn--small" onClick={() => player.setEffectsOpen(true)}>
                  Настроить
                </button>
                {activeDspCount > 0 && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={() => {
                      player.resetEffects();
                      push('Звуковые эффекты сброшены');
                    }}
                  >
                    Сбросить
                  </button>
                )}
              </div>
            </div>
          </div>
        </article>

        {/* Режим и подключение */}
        <article className="panel settings-card">
          <div className="creator-panel-head">
            <div>
              <h2>Режим и подключение</h2>
              <p className="muted">
                {IS_LOCAL_MODE
                  ? 'Локальный режим IndexedDB в браузере (без сервера)'
                  : 'Подключено к серверу Vision Audio'}
              </p>
            </div>
            <span className="creator-badge creator-badge--ok">
              {IS_LOCAL_MODE ? 'Local-first' : 'Self-hosted API'}
            </span>
          </div>

          <dl className="settings-kv">
            <div>
              <dt>Треков в медиатеке</dt>
              <dd>{stats?.tracks ?? tracks.length}</dd>
            </div>
            <div>
              <dt>Плейлистов</dt>
              <dd>{playlists.length}</dd>
            </div>
            <div>
              <dt>Звучание</dt>
              <dd>{formatDuration(stats?.duration ?? 0)}</dd>
            </div>
          </dl>

          {IS_LOCAL_MODE ? (
            <div className="settings-callout">
              <p>
                В этой статической сборке треки, обложки, лайки и плейлисты хранятся локально в IndexedDB вашего браузера и не покидают устройство.
              </p>
              {familyLinkAvailable && (
                <a className="btn btn--ghost btn--small" href="./family/">
                  <Icon name="external" size={14} />
                  Клиент семейной альфы v2 (/family/)
                </a>
              )}
            </div>
          ) : (
            <form className="settings-serverForm" onSubmit={saveServer}>
              <label className="field">
                <span>Адрес сервера API</span>
                <input
                  type="url"
                  value={serverInput}
                  onChange={(event) => setServerInput(event.target.value)}
                  placeholder="Текущий домен (по умолчанию)"
                />
                <small>Оставьте пустым, если веб-интерфейс открыт с того же адреса, что и API.</small>
              </label>
              <div className="settings-row__actions">
                <button type="submit" className="btn btn--small">
                  Сохранить адрес
                </button>
                <button type="button" className="btn btn--ghost btn--small" onClick={() => void reload()}>
                  Проверить и обновить
                </button>
              </div>
            </form>
          )}
        </article>

        {/* Хранилище и офлайн */}
        <article className="panel settings-card">
          <div className="creator-panel-head">
            <div>
              <h2>Офлайн-память и кэш</h2>
              <p className="muted">Cache Storage для аудио и снимок списка в localStorage</p>
            </div>
            <span className="creator-badge creator-badge--muted">
              {IS_LOCAL_MODE
                ? 'IndexedDB'
                : offline.supported
                  ? `${formatBytes(offline.bytes)} из ${offline.limitMb} МБ`
                  : 'Нужен HTTPS'}
            </span>
          </div>

          {IS_LOCAL_MODE ? (
            <p className="muted">
              В локальном режиме все загруженные аудиофайлы уже лежат в IndexedDB этого браузера и работают без интернета без отдельного скачивания в Cache Storage.
            </p>
          ) : (
            <div className="settings-rows">
              {offline.supported && (
                <div className="settings-row">
                  <div className="settings-row__text">
                    <strong>Лимит офлайн-аудио</strong>
                    <span>При переполнении автоматически вытесняются самые старые копии (LRU)</span>
                  </div>
                  <div className="creator-segmented" role="group" aria-label="Лимит офлайн-кэша">
                    {OFFLINE_LIMITS.map((mb) => (
                      <button
                        key={mb}
                        type="button"
                        className={`chip${offline.limitMb === mb ? ' is-active' : ''}`}
                        aria-pressed={offline.limitMb === mb}
                        onClick={() => {
                          setOfflineLimitMb(mb);
                          push(`Лимит офлайн-кэша: ${mb >= 1024 ? `${mb / 1024} ГБ` : `${mb} МБ`}`);
                        }}
                      >
                        {mb >= 1024 ? `${mb / 1024} ГБ` : `${mb} МБ`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="settings-row">
                <div className="settings-row__text">
                  <strong>Сохранённых копий треков: {offline.entries.length}</strong>
                  <span>Занято {formatBytes(offline.bytes)}</span>
                </div>
                {offline.entries.length > 0 && (
                  <button type="button" className="btn btn--ghost btn--small" onClick={() => void wipeOffline()}>
                    Очистить аудио-кэш
                  </button>
                )}
              </div>

              {offline.entries.length > 0 && (
                <ul className="creator-top-list" aria-label="Скачанные офлайн треки">
                  {offline.entries.slice(0, 6).map((entry) => (
                    <li key={entry.hash || entry.id} className="settings-offlineItem">
                      <div className="creator-top-meta">
                        <strong className="settings-offlineTitle">{entry.title}</strong>
                        <span>{entry.artist} · {formatBytes(entry.bytes)}</span>
                      </div>
                      <button
                        type="button"
                        className="iconbtn"
                        aria-label={`Удалить офлайн-копию ${entry.title}`}
                        onClick={() => void removeOffline(entry.hash || entry.id)}
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="settings-row">
                <div className="settings-row__text">
                  <strong>Снимок списка библиотеки</strong>
                  <span>
                    {snapshot
                      ? `${snapshot.tracks.length} треков · сохранён ${snapshotAge(snapshot.savedAt)}`
                      : 'Снимок ещё не создан или очищен'}
                  </span>
                </div>
                {snapshot && (
                  <button type="button" className="btn btn--ghost btn--small" onClick={wipeSnapshot}>
                    Сбросить снимок
                  </button>
                )}
              </div>
            </div>
          )}
        </article>

        {/* Клавиатура и доступность */}
        <article className="panel settings-card">
          <div className="creator-panel-head">
            <div>
              <h2>Клавиатура и доступность</h2>
              <p className="muted">Управление без мыши и уважение к системному режиму движения</p>
            </div>
          </div>

          <dl className="settings-shortcuts">
            {SHORTCUTS.map((item) => (
              <div key={item.keys} className="settings-shortcut">
                <dt>
                  <kbd>{item.keys}</kbd>
                </dt>
                <dd>{item.label}</dd>
              </div>
            ))}
          </dl>
        </article>
      </div>

      <Note title="Чего в настройках нет намеренно">
        Профиля аккаунта с почтой, уведомлений, публичной приватности и смены темы здесь нет: цветовая система VISION
        фиксирована в тёмной палитре по дизайн-ТЗ, а многопользовательские профили относятся к серверу платформы v2.
      </Note>
    </section>
  );
}
